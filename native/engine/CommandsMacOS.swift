// What macOS keeps outside of apps: Mission Control and the other views, Control Center, accessibility and display
// settings, desktops, keyboards, sharing, the windows of a workspace, and the text around the cursor.
import Cocoa
import ApplicationServices
import Carbon.HIToolbox

private func symbol<T>(_ library: String, _ name: String, as: T.Type) -> T? {
    guard let h = dlopen(library, RTLD_LAZY), let s = dlsym(h, name) else { return nil }
    return unsafeBitCast(s, to: T.self)
}
private let access = "/System/Library/PrivateFrameworks/UniversalAccess.framework/UniversalAccess"
private let appServices = "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices"
private let skyLight = "/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight"
private let coreBrightness = "/System/Library/PrivateFrameworks/CoreBrightness.framework/CoreBrightness"

// The Dock draws these itself, whatever keys the user gave them.
private let dockViews = ["windows": "com.apple.expose.awake", "app-windows": "com.apple.expose.front.awake", "desktop": "com.apple.showdesktop.awake", "apps": "com.apple.launchpad.toggle"]

// Every one of those notifications is a switch: sent to a view that is already up, it closes it. So look first.
private typealias DockSend = @convention(c) (CFString, Int32) -> Int32
private var exposed = "windows" // which of the two window views was asked for last
private func shownView() -> String? {
    for w in CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [] {
        guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, let layer = w[kCGWindowLayer as String] as? Int, layer > 0,
              let b = w[kCGWindowBounds as String] as? [String: Double], (b["Height"] ?? 0) > 300, let id = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier else { continue }
        if id == "com.apple.dock", layer == 18 { return exposed }
        if id == "com.apple.Spotlight" { return "apps" } // macOS 26 shows the apps in Spotlight's own panel
    }
    return nil
}

// Settings macOS changes at once: how to read each and how to write it.
private typealias Read = @convention(c) () -> Bool
private typealias Write = @convention(c) (Bool) -> Void
private let switches: [String: (String, String)] = [
    "invert": ("UAWhiteOnBlackIsEnabled", "UAWhiteOnBlackSetEnabled"), "grayscale": ("UAGrayscaleIsEnabled", "UAGrayscaleSetEnabled"),
    "voiceover": ("UAVoiceOverIsEnabled", "UAVoiceOverSetEnabled"), "zoom": ("UAZoomIsEnabled", "UAZoomSetEnabled"), "sticky-keys": ("UAStickyKeysIsEnabled", "UAStickyKeysSetEnabled"),
    "contrast": ("_AXDarkenSystemColors", "_AXSSetDarkenSystemColors"), "reduce-motion": ("_AXSReduceMotionEnabled", "_AXSSetReduceMotionEnabled"),
    "reduce-transparency": ("_AXSEnhanceBackgroundContrastEnabled", "_AXSSetEnhanceBackgroundContrastEnabled"),
]
private func client(_ name: String) -> NSObject? { _ = dlopen(coreBrightness, RTLD_LAZY); return (NSClassFromString(name) as? NSObject.Type)?.init() }
private func sendBool(_ o: NSObject, _ sel: String, _ v: Bool) -> Bool {
    let s = NSSelectorFromString(sel); guard o.responds(to: s) else { return false }
    typealias F = @convention(c) (NSObject, Selector, Bool) -> Bool
    return unsafeBitCast(o.method(for: s), to: F.self)(o, s, v)
}
private func askBool(_ o: NSObject, _ sel: String) -> Bool {
    let s = NSSelectorFromString(sel); guard o.responds(to: s) else { return false }
    typealias F = @convention(c) (NSObject, Selector) -> Bool
    return unsafeBitCast(o.method(for: s), to: F.self)(o, s)
}
private func nightShift(_ c: NSObject) -> Bool? {
    let s = NSSelectorFromString("getBlueLightStatus:"); guard c.responds(to: s) else { return nil }
    typealias F = @convention(c) (NSObject, Selector, UnsafeMutableRawPointer) -> Bool
    let room = UnsafeMutableRawPointer.allocate(byteCount: 128, alignment: 8); defer { room.deallocate() }
    memset(room, 0, 128)
    return unsafeBitCast(c.method(for: s), to: F.self)(c, s, room) ? room.load(fromByteOffset: 1, as: UInt8.self) != 0 : nil // active, enabled, …
}

// Desktops, in order, and the one on screen now.
private func spaces() -> (now: Int, count: Int)? {
    typealias Conn = @convention(c) () -> Int32
    typealias Copy = @convention(c) (Int32) -> Unmanaged<CFArray>?
    guard let conn = symbol(skyLight, "SLSMainConnectionID", as: Conn.self), let copy = symbol(skyLight, "SLSCopyManagedDisplaySpaces", as: Copy.self),
          let all = copy(conn())?.takeRetainedValue() as? [[String: Any]], let d = all.first, let list = d["Spaces"] as? [[String: Any]],
          let now = (d["Current Space"] as? [String: Any])?["ManagedSpaceID"] as? Int, let i = list.firstIndex(where: { $0["ManagedSpaceID"] as? Int == now }) else { return nil }
    return (i + 1, list.count)
}

// Control Center, by accessibility: every control the user put there, Apple's or another app's.
private struct Control { let el: AXUIElement, id: String, name: String, on: Bool?, role: String }
private func controlCenter() -> AXUIElement? { NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.controlcenter").first.map { AXUIElementCreateApplication($0.processIdentifier) } }
private func ccWindow() -> AXUIElement? { controlCenter().flatMap { (axAttr($0, kAXWindowsAttribute) as? [AXUIElement])?.first } }
private func controls(_ root: AXUIElement) -> [Control] {
    var out: [Control] = []
    func walk(_ e: AXUIElement, _ depth: Int) {
        let role = axString(e, kAXRoleAttribute) ?? "", id = axString(e, "AXIdentifier") ?? ""
        let name = [axString(e, kAXDescriptionAttribute), axString(e, kAXTitleAttribute)].compactMap { $0 }.first { !$0.isEmpty } ?? ""
        if ["AXCheckBox", "AXButton", "AXDisclosureTriangle", "AXRadioButton"].contains(role), !(name.isEmpty && id.isEmpty) {
            let v = (axAttr(e, kAXValueAttribute) as? NSNumber)?.intValue
            out.append(Control(el: e, id: id, name: name.replacingOccurrences(of: "\n", with: " "), on: role == "AXButton" ? nil : v.map { $0 != 0 }, role: role))
        }
        if depth < 9 { for c in (axAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { walk(c, depth + 1) } }
    }
    walk(root, 0); return out
}
private func plain(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).replacingOccurrences(of: "\u{2011}", with: "-").replacingOccurrences(of: "’", with: "'") }
private func pick(_ all: [Control], _ want: String) -> Control? {
    let w = plain(want)
    return all.first { $0.id == "controlcenter-\(w)" } ?? all.first { plain($0.name) == w } ?? all.first { plain($0.name).hasPrefix(w) } ?? all.first { plain($0.name).contains(w) || plain($0.id).contains(w) }
}
private func until(_ seconds: Double, _ ok: () -> Bool) -> Bool { let end = nowMs() + seconds * 1000; while nowMs() < end { if ok() { return true }; usleep(40_000) }; return ok() }
private func openControlCenter() -> AXUIElement? {
    if let w = ccWindow() { return w }
    _ = pressCombo("fn+c", pid: nil)
    if !until(1.2, { ccWindow() != nil }), let bar = controlCenter().flatMap({ axElement($0, "AXExtrasMenuBar") ?? axElement($0, kAXMenuBarAttribute) }),
       let item = (axAttr(bar, kAXChildrenAttribute) as? [AXUIElement])?.first(where: { axString($0, "AXIdentifier") == "com.apple.menuextra.controlcenter" }) { AXUIElementPerformAction(item, kAXPressAction as CFString) }
    guard until(1.2, { ccWindow().map { !controls($0).isEmpty } ?? false }) else { return nil }
    usleep(150_000)
    return ccWindow()
}
private func closeControlCenter() { for _ in 0..<3 where ccWindow() != nil { _ = pressCombo("escape", pid: nil); _ = until(0.4) { ccWindow() == nil } } }

private func inputSources() -> [(TISInputSource, String, String)] {
    let filter = [kTISPropertyInputSourceCategory: kTISCategoryKeyboardInputSource, kTISPropertyInputSourceIsSelectCapable: true] as CFDictionary
    let list = TISCreateInputSourceList(filter, false)?.takeRetainedValue() as? [TISInputSource] ?? []
    func text(_ s: TISInputSource, _ k: CFString) -> String { TISGetInputSourceProperty(s, k).map { Unmanaged<CFString>.fromOpaque($0).takeUnretainedValue() as String } ?? "" }
    return list.map { ($0, text($0, kTISPropertyLocalizedName), text($0, kTISPropertyInputSourceID)) }
}

private func screenModes() -> [CGDisplayMode] {
    let all = CGDisplayCopyAllDisplayModes(CGMainDisplayID(), [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary) as? [CGDisplayMode] ?? []
    guard let now = CGDisplayCopyDisplayMode(CGMainDisplayID()) else { return [] }
    let shape = Double(now.width) / Double(now.height), sharp = now.pixelWidth > now.width
    var seen = Set<Int>()
    return all.filter { $0.isUsableForDesktopGUI() && abs(Double($0.width) / Double($0.height) - shape) < 0.02 && ($0.pixelWidth > $0.width) == sharp && $0.width >= 1024 }
        .sorted { ($0.width, $1.refreshRate) < ($1.width, $0.refreshRate) }.filter { seen.insert($0.width).inserted }
}
private func name(_ m: CGDisplayMode) -> String { "\(m.width) x \(m.height)" }

private func standardWindows(_ app: NSRunningApplication) -> [AXUIElement] {
    ((axAttr(AXUIElementCreateApplication(app.processIdentifier), kAXWindowsAttribute) as? [AXUIElement]) ?? []).filter { axString($0, kAXSubroleAttribute) == "AXStandardWindow" }
}

// The field with the keyboard: its text and what is selected in it, in UTF-16 like JavaScript's strings.
private func typedField(_ app: NSRunningApplication) -> (AXUIElement, String, CFRange)? {
    guard let f = axElement(prepared(app), kAXFocusedUIElementAttribute), axString(f, kAXSubroleAttribute) != "AXSecureTextField", let text = axString(f, kAXValueAttribute) else { return nil }
    var r = CFRange(location: 0, length: 0)
    guard let v = axAttr(f, kAXSelectedTextRangeAttribute), CFGetTypeID(v) == AXValueGetTypeID(), AXValueGetValue(v as! AXValue, .cfRange, &r) else { return nil }
    return (f, text, r)
}

// "Affiche les numéros": what can be pressed in the front window, numbered on screen until one is chosen.
private let numberLock = NSLock()
private var numbered: [(el: AXUIElement, name: String)] = []
private func pressables(_ app: NSRunningApplication, _ window: AXUIElement) -> [(el: AXUIElement, name: String, frame: CGRect)] {
    let roles: Set<String> = ["AXButton", "AXLink", "AXTextField", "AXTextArea", "AXSearchField", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXTab", "AXComboBox", "AXDisclosureTriangle", "AXSlider", "AXRow", "AXCell", "AXImage"]
    let area = axFrame(window) ?? .zero, m = memo(app.processIdentifier, window: window), end = nowMs() + 2500
    var out: [(el: AXUIElement, name: String, frame: CGRect)] = [], seen = Set<String>()
    func walk(_ el: AXUIElement, _ depth: Int, _ inRow: Bool) {
        if depth > 60 || out.count >= 150 || nowMs() > end { return }
        let n = m.node(el), row = n.role == "AXRow" || n.role == "AXCell"
        if roles.contains(n.role), !(inRow && (row || ["AXImage", "AXTextField"].contains(n.role))), let f = axFrame(el), f.width >= 8, f.height >= 8, area.contains(CGPoint(x: f.midX, y: f.midY)) {
            var can = !["AXImage", "AXRow", "AXCell"].contains(n.role) || row
            if n.role == "AXImage" { var a: CFArray?; AXUIElementCopyActionNames(el, &a); can = (a as? [String])?.contains(kAXPressAction) == true }
            if can, seen.insert("\(Int(f.midX / 6)),\(Int(f.midY / 6))").inserted { out.append((el, [n.title, n.desc, n.value].compactMap { $0 }.first { !$0.isEmpty } ?? "", f)) }
        }
        for k in n.kids { walk(k, depth + 1, inRow || row) }
    }
    walk(window, 0, false)
    return out.sorted { abs($0.frame.minY - $1.frame.minY) > 12 ? $0.frame.minY < $1.frame.minY : $0.frame.minX < $1.frame.minX }
}

extension Request {
    func macSystem() {
        switch cmd {
        case "view":
            let name = msg["name"] as? String ?? ""
            guard let send = symbol(appServices, "CoreDockSendNotification", as: DockSend.self) else { reply(error: "macOS didn't show it"); return }
            let up = shownView()
            if let up, up == name { reply(["seen": true]); return }
            if let up, let note = dockViews[up] { _ = send(note as CFString, 0); _ = until(1.5) { shownView() == nil } }
            if name == "close" { if up == nil { _ = pressCombo("escape", pid: nil) }; reply(); return }
            guard let note = dockViews[name] else { reply(error: "unknown view: use \(dockViews.keys.sorted().joined(separator: ", "))"); return }
            if name != "apps" { exposed = name }
            guard send(note as CFString, 0) == 0 else { reply(error: "macOS didn't show it"); return }
            if name == "desktop" { reply(); return } // nothing to look for: the windows just step aside
            // ponytail: known by the Dock's and Spotlight's own panels (macOS 26); before 26 Launchpad belongs to the Dock on another layer, so it is only "not seen".
            let seen = until(1.5) { shownView() == name }
            if !seen, ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26 { reply(error: "macOS didn't show it"); return }
            reply(["seen": seen])
        case "switch":
            let name = msg["name"] as? String ?? "", want = msg["on"] as? Bool
            var read: () -> Bool?, write: (Bool) -> Void
            if let (r, w) = switches[name] {
                guard let get = symbol(access, r, as: Read.self), let set = symbol(access, w, as: Write.self) else { reply(error: "\(name) isn't available on this macOS"); return }
                read = { get() }; write = { set($0) }
            } else if name == "night-shift", let c = client("CBBlueLightClient") { read = { nightShift(c) }; write = { _ = sendBool(c, "setEnabled:", $0) } }
            else if name == "true-tone", let c = client("CBTrueToneClient"), askBool(c, "available") { read = { askBool(c, "enabled") }; write = { _ = sendBool(c, "setEnabled:", $0) } }
            else { reply(error: "\(name) isn't available on this Mac"); return }
            guard let before = read() else { reply(error: "\(name) can't be read"); return }
            let on = msg["toggle"] as? Bool == true ? !before : want
            if let on, on != before { write(on); if !until(1.5, { read() == on }) { reply(error: "macOS didn't change it"); return } }
            reply(["before": before, "on": read() ?? before])
        case "control_center":
            // name: which control. choice: one of its details (a Focus, a speaker, a screen). show: leave it open.
            let name = msg["name"] as? String ?? "", choice = msg["choice"] as? String, show = msg["show"] as? Bool ?? false
            guard let w = openControlCenter() else { reply(error: "Control Center didn't open"); return }
            let all = controls(w)
            if name.isEmpty { reply(["controls": all.map { c in c.on.map { "\(c.name) (\($0 ? "on" : "off"))" } ?? c.name }]); if !show { closeControlCenter() }; return }
            guard let c = pick(all, name) else { closeControlCenter(); reply(error: "no such control; here: \(all.map { $0.name }.joined(separator: ", "))"); return }
            if stopped(msg) { closeControlCenter(); reply(blocked("Stopped")); return }
            if choice != nil || (show && msg["on"] == nil) {
                var names: CFArray?; AXUIElementCopyActionNames(c.el, &names)
                guard let more = (names as? [String])?.first(where: { $0.hasPrefix("Name:") }) else { closeControlCenter(); reply(error: "\(c.name) has nothing to choose from"); return }
                // By element, not by name: an active Focus gives its own name to the control.
                func fresh() -> [Control] { ccWindow().map { controls($0).filter { x in !all.contains { CFEqual($0.el, x.el) } } } ?? [] }
                AXUIElementPerformAction(c.el, more as CFString)
                var inside: [Control] = []
                // The panel slides in and its list comes a moment later (nearby devices last).
                _ = until(3) { inside = fresh(); return choice.map { $0.isEmpty ? !inside.isEmpty : pick(inside, $0) != nil } ?? !inside.isEmpty }
                guard let choice, !choice.isEmpty else {
                    usleep(350_000); inside = fresh()
                    if !show { closeControlCenter() }
                    reply(["control": c.name, "choices": inside.map { $0.name }]); return
                }
                guard let hit = pick(inside, choice) else { closeControlCenter(); reply(error: "no “\(choice)” in \(c.name); here: \(inside.map { $0.name }.joined(separator: ", "))"); return }
                if let want = msg["on"] as? Bool, hit.on == want { closeControlCenter(); reply(["control": c.name, "choice": hit.name, "on": want]); return }
                AXUIElementPerformAction(hit.el, kAXPressAction as CFString); usleep(500_000)
                let after = ccWindow().flatMap { w in controls(w).first { $0.name == hit.name && $0.id == hit.id } }?.on
                closeControlCenter(); reply(["control": c.name, "choice": hit.name].merging(after.map { ["on": $0] } ?? [:]) { a, _ in a }); return
            }
            let want = msg["on"] as? Bool
            func now() -> Bool? { ccWindow().flatMap { pick(controls($0), name) }?.on }
            if want == nil || c.on != want { AXUIElementPerformAction(c.el, kAXPressAction as CFString); if want != nil { _ = until(1.5) { now() == want } } else { usleep(400_000) } }
            let after = now()
            closeControlCenter()
            if let want, let after, after != want { reply(error: "\(c.name) didn't change"); return }
            reply(["control": c.name].merging(after.map { ["on": $0] } ?? [:]) { a, _ in a })
        case "spaces":
            // new, remove: the + and the close button of Mission Control's own bar, pressed by accessibility.
            if msg["new"] as? Bool == true || msg["remove"] as? Bool == true {
                typealias Send = @convention(c) (CFString, Int32) -> Int32
                guard let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first, let send = symbol(appServices, "CoreDockSendNotification", as: Send.self), let was = spaces() else { reply(error: "Mission Control can't be reached"); return }
                func find(_ e: AXUIElement, _ id: String, _ depth: Int = 0) -> AXUIElement? {
                    if axString(e, "AXIdentifier") == id { return e }
                    if depth < 7 { for c in (axAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { if let f = find(c, id, depth + 1) { return f } } }
                    return nil
                }
                let root = AXUIElementCreateApplication(dock.processIdentifier); var bar: AXUIElement?
                _ = send("com.apple.expose.awake" as CFString, 0)
                defer { _ = send("com.apple.expose.awake" as CFString, 0) }
                guard until(2, { bar = find(root, "mc.spaces"); return bar != nil }), let bar else { reply(error: "Mission Control didn't open"); return }
                usleep(300_000)
                if msg["new"] as? Bool == true { if let add = find(bar, "mc.spaces.add") { AXUIElementPerformAction(add, kAXPressAction as CFString) } }
                else if let list = find(bar, "mc.spaces.list"), let all = axAttr(list, kAXChildrenAttribute) as? [AXUIElement], all.indices.contains(was.now - 1) { AXUIElementPerformAction(all[was.now - 1], "AXRemoveDesktop" as CFString) }
                guard until(2, { spaces().map { $0.count != was.count } ?? false }), let now = spaces() else { reply(error: "the desktops didn't change"); return }
                reply(["now": now.now, "count": now.count]); return
            }
            guard let s = spaces() else { reply(error: "the desktops can't be read"); return }
            let to = (msg["to"] as? Int) ?? (msg["by"] as? Int).map { s.now + $0 }
            guard let to else { reply(["now": s.now, "count": s.count]); return }
            guard to >= 1, to <= s.count else { reply(error: "there are \(s.count) desktops", extra: ["now": s.now, "count": s.count]); return }
            // Carrying the window: its title bar is held while the desktop changes, as a hand would.
            var held: CGPoint?
            if msg["carry"] as? Bool == true {
                guard let app = runningApp(msg["app"]), let w = focusedWindow(prepared(app)), let f = axFrame(w) else { reply(error: "no window to take along"); return }
                if axAttr(w, "AXFullScreen") as? Bool == true { reply(error: "a full-screen window has its own desktop"); return }
                let p = CGPoint(x: f.minX + min(f.width / 2, 300), y: f.minY + 8); held = p
                mouseEvent(.mouseMoved, p); usleep(60_000); mouseEvent(.leftMouseDown, p); usleep(80_000)
                mouseEvent(.leftMouseDragged, CGPoint(x: p.x + 2, y: p.y)); usleep(80_000)
            }
            for _ in 0..<abs(to - s.now) { _ = pressCombo(to > s.now ? "ctrl+right" : "ctrl+left", pid: nil); usleep(550_000) }
            if let p = held { mouseEvent(.leftMouseUp, CGPoint(x: p.x + 2, y: p.y)) }
            _ = until(1) { spaces()?.now == to }
            guard spaces()?.now == to else { reply(error: "the desktop didn't change (its keys may be off in Keyboard settings)"); return }
            reply(["now": to, "count": s.count])
        case "display":
            let modes = screenModes()
            guard let now = CGDisplayCopyDisplayMode(CGMainDisplayID()), let i = modes.firstIndex(where: { $0.width >= now.width }) else { reply(error: "this screen can't be read"); return }
            var next: CGDisplayMode?
            if let step = msg["step"] as? Int { let j = i + step; guard modes.indices.contains(j) else { reply(error: "no \(step > 0 ? "smaller" : "larger") size on this screen"); return }; next = modes[j] }
            else if let want = msg["width"] as? Int { next = modes.first { $0.width == want }; if next == nil { reply(error: "sizes here: \(modes.map(name).joined(separator: ", "))"); return } }
            if let next { var c: CGDisplayConfigRef?; CGBeginDisplayConfiguration(&c); CGConfigureDisplayWithDisplayMode(c, CGMainDisplayID(), next, nil); guard CGCompleteDisplayConfiguration(c, .permanently) == .success else { reply(error: "the screen refused that size"); return } }
            reply(["before": name(now), "now": name(next ?? now), "sizes": modes.map(name), "screens": NSScreen.screens.count])
        case "mirror":
            var ids = [CGDirectDisplayID](repeating: 0, count: 8), n: UInt32 = 0
            CGGetOnlineDisplayList(8, &ids, &n)
            guard n > 1 else { reply(error: "only one screen is connected"); return }
            let on = msg["on"] as? Bool ?? true; var c: CGDisplayConfigRef?
            CGBeginDisplayConfiguration(&c)
            for d in ids.prefix(Int(n)) where d != CGMainDisplayID() { CGConfigureDisplayMirrorOfDisplay(c, d, on ? CGMainDisplayID() : kCGNullDirectDisplay) }
            guard CGCompleteDisplayConfiguration(c, .permanently) == .success else { reply(error: "macOS refused"); return }
            reply(["on": on])
        case "input_source":
            DispatchQueue.main.async {
                let all = inputSources()
                if let want = msg["name"] as? String, !want.isEmpty {
                    guard let hit = all.first(where: { plain($0.1) == plain(want) }) ?? all.first(where: { plain($0.1).contains(plain(want)) }) else { reply(error: "no such keyboard; here: \(all.map { $0.1 }.joined(separator: ", "))"); return }
                    TISSelectInputSource(hit.0)
                }
                let id = TISGetInputSourceProperty(TISCopyCurrentKeyboardInputSource().takeRetainedValue(), kTISPropertyLocalizedName).map { Unmanaged<CFString>.fromOpaque($0).takeUnretainedValue() as String } ?? ""
                reply(["keyboards": all.map { $0.1 }, "current": id])
            }
        case "share":
            // The sheet opens in front; who receives it stays the user's click.
            let files = (msg["paths"] as? [String] ?? []).map { URL(fileURLWithPath: $0) }
            let kinds: [String: NSSharingService.Name] = ["airdrop": .sendViaAirDrop, "mail": .composeEmail, "messages": .composeMessage]
            guard let kind = kinds[msg["by"] as? String ?? "airdrop"], !files.isEmpty else { reply(error: "share needs files, and airdrop, mail or messages"); return }
            DispatchQueue.main.async {
                guard let s = NSSharingService(named: kind), s.canPerform(withItems: files) else { reply(error: "these files can't be shared that way"); return }
                NSApp.activate(ignoringOtherApps: true); s.perform(withItems: files); reply()
            }
        case "tags":
            let url = URL(fileURLWithPath: msg["path"] as? String ?? "")
            do {
                if let t = msg["tags"] as? [String] { try (url as NSURL).setResourceValue(t, forKey: .tagNamesKey) }
                reply(["tags": try url.resourceValues(forKeys: [.tagNamesKey]).tagNames ?? []])
            } catch { reply(error: error.localizedDescription) }
        case "windows":
            // Every ordinary window: what a workspace is made of.
            var out: [[String: Any]] = []
            for app in NSWorkspace.shared.runningApplications where app.activationPolicy == .regular && app.processIdentifier != getpid() {
                for (i, w) in standardWindows(app).enumerated() {
                    guard let f = axFrame(w) else { continue }
                    var one: [String: Any] = ["app": app.label ?? "", "index": i, "title": axString(w, kAXTitleAttribute) ?? "", "frame": [f.minX, f.minY, f.width, f.height].map { Double($0) },
                                              "hidden": app.isHidden || axAttr(w, kAXMinimizedAttribute) as? Bool == true, "full": axAttr(w, "AXFullScreen") as? Bool == true]
                    if let d = axString(w, kAXDocumentAttribute), d.hasPrefix("file://"), let p = URL(string: d)?.path { one["document"] = p }
                    out.append(one)
                }
            }
            // Accessibility only sees the desktop shown: an app open on another one is named, without its place.
            let seen = Set(out.compactMap { $0["app"] as? String })
            let elsewhere = Set((CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []).filter {
                $0[kCGWindowLayer as String] as? Int == 0 && (($0[kCGWindowBounds as String] as? [String: Double])?["Height"] ?? 0) > 200
            }.compactMap { $0[kCGWindowOwnerPID as String] as? Int32 })
            for app in NSWorkspace.shared.runningApplications where app.activationPolicy == .regular && elsewhere.contains(app.processIdentifier) && !seen.contains(app.label ?? "") {
                out.append(["app": app.label ?? "", "index": 0, "title": "", "frame": [0.0, 0.0, 0.0, 0.0], "hidden": app.isHidden, "full": true])
            }
            reply(["windows": out])
        case "window_frame":
            guard let app = runningApp(msg["app"]), let f = msg["frame"] as? [Double], f.count == 4 else { reply(error: "app not running"); return }
            var all: [AXUIElement] = []
            _ = until(4) { all = standardWindows(app); return !all.isEmpty } // just opened: its window is still coming
            let title = msg["title"] as? String ?? "", i = msg["index"] as? Int ?? 0
            guard let w = all.first(where: { !title.isEmpty && axString($0, kAXTitleAttribute) == title }) ?? (all.indices.contains(i) ? all[i] : all.first) else { reply(error: "\(app.label ?? "app") has no window"); return }
            AXUIElementSetAttributeValue(w, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
            var pos = CGPoint(x: f[0], y: f[1]), size = CGSize(width: f[2], height: f[3])
            for _ in 0..<2 { AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, AXValueCreate(.cgPoint, &pos)!); AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, AXValueCreate(.cgSize, &size)!) }
            AXUIElementPerformAction(w, kAXRaiseAction as CFString)
            reply()
        case "numbers":
            if msg["on"] as? Bool == false { numberLock.lock(); numbered = []; numberLock.unlock(); DispatchQueue.main.async { overlay.numbers([]) }; reply(["count": 0]); return }
            guard let app = runningApp(msg["app"]), let w = focusedWindow(prepared(app)) else { reply(error: "no window"); return }
            let all = pressables(app, w)
            guard !all.isEmpty else { reply(error: "nothing to press in \(app.label ?? "this app")"); return }
            numberLock.lock(); numbered = all.map { ($0.el, $0.name) }; numberLock.unlock()
            DispatchQueue.main.async { overlay.numbers(all.map { $0.frame }) }
            reply(["app": app.label ?? "", "count": all.count])
        case "numbered":
            // The control behind a number, as a [ref] for press and a point for the mouse.
            numberLock.lock(); let i = (msg["n"] as? Int ?? 0) - 1, hit = numbered.indices.contains(i) ? numbered[i] : nil, count = numbered.count; numberLock.unlock()
            guard let hit, let app = appOf(hit.el), let f = axFrame(hit.el) else { reply(error: count == 0 ? "no numbers on screen" : "numbers go from 1 to \(count)"); return }
            refLock.lock(); refCounter += 1; let ref = "n\(refCounter)"; refs[ref] = hit.el; refLock.unlock()
            reply(["ref": ref, "name": hit.name, "x": f.midX, "y": f.midY, "app": app.label ?? "", "pid": Int(app.processIdentifier)])
        case "scroll":
            // The wheel over the window, or over what the pointer is on when it is already there. The pointer stays put.
            guard let app = runningApp(msg["app"]), let f = frontWindow(of: app)?.frame else { reply(error: "no window"); return }
            let mouse = CGEvent(source: nil)?.location ?? .zero, at = f.contains(mouse) ? mouse : CGPoint(x: f.midX, y: f.midY)
            let dy = msg["dy"] as? Int ?? 0, dx = msg["dx"] as? Int ?? 0, turns = max(1, min(80, max(abs(dy), abs(dx)) / 40))
            for _ in 0..<turns {
                if stopped(msg) { reply(blocked("Stopped")); return }
                guard let e = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32(-dy / turns), wheel2: Int32(-dx / turns), wheel3: 0) else { continue }
                e.location = at; e.setIntegerValueField(.eventSourceUserData, value: skyMark); e.postToPid(app.processIdentifier); usleep(8_000)
            }
            reply()
        case "text_around":
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            guard let (_, text, r) = typedField(app) else { reply(error: "no text field has the cursor in \(app.label ?? "this app")"); return }
            reply(["app": app.label ?? "", "text": text, "start": r.location, "length": r.length])
        case "text_change":
            // Selects [start, length], then writes over it when there is a text. was: what the caller read; a field that moved on is left alone.
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            guard let (f, text, _) = typedField(app), text == msg["was"] as? String else { reply(error: "the text changed meanwhile"); return }
            var r = CFRange(location: msg["start"] as? Int ?? 0, length: msg["length"] as? Int ?? 0)
            guard r.location >= 0, r.length >= 0, r.location + r.length <= text.utf16.count else { reply(error: "outside the text"); return }
            if stopped(msg) { reply(blocked("Stopped")); return }
            func selected() -> Bool { typedField(app).map { $0.2.location == r.location && $0.2.length == r.length } ?? false }
            guard AXUIElementSetAttributeValue(f, kAXSelectedTextRangeAttribute as CFString, AXValueCreate(.cfRange, &r)!) == .success, until(0.6, selected) else { reply(error: "this field doesn't let its text be selected"); return }
            guard let new = msg["text"] as? String else { reply(); return }
            if NSWorkspace.shared.frontmostApplication?.processIdentifier != app.processIdentifier { bringForward(app); _ = until(0.6) { NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier } }
            // Typed over the selection, so that the app's own undo brings it back.
            if new.isEmpty { if r.length > 0 { _ = pressCombo("delete", pid: app.processIdentifier) } } else { typeText(new, pid: app.processIdentifier) }
            guard until(1.2, { typedField(app).map { $0.1 != text } ?? false }) || (new.isEmpty && r.length == 0) || new == (text as NSString).substring(with: NSRange(location: r.location, length: r.length)) else { reply(error: "the text didn't change"); return }
            reply()
        default: unknown()
        }
    }
}

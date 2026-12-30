// The Mac itself: what an app's menus offer, one window's place, screen brightness, media keys, sound devices, Bluetooth,
// the wallpaper and the clipboard. src/mac/actions.ts decides when they are used.
import Cocoa
import ApplicationServices
import CoreAudio

// Apple has no public call for these two: they are looked up at run time, and simply "not available" if they ever go.
private func symbol<T>(_ library: String, _ name: String, as: T.Type) -> T? {
    guard let h = dlopen(library, RTLD_LAZY), let s = dlsym(h, name) else { return nil }
    return unsafeBitCast(s, to: T.self)
}
private let displayServices = "/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices"
private let bluetooth = "/System/Library/Frameworks/IOBluetooth.framework/IOBluetooth"

private func menuKeys(_ item: AXUIElement) -> String {
    guard let raw = axString(item, kAXMenuItemCmdCharAttribute), !raw.isEmpty else { return "" }
    let char = ["\u{8}": "delete", "\u{7f}": "delete", "\r": "return", "\u{1b}": "escape", "\t": "tab", " ": "space",
                "\u{F700}": "up", "\u{F701}": "down", "\u{F702}": "left", "\u{F703}": "right"][raw] ?? raw
    let mods = (axAttr(item, kAXMenuItemCmdModifiersAttribute) as? NSNumber)?.intValue ?? 0 // bit 3 set: no Command
    return [(mods & 4 != 0, "ctrl+"), (mods & 2 != 0, "opt+"), (mods & 1 != 0, "shift+"), (mods & 8 == 0, "cmd+")].filter { $0.0 }.map { $0.1 }.joined() + char.lowercased()
}

// Every menu item of an app as "File > Export > PDF…", without opening a menu. The Apple menu is the Mac's, not the app's.
private func menuItems(_ app: NSRunningApplication, max: Int) -> [[String: Any]] {
    guard let bar = axElement(prepared(app), kAXMenuBarAttribute) else { return [] }
    var out: [[String: Any]] = []
    func walk(_ el: AXUIElement, _ above: [String], _ depth: Int) {
        for k in axNode(el).kids where out.count < max && depth < 9 {
            let n = axNode(k), title = n.title ?? ""
            if title == "Services" { continue } // other apps' entries, the same in every app
            let sub = n.kids.contains { axString($0, kAXRoleAttribute) == "AXMenu" }
            if n.role == "AXMenuItem", !title.isEmpty, !sub {
                var item: [String: Any] = ["name": (above + [title]).joined(separator: " > ")]
                let keys = menuKeys(k)
                if !keys.isEmpty { item["keys"] = keys }
                if axAttr(k, kAXEnabledAttribute) as? Bool == false { item["off"] = true }
                if let mark = axString(k, kAXMenuItemMarkCharAttribute), !mark.isEmpty { item["on"] = true }
                out.append(item)
            }
            walk(k, n.role == "AXMenuItem" && sub ? above + [title] : above, depth + 1)
        }
    }
    for top in axNode(bar).kids.dropFirst() { walk(top, [axNode(top).title ?? ""], 0) }
    return out
}

private func mediaKey(_ code: Int) {
    for down in [true, false] {
        let e = NSEvent.otherEvent(with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: down ? 0xa00 : 0xb00), timestamp: 0,
                                   windowNumber: 0, context: nil, subtype: 8, data1: (code << 16) | ((down ? 0xa : 0xb) << 8), data2: -1)
        e?.cgEvent?.post(tap: .cghidEventTap)
    }
}

private struct AudioDevice { let id: AudioDeviceID, name: String, inputs: Bool, outputs: Bool }
private func address(_ s: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: s, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}
private let soundSystem = AudioObjectID(kAudioObjectSystemObject)
private func audioDevices() -> [AudioDevice] {
    var a = address(kAudioHardwarePropertyDevices), size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(soundSystem, &a, 0, nil, &size) == noErr else { return [] }
    var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
    guard AudioObjectGetPropertyData(soundSystem, &a, 0, nil, &size, &ids) == noErr else { return [] }
    return ids.compactMap { id in
        var n = address(kAudioObjectPropertyName), name: Unmanaged<CFString>?, ns = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        guard AudioObjectGetPropertyData(id, &n, 0, nil, &ns, &name) == noErr, let name else { return nil }
        func has(_ scope: AudioObjectPropertyScope) -> Bool {
            var s = address(kAudioDevicePropertyStreams, scope), n: UInt32 = 0
            return AudioObjectGetPropertyDataSize(id, &s, 0, nil, &n) == noErr && n > 0
        }
        return AudioDevice(id: id, name: name.takeRetainedValue() as String, inputs: has(kAudioObjectPropertyScopeInput), outputs: has(kAudioObjectPropertyScopeOutput))
    }
}
private func currentDevice(input: Bool) -> AudioDeviceID {
    var a = address(input ? kAudioHardwarePropertyDefaultInputDevice : kAudioHardwarePropertyDefaultOutputDevice), id: AudioDeviceID = 0, size = UInt32(MemoryLayout<AudioDeviceID>.size)
    AudioObjectGetPropertyData(soundSystem, &a, 0, nil, &size, &id)
    return id
}

// Where a window goes, as parts of the usable screen: x, y, width, height.
private let places: [String: (CGFloat, CGFloat, CGFloat, CGFloat)] = [
    "left": (0, 0, 0.5, 1), "right": (0.5, 0, 0.5, 1), "top": (0, 0, 1, 0.5), "bottom": (0, 0.5, 1, 0.5), "fill": (0, 0, 1, 1), "center": (0.15, 0.08, 0.7, 0.84),
    "top-left": (0, 0, 0.5, 0.5), "top-right": (0.5, 0, 0.5, 0.5), "bottom-left": (0, 0.5, 0.5, 0.5), "bottom-right": (0.5, 0.5, 0.5, 0.5),
]

extension Request {
    func mac() {
        switch cmd {
        case "menus":
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            reply(["app": app.label ?? "", "items": menuItems(app, max: msg["max"] as? Int ?? 1500)])
        case "window":
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let el = prepared(app), place = msg["place"] as? String ?? ""
            guard let w = axElement(el, kAXFocusedWindowAttribute) ?? axElement(el, kAXMainWindowAttribute) else { reply(error: "\(app.label ?? "app") has no window"); return }
            if place == "fullscreen" || place == "windowed" {
                let on = place == "fullscreen"
                guard AXUIElementSetAttributeValue(w, "AXFullScreen" as CFString, on ? kCFBooleanTrue : kCFBooleanFalse) == .success else { reply(error: "this window can't go full screen"); return }
                reply(["app": app.label ?? "", "place": place]); return
            }
            guard let p = places[place] else { reply(error: "unknown place: use \(places.keys.sorted().joined(separator: ", ")), fullscreen or windowed"); return }
            // The screen the window is on, in Accessibility's coordinates (from the top of the first screen).
            let height = NSScreen.screens.first?.frame.maxY ?? 0, f = axFrame(w) ?? .zero
            let screen = NSScreen.screens.first { $0.frame.contains(CGPoint(x: f.midX, y: height - f.midY)) } ?? NSScreen.main
            guard let vis = screen?.visibleFrame else { reply(error: "no screen"); return }
            var pos = CGPoint(x: vis.minX + p.0 * vis.width, y: height - vis.maxY + p.1 * vis.height), size = CGSize(width: p.2 * vis.width, height: p.3 * vis.height)
            for _ in 0..<2 { // some windows only take the size once they have moved
                AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, AXValueCreate(.cgPoint, &pos)!)
                AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, AXValueCreate(.cgSize, &size)!)
            }
            usleep(80_000)
            let now = axFrame(w) ?? .zero
            guard abs(now.minX - pos.x) < 30, abs(now.minY - pos.y) < 40 else { reply(error: "this window didn't move"); return }
            reply(["app": app.label ?? "", "place": place, "x": now.minX, "y": now.minY, "w": now.width, "h": now.height])
        case "brightness":
            typealias Get = @convention(c) (CGDirectDisplayID, UnsafeMutablePointer<Float>) -> Int32
            typealias Set = @convention(c) (CGDirectDisplayID, Float) -> Int32
            var now: Float = 0
            guard let get = symbol(displayServices, "DisplayServicesGetBrightness", as: Get.self), let set = symbol(displayServices, "DisplayServicesSetBrightness", as: Set.self),
                  get(CGMainDisplayID(), &now) == 0 else { reply(error: "this screen's brightness can't be changed from the Mac"); return }
            let before = now
            if let level = (msg["set"] as? NSNumber)?.floatValue ?? (msg["change"] as? NSNumber).map({ now * 100 + $0.floatValue }) {
                _ = set(CGMainDisplayID(), max(0.02, min(1, level / 100))); _ = get(CGMainDisplayID(), &now)
            }
            reply(["before": Int((before * 100).rounded()), "brightness": Int((now * 100).rounded())])
        case "media_key":
            guard let code = ["playpause": 16, "next": 17, "previous": 18][msg["key"] as? String ?? ""] else { reply(error: "media_key needs playpause, next or previous"); return }
            DispatchQueue.main.async { mediaKey(code); reply() }
        case "audio":
            let input = msg["input"] as? Bool ?? false
            let usable = audioDevices().filter { input ? $0.inputs : $0.outputs }
            if let want = (msg["name"] as? String)?.lowercased(), !want.isEmpty {
                guard let d = usable.first(where: { $0.name.lowercased() == want }) ?? usable.first(where: { $0.name.lowercased().contains(want) }) else {
                    reply(error: "no such device; here: \(usable.map { $0.name }.joined(separator: ", "))"); return
                }
                var a = address(input ? kAudioHardwarePropertyDefaultInputDevice : kAudioHardwarePropertyDefaultOutputDevice), id = d.id
                guard AudioObjectSetPropertyData(soundSystem, &a, 0, nil, UInt32(MemoryLayout<AudioDeviceID>.size), &id) == noErr else { reply(error: "macOS refused \(d.name)"); return }
                usleep(100_000)
            }
            let current = currentDevice(input: input)
            reply(["devices": usable.map { $0.name }, "current": usable.first { $0.id == current }?.name ?? ""])
        case "bluetooth":
            // macOS ends a program that touches Bluetooth without saying why in its Info.plist: only the app itself does.
            guard Bundle.main.bundlePath.hasSuffix(".app"), Bundle.main.object(forInfoDictionaryKey: "NSBluetoothAlwaysUsageDescription") != nil
            else { reply(error: "Bluetooth is only switched from the SkySurfing app: open its settings instead"); return }
            typealias Get = @convention(c) () -> Int32
            typealias Set = @convention(c) (Int32) -> Void
            guard let get = symbol(bluetooth, "IOBluetoothPreferenceGetControllerPowerState", as: Get.self),
                  let set = symbol(bluetooth, "IOBluetoothPreferenceSetControllerPowerState", as: Set.self) else { reply(error: "Bluetooth can't be read"); return }
            if let on = msg["on"] as? Bool {
                set(on ? 1 : 0)
                for _ in 0..<30 where (get() == 1) != on { usleep(100_000) }
                guard (get() == 1) == on else { reply(error: "Bluetooth didn't change"); return }
            }
            reply(["on": get() == 1])
        case "wallpaper":
            let url = URL(fileURLWithPath: msg["path"] as? String ?? "")
            DispatchQueue.main.async {
                do { for s in NSScreen.screens { try NSWorkspace.shared.setDesktopImageURL(url, for: s, options: [:]) }; reply() }
                catch { reply(error: error.localizedDescription) }
            }
        case "clipboard":
            DispatchQueue.main.async {
                let board = NSPasteboard.general
                if let text = msg["text"] as? String { board.clearContents(); if !text.isEmpty { board.setString(text, forType: .string) }; reply(); return }
                // What a password manager marks as hidden stays hidden.
                if board.types?.contains(NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")) == true { reply(error: "the clipboard holds something marked as secret"); return }
                let files = (board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []).map { $0.path }
                reply(["text": String((board.string(forType: .string) ?? "").prefix(8000)), "files": files])
            }
        default: unknown()
        }
    }
}

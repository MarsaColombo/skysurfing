// Windows and the desktop.
import Cocoa
import ApplicationServices

extension Request {
    func windows() {
        switch cmd {
        case "show_desktop":
            // on: hide every app with windows so the desktop shows (remembering which); off: bring exactly those back.
            DispatchQueue.main.async {
                if msg["on"] as? Bool ?? true {
                    let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && !$0.isHidden && $0.processIdentifier != getpid() }
                    hiddenForDesktop = apps
                    // The active app won't hide, so Finder (which owns the desktop) becomes active first;
                    // its own windows are minimised (a hidden app's windows can't be), then everything else is hidden.
                    let finder = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder").first
                    finder?.unhide(); finder?.activate(options: [])
                    for _ in 0..<50 where NSWorkspace.shared.frontmostApplication?.bundleIdentifier != "com.apple.finder" { usleep(10_000) }
                    usleep(150_000) // its windows come back with it; wait for them before minimising
                    if let finder {
                        minimizedForDesktop = ((axAttr(AXUIElementCreateApplication(finder.processIdentifier), kAXWindowsAttribute) as? [AXUIElement]) ?? [])
                            .filter { axString($0, kAXSubroleAttribute) == "AXStandardWindow" && axAttr($0, kAXMinimizedAttribute) as? Bool != true }
                        for win in minimizedForDesktop { AXUIElementSetAttributeValue(win, kAXMinimizedAttribute as CFString, kCFBooleanTrue) }
                    }
                    for a in apps where a.bundleIdentifier != "com.apple.finder" { a.hide() }
                    for _ in 0..<3 { // anything that didn't hide the first time gets another go
                        let left = apps.filter { !$0.isHidden && $0.bundleIdentifier != "com.apple.finder" }
                        if left.isEmpty { break }
                        usleep(120_000); for a in left { a.hide() }
                    }
                    reply(["hid": apps.compactMap { $0.label }])
                } else {
                    for a in hiddenForDesktop { a.unhide() }
                    for win in minimizedForDesktop { AXUIElementSetAttributeValue(win, kAXMinimizedAttribute as CFString, kCFBooleanFalse) }
                    minimizedForDesktop = []
                    reply(["restored": hiddenForDesktop.compactMap { $0.label }])
                    hiddenForDesktop = []
                }
            }
        case "desktop_icons":
            // The icons on the desktop and where they are on screen, from Finder's accessibility tree.
            guard let finder = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder").first else { reply(error: "Finder isn't running"); return }
            let root = AXUIElementCreateApplication(finder.processIdentifier)
            var icons: [[String: Any]] = []
            for el in (axAttr(root, kAXChildrenAttribute) as? [AXUIElement]) ?? [] where (axString(el, kAXDescriptionAttribute) ?? axString(el, kAXTitleAttribute)) == "desktop" {
                for g in (axAttr(el, kAXChildrenAttribute) as? [AXUIElement]) ?? [] {
                    for icon in (axAttr(g, kAXChildrenAttribute) as? [AXUIElement]) ?? [] {
                        guard let name = axString(icon, kAXTitleAttribute), let f = axFrame(icon) else { continue }
                        icons.append(["name": name, "x": f.minX, "y": f.minY, "w": f.width, "h": f.height])
                    }
                }
            }
            reply(["icons": icons])
        case "present":
            // What was just worked on, in front of the user. Nothing to do when it already is.
            guard let app = takeReached(), !app.isTerminated else { reply(["moved": false]); return }
            if NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier { reply(["moved": false, "name": app.label ?? ""]); return }
            showApp(app) { ok in reply(["moved": ok, "name": app.label ?? ""]) }
        case "tile":
            let apps = (msg["apps"] as? [String] ?? []).compactMap { runningApp($0) }
            guard apps.count >= 2 else { reply(error: "both apps must be running") ; return }
            if let e = tile(apps) { reply(error: e); return }
            // Read the frames back, so SkySurfing can check the windows really moved (some windows refuse a size).
            let screen = NSScreen.main?.visibleFrame ?? .zero, full = NSScreen.main?.frame ?? .zero
            let width = (screen.width / CGFloat(apps.count)).rounded(.down), top = full.maxY - screen.maxY
            func read() -> [[String: Any]] { apps.enumerated().map { i, app in
                let el = prepared(app)
                let w = axElement(el, kAXFocusedWindowAttribute) ?? axElement(el, kAXMainWindowAttribute)
                let f = w.flatMap { axFrame($0) } ?? .zero
                return ["app": app.label ?? "", "x": f.minX, "y": f.minY, "w": f.width, "h": f.height,
                        "wantX": screen.minX + CGFloat(i) * width, "wantY": top, "wantW": width]
            } }
            var frames = read()
            for _ in 0..<5 { // in place, 150 ms at most
                if frames.allSatisfy({ abs(($0["x"] as! CGFloat) - ($0["wantX"] as! CGFloat)) < 2 && abs(($0["w"] as! CGFloat) - width) < 2 }) { break }
                usleep(30_000); frames = read()
            }
            reply(["frames": frames])
        default: unknown()
        }
    }
}

// Apps, links, and the Mac's sound and appearance.
import Cocoa
import ApplicationServices

extension Request {
    func apps() {
        switch cmd {
        case "apps":
            let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.map {
                ["name": $0.label ?? "", "file": $0.bundleURL?.deletingPathExtension().lastPathComponent ?? "", "pid": Int($0.processIdentifier), "active": $0.isActive] as [String: Any] }
            reply(["apps": apps])
        case "instances":
            instanceLock.lock(); instanceNames = msg["names"] as? [String: String] ?? [:]; instanceLock.unlock()
            reply()
        case "frontmost":
            let a = NSWorkspace.shared.frontmostApplication
            if let a, let n = a.localizedName { instanceLock.lock(); lastInFront[n.lowercased()] = a.processIdentifier; instanceLock.unlock() }
            var r: [String: Any] = ["name": a?.label ?? "", "pid": Int(a?.processIdentifier ?? 0)]
            if msg["behind"] as? Bool == true, let b = appBehind(a?.processIdentifier ?? 0) { r["behind"] = b.label ?? "" }
            reply(r)
        case "open_app":
            var name = msg["name"] as? String ?? ""
            if ["browser", "the browser", "my browser", "default browser", "web browser", "internet"].contains(name.lowercased()),
               let def = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.com")!) {
                name = def.deletingPathExtension().lastPathComponent
            }
            if let profile = msg["profile"] as? String, !profile.isEmpty {
                // A window of that profile already open is brought forward (Chrome titles its windows "… - <profile name>"),
                // instead of opening yet another window.
                if let pname = msg["profileName"] as? String, !pname.isEmpty, let app = runningApp(name) {
                    let wins = (axAttr(prepared(app), kAXWindowsAttribute) as? [AXUIElement]) ?? []
                    if let win = wins.first(where: { (axString($0, kAXTitleAttribute) ?? "").lowercased().hasSuffix(" - \(pname.lowercased())") }) {
                        AXUIElementSetAttributeValue(win, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
                        AXUIElementPerformAction(win, kAXRaiseAction as CFString)
                        bringForward(app)
                        reply(["name": app.label ?? name, "profile": profile, "reused": true]); return
                    }
                }
                // otherwise a Chromium profile opens as its own window: open -na "<app>" --args --profile-directory=<dir>
                let appName = findAppURL(name)?.deletingPathExtension().lastPathComponent ?? name
                let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/open")
                p.arguments = ["-na", appName, "--args", "--profile-directory=\(profile)"]
                do { try p.run(); p.waitUntilExit() } catch { reply(error: "\(error)"); return }
                if p.terminationStatus == 0 { reply(["name": appName, "profile": profile]) } else { reply(error: "could not open \(appName) with profile \(profile)") }
            } else if let app = runningApp(name), app.activationPolicy == .regular, !name.isEmpty {
                showApp(app) { ok in ok ? reply(["name": app.label ?? name, "launched": false]) : reply(error: "\(app.label ?? name) is running but did not come to the front") }
            } else if let url = findAppURL(name) {
                NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { app, err in
                    guard err == nil, let app else { reply(error: err?.localizedDescription ?? "\(url.lastPathComponent) didn't open"); return }
                    showApp(app, launched: true) { ok in reply(["name": app.label ?? url.lastPathComponent, "launched": true, "front": ok]) }
                }
            } else { reply(error: "no app named \(name)") }
        case "quit_app":
            // Quitting is destructive, so only an exact name (or a known alias) counts, never a partial match.
            let want = canonical(msg["name"] as? String ?? "")
            // Exact only: the name in the menu bar, or the app's file name ("Visual Studio Code" runs as "Code").
            guard !want.isEmpty, let app = NSWorkspace.shared.runningApplications.first(where: {
                $0.activationPolicy == .regular && (($0.label ?? "").lowercased().replacingOccurrences(of: "\u{200e}", with: "") == want
                    || ($0.bundleURL?.deletingPathExtension().lastPathComponent.lowercased() ?? "") == want)
            }) else { reply(error: "app not running"); return }
            if let stop = checkAction(msg, app: app, element: nil, forced: .confirm("Quit")) { reply(stop); return }
            reply(["name": app.label ?? "", "quit": app.terminate()])
        case "open_url":
            guard let s = msg["url"] as? String, let url = URL(string: s.contains("://") || s.hasPrefix("x-apple.systempreferences:") ? s : "https://" + s) else { reply(error: "bad url"); return }
            // An app's own link ("claude://…") with several copies of that app running: macOS hands it to whichever it likes,
            // so it's sent to that one copy. macOS asks once whether SkySurfing may control it.
            if let scheme = url.scheme, !["http", "https"].contains(scheme), let to = runningApp(msg["app"]), let id = to.bundleIdentifier,
               NSRunningApplication.runningApplications(withBundleIdentifier: id).count > 1,
               NSWorkspace.shared.urlForApplication(toOpen: url).flatMap({ Bundle(url: $0)?.bundleIdentifier }) == id {
                let getURL = AEEventID(kAEGetURL) // the class and the event are both 'GURL'
                let event = NSAppleEventDescriptor(eventClass: AEEventClass(kInternetEventClass), eventID: getURL, targetDescriptor: NSAppleEventDescriptor(processIdentifier: to.processIdentifier),
                                                   returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
                event.setParam(NSAppleEventDescriptor(string: url.absoluteString), forKeyword: AEKeyword(keyDirectObject))
                do { _ = try event.sendEvent(options: [.waitForReply, .canInteract], timeout: 13); reply(["url": url.absoluteString, "app": to.label ?? "", "pid": Int(to.processIdentifier)]) }
                catch where (error as NSError).code == -1712 { reply(error: maybeDone, extra: ["uncertain": true]) } // no answer before Node gives up (15 s)
                catch { reply(error: (error as NSError).code == -1743 ? "macOS doesn't let SkySurfing control \(to.label ?? "this app"): System Settings, Privacy & Security, Automation" : error.localizedDescription) }
                return
            }
            // The page is only useful in front: the browser is brought there, whatever was in front before.
            func opened(_ app: NSRunningApplication?, _ err: Error?, _ name: String) {
                if let err { reply(error: err.localizedDescription); return }
                guard let app else { reply(["url": url.absoluteString, "app": name]); return }
                showApp(app, launched: true) { ok in reply(["url": url.absoluteString, "app": name, "front": ok]) }
            }
            // A tab already showing this page is brought forward instead of opening a duplicate (scriptable Chromium browsers).
            if let a = msg["app"] as? String, let tab = reuseTab(app: a, url: url) {
                guard let app = runningApp(a) else { reply(["url": url.absoluteString, "app": a, "reused": tab]); return }
                showApp(app) { ok in reply(["url": url.absoluteString, "app": a, "reused": tab, "front": ok]) }
                return
            }
            if let a = msg["app"] as? String, !a.isEmpty, let appURL = runningApp(a)?.bundleURL ?? findAppURL(a) {
                NSWorkspace.shared.open([url], withApplicationAt: appURL, configuration: NSWorkspace.OpenConfiguration()) { app, err in
                    opened(app, err, appURL.lastPathComponent)
                }
            } else {
                NSWorkspace.shared.open(url, configuration: NSWorkspace.OpenConfiguration()) { app, err in opened(app, err, app?.label ?? "") }
            }
        case "applescript":
            let src = msg["source"] as? String ?? ""
            DispatchQueue.main.async {
                var err: NSDictionary?
                let out = NSAppleScript(source: src)?.executeAndReturnError(&err)
                if let err { reply(error: (err[NSAppleScript.errorMessage] as? String) ?? "applescript error") }
                else { reply(["result": out?.stringValue ?? ""]) }
            }
        case "appearance":
            // The Mac's dark mode, on or off. The script is fixed: only true, false or "the other one" comes from outside. The reply says what
            // the Mac shows afterwards. macOS asks once whether SkySurfing may control System Events.
            let wanted = msg["dark"] as? Bool
            guard wanted != nil || msg["toggle"] as? Bool == true else { reply(error: "appearance needs dark: true or false, or toggle: true"); return }
            DispatchQueue.main.async {
                if stopped(msg) { reply(blocked("Stopped")); return }
                CFPreferencesAppSynchronize(kCFPreferencesAnyApplication)
                let before = CFPreferencesCopyAppValue("AppleInterfaceStyle" as CFString, kCFPreferencesAnyApplication) as? String == "Dark"
                var err: NSDictionary?
                let out = NSAppleScript(source: """
                with timeout of 13 seconds
                  tell application "System Events" to tell appearance preferences
                    set dark mode to \(wanted.map { "\($0)" } ?? "not dark mode")
                    return dark mode
                  end tell
                end timeout
                """)?.executeAndReturnError(&err)
                let code = err?[NSAppleScript.errorNumber] as? Int
                if code == -1743 { reply(error: "macOS doesn't let SkySurfing change the appearance: System Settings, Privacy & Security, Automation, System Events") }
                else if code == -1712 { reply(error: maybeDone, extra: ["uncertain": true]) } // no answer before Node gives up (15 s)
                else if let err { reply(error: (err[NSAppleScript.errorMessage] as? String) ?? "could not change the appearance") }
                else if let now = out?.booleanValue, wanted == nil || now == wanted { reply(["before": before, "dark": now]) }
                else { reply(error: "macOS kept its appearance") }
            }
        case "volume":
            // System output volume, 0-100. set: a level; change: a step up or down; mute: true or false.
            DispatchQueue.main.async {
                func run(_ src: String) -> String? {
                    var err: NSDictionary?
                    let out = NSAppleScript(source: src)?.executeAndReturnError(&err)
                    return err == nil ? (out?.stringValue ?? "") : nil
                }
                guard let now = run("output volume of (get volume settings)").flatMap({ Int($0) }) else { reply(error: "can't read the volume"); return }
                if let mute = msg["mute"] as? Bool { _ = run("set volume output muted \(mute)") }
                else if (msg["set"] as? Int ?? msg["change"] as? Int ?? 0) > 0 { _ = run("set volume output muted false") } // louder, and still silent?
                var level = now
                if let set = msg["set"] as? Int { level = set } else if let change = msg["change"] as? Int { level = now + change }
                level = max(0, min(100, level))
                if level != now { _ = run("set volume output volume \(level)") }
                let after = run("output volume of (get volume settings)").flatMap { Int($0) } ?? -1
                let muted = run("output muted of (get volume settings)") == "true"
                reply(["before": now, "volume": after, "muted": muted])
            }
        default: unknown()
        }
    }
}

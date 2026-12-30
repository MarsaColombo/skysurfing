// Doing: pressing, writing, keys and the mouse. Every one goes through checkAction.
import Cocoa
import ApplicationServices

extension Request {
    func acting() {
        switch cmd {
        case "press_text":
            // Presses the link or button whose text best matches, without a model: "open the Kipling link".
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let q = msg["query"] as? String ?? ""
            guard let w = focusedWindow(prepared(app)) else { reply(error: "no window"); return }
            var sure = memo(app.processIdentifier, window: w).started >= t0 // about to be read, for this very request
            var found = findPressable(app, w, q)
            // The map may miss a change the app didn't announce. The exact words are checked on the control itself; anything
            // less is looked for again in the window as it is now, where a better match may have appeared.
            if !sure, let f = found, f.text.lowercased() == q.lowercased() { let n = axNode(f.el); sure = !n.role.isEmpty && [n.title, n.desc, n.value].contains(f.text) }
            if !sure { reread(app.processIdentifier); found = findPressable(app, w, q) }
            guard let hit = found else { reply(error: "nothing called “\(q.lowercased())” to press"); return }
            if let stop = checkAction(msg, app: app, element: hit.el, label: hit.text) { reply(stop); return }
            showGhost(on: hit.el, name: agent, label: String(hit.text.prefix(40)))
            if stopped(msg) { reply(blocked("Stopped")); return }
            let r = perform(hit.el, kAXPressAction)
            if r == .success { reply(["pressed": hit.text]) }
            else if notPressed(r) { reply(error: "could not press “\(hit.text)”") }
            else { reply(error: maybeDone, extra: ["uncertain": true]) }
        case "press":
            guard let ref = msg["ref"] as? String, let el = element(ref) else { reply(error: "unknown ref, take a new snapshot"); return }
            guard let app = appOf(el) else { reply(blocked("Control no longer available")); return }
            if let stop = checkAction(msg, app: app, element: el) { reply(stop); return }
            showGhost(on: el, name: agent, label: axString(el, kAXTitleAttribute) ?? axString(el, kAXDescriptionAttribute) ?? ref)
            if stopped(msg) { reply(blocked("Stopped")); return }
            // Another way only when this one was not carried out, for sure.
            var r = perform(el, kAXPressAction), via = "AXPress"
            if notPressed(r) { r = perform(el, "AXConfirm"); via = "AXConfirm" }
            if r == .success { reply(["via": via]) }
            else if !notPressed(r) { reply(error: maybeDone, extra: ["uncertain": true]) }
            else if msg["mouse"] as? Bool == true, let f = axFrame(el) {
                let p = CGPoint(x: f.midX, y: f.midY)
                guard let hit = controlAt(p), CFEqual(hit, el) else { reply(blocked("Point no longer matches control")); return }
                for type in [CGEventType.leftMouseDown, .leftMouseUp] {
                    CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
                }
                reply(["via": "mouse"])
            } else { reply(error: "press failed (AX error \(r.rawValue)); retry with mouse:true") }
        case "set_value":
            guard let ref = msg["ref"] as? String, let el = element(ref) else { reply(error: "unknown ref, take a new snapshot"); return }
            let text = msg["text"] as? String ?? ""
            showGhost(on: el, name: agent, label: "“\(text.prefix(24))”")
            AXUIElementSetAttributeValue(el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
            let before = axString(el, kAXSubroleAttribute) == "AXSecureTextField" ? nil : axString(el, kAXValueAttribute) ?? ""
            if stopped(msg) { reply(blocked("Stopped")); return }
            let r = setText(el, text)
            if r == .success, let app = appOf(el) { noteTyped(text, app.processIdentifier, before: before, added: false); markEdited(el, app.processIdentifier) }
            if r == .success { reply(["via": "AXValue"]) }
            else if r == .cannotComplete { reply(error: maybeDone, extra: ["uncertain": true]) } // typing it as well would write it twice
            else { reply(error: "set value failed (AX error \(r.rawValue)); focus it and use type") }
        case "type":
            let text = msg["text"] as? String ?? ""
            guard let app = runningApp(msg["app"]) else { reply(blocked("Target app not running")); return }
            noteTyped(text, app.processIdentifier, before: focusedText(app.processIdentifier), added: true)
            typeText(text, pid: msg["app"] == nil ? nil : app.processIdentifier)
            reply(["chars": text.count])
        case "key":
            let combo = msg["combo"] as? String ?? ""
            let keys = ActionPolicy.keys(combo)
            var pid: pid_t?
            if ActionPolicy.needsTarget(keys) || msg["approval"] != nil {
                guard let app = runningApp(msg["app"]) else { reply(blocked("Target app not running")); return }
                var field = axElement(prepared(app), kAXFocusedUIElementAttribute)
                // An app in the background says nothing about its focus (a message just written in one of three Claudes).
                // Bring it forward and check the field that really has the keyboard.
                if field == nil && NSWorkspace.shared.frontmostApplication?.processIdentifier != app.processIdentifier {
                    bringForward(app)
                    for _ in 0..<60 where field == nil { usleep(20_000); field = axElement(prepared(app), kAXFocusedUIElementAttribute) }
                }
                // Text written an instant ago is still settling in a web page, and the approval holds only for the field exactly
                // as it was checked: wait until two looks in a row agree (1 s at most). When the field ends with what SkySurfing just
                // wrote there, all of it has arrived and the second look comes sooner.
                if msg["approval"] == nil {
                    func look() -> (AXUIElement?, String, String) {
                        let f = axElement(prepared(app), kAXFocusedUIElementAttribute)
                        let w = f.flatMap { axElement($0, kAXWindowAttribute) }
                        return (f, f.flatMap { axString($0, kAXValueAttribute) } ?? "", w.flatMap { axString($0, kAXTitleAttribute) } ?? "")
                    }
                    var last = look()
                    let start = nowMs()
                    while nowMs() - start < 1000 {
                        usleep(received(last.1, app.processIdentifier) ? 30_000 : 120_000)
                        let next = look(), same = next.0 == last.0 && next.1 == last.1 && next.2 == last.2
                        last = next
                        if same { break }
                    }
                    field = last.0 ?? field
                }
                if let stop = checkAction(msg, app: app, element: field, keys: keys) { reply(stop); return }
                // Answering in SkySurfing's own window leaves SkySurfing in front, and an app in the background ignores its shortcuts.
                if msg["approval"] != nil && NSWorkspace.shared.frontmostApplication?.processIdentifier != app.processIdentifier {
                    bringForward(app)
                    for _ in 0..<50 where NSWorkspace.shared.frontmostApplication?.processIdentifier != app.processIdentifier { usleep(10_000) }
                    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier else { reply(error: "Could not bring the app to the front"); return }
                    usleep(150_000) // its window takes the keyboard a moment after it comes forward, and nothing says when
                }
                pid = app.processIdentifier
            } else if msg["app"] != nil {
                guard let app = runningApp(msg["app"]) else { reply(blocked("Target app not running")); return }
                pid = app.processIdentifier
            }
            if Set(keys) == ["cmd", "n"] || Set(keys) == ["command", "n"], let app = runningApp(msg["app"]), app.localizedName == "Claude" {
                let field = messageField(app)?.el, title = windowTitle(app)
                watchLock.lock(); beforeNew[app.processIdentifier] = (field, title); watchLock.unlock()
            }
            if stopped(msg) { reply(blocked("Stopped")); return }
            if let e = pressCombo(combo, pid: pid) { reply(error: e) } else { reply() }
        case "mouse":
            // x, y and points are screen points (top-left origin)
            let action = msg["action"] as? String ?? "click"
            var pts: [(CGPoint, Double)] = []
            if let raw = msg["points"] as? [[Double]] { pts = raw.map { (CGPoint(x: $0[0], y: $0[1]), $0.count > 2 ? $0[2] : 8) } }
            else { pts = [(CGPoint(x: msg["x"] as? Double ?? 0, y: msg["y"] as? Double ?? 0), 0)] }
            if let to = msg["to"] as? [Double], to.count == 2 { pts += cursorPath(from: pts[0].0, to: CGPoint(x: to[0], y: to[1]), CursorSpeed(msg["speed"])) }
            if let f = pts.first?.0 { DispatchQueue.main.async { overlay.ghost(agent, x: f.x, y: f.y, color: colorFor(agent), label: msg["label"] as? String ?? action) } }
            workQueue.async {
                if stopped(msg) { reply(blocked("Stopped")); return }
                guard let target = runningApp(msg["app"]) else { reply(blocked("Target app not running")); return }
                reply(mouseGesture(action, points: pts, typeAfter: msg["type"] as? String, app: target, msg: msg))
            }
            return
        case "draw":
            DispatchQueue.main.async { overlay.draw(msg) }
            reply()
        default: unknown()
        }
    }
}

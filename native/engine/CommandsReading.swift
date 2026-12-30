// Looking: windows, tabs, text, pictures, and pointing things out.
import Cocoa
import ApplicationServices

extension Request {
    func reading() {
        switch cmd {
        case "snapshot":
            guard AXIsProcessTrusted() else { reply(error: "Accessibility permission missing for this terminal"); return }
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            reply(snapshot(app: app, maxNodes: msg["max"] as? Int ?? 220))
            attend(app)
        case "menu_item":
            // An item of the app's menus by its words ("Export as PDF…", "View > Zoom In"), found without opening them. It is
            // pressed with "press", which checks it like any button.
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            guard let el = menuItem(app, msg["name"] as? String ?? "") else { reply(error: "no such menu item"); return }
            guard axAttr(el, kAXEnabledAttribute) as? Bool != false else { reply(error: "that menu item is greyed out right now"); return }
            refLock.lock(); refCounter += 1; let ref = "m\(refCounter)"; refs[ref] = el; refLock.unlock()
            reply(["ref": ref])
        case "prime":
            var n = 0
            for a in NSWorkspace.shared.runningApplications where a.activationPolicy == .regular { _ = prepared(a); n += 1 }
            reply(["apps": n])
        case "tabs", "switch_tab":
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let all = tabs(app: app)
            if cmd == "tabs" { reply(["app": app.label ?? "", "tabs": all.map { $0.title }]); return }
            let words = (msg["query"] as? String ?? "").lowercased().split(separator: " ").map(String.init).filter { $0.count > 1 }
            let scored = all.map { t -> (Int, (title: String, el: AXUIElement)) in
                let title = t.title.lowercased()
                return (words.filter { title.contains($0) }.count, t)
            }.filter { $0.0 > 0 }.sorted { $0.0 > $1.0 }
            guard let best = scored.first?.1 else { reply(error: "no open tab matches", extra: ["tabs": all.map { $0.title }.prefix(30).map { $0 }]); return }
            showGhost(on: best.el, name: agent, label: String(best.title.prefix(40)))
            _ = AXUIElementPerformAction(best.el, kAXPressAction as CFString)
            bringForward(app)
            reply(["tab": best.title, "app": app.label ?? ""])
        case "point":
            // "Show me": the ghost cursor and a box go to a control, by [ref] or by its words. Nothing is pressed and the real
            // cursor stays where it is.
            var target: (el: AXUIElement, text: String)?
            if let ref = msg["ref"] as? String {
                guard let el = element(ref.filter { $0.isLetter || $0.isNumber }) else { reply(error: "unknown ref, take a new snapshot"); return }
                target = (el, axString(el, kAXTitleAttribute) ?? axString(el, kAXDescriptionAttribute) ?? "")
            } else {
                guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
                guard let w = focusedWindow(prepared(app)) else { reply(error: "no window"); return }
                let q = msg["query"] as? String ?? ""
                if q.isEmpty { reply(error: "point needs a ref or a query"); return }
                target = findPressable(app, w, q, anywhere: true) ?? findTextElements(app: app, query: q, max: 1).hits.first.map { ($0.el, $0.text) }
            }
            guard let target else { reply(error: "nothing called “\(msg["query"] as? String ?? "")” to show"); return }
            let label = msg["label"] as? String ?? String(target.text.prefix(40))
            let frame = axElement(target.el, kAXWindowAttribute).flatMap { axFrame($0) } ?? (NSScreen.main?.frame ?? .zero)
            let (shown, scrolled) = showAndHighlight([(target.el, label)], window: frame)
            guard shown > 0, let f = axFrame(target.el) else { reply(error: "“\(label)” is not on screen"); return }
            showGhost(on: target.el, name: agent, label: label)
            reply(["pointed": target.text, "x": f.midX, "y": f.midY, "scrolled": scrolled])
        case "field":
            // The place to write a message, as a [ref]: focus: put the keyboard there; wait: up to so many ms for it to appear;
            // new: the one of the session cmd+n just asked for, not the one that was there before.
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let pid = app.processIdentifier
            watchLock.lock(); let before = msg["new"] as? Bool == true ? beforeNew[pid] : nil; watchLock.unlock()
            let hit = until(pid, max: min(msg["wait"] as? Double ?? 0, 10_000), stop: { stopped(msg, any: true) }) { () -> (el: AXUIElement, known: Bool)? in
                guard let f = messageField(app) else { return nil }
                guard let before else { return f }
                return f.el != before.field || windowTitle(app) != before.title ? f : nil
            }
            guard let hit else { reply(error: before == nil ? "no place to write a message" : "the new session's field didn't appear"); return }
            var focused = axElement(prepared(app), kAXFocusedUIElementAttribute) == hit.el
            if msg["focus"] as? Bool == true && !focused {
                AXUIElementSetAttributeValue(hit.el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
                focused = until(pid, max: 500) { axElement(prepared(app), kAXFocusedUIElementAttribute) == hit.el ? true : nil } ?? false
            }
            refLock.lock(); refCounter += 1; let ref = "f\(refCounter)"; refs[ref] = hit.el; refLock.unlock()
            reply(["ref": ref, "app": app.label ?? "", "pid": Int(pid), "focused": focused, "known": hit.known, "chars": (axString(hit.el, kAXValueAttribute) ?? "").count])
        case "wait_for":
            // for: "window" (it has one), "loaded" (its page has loaded), "answer" (Claude has finished: the end of the
            // conversation comes back). max: ms.
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let pid = app.processIdentifier, what = msg["for"] as? String ?? "window"
            let quit = { stopped(msg, any: true) || app.isTerminated }
            switch what {
            case "window":
                let ok = until(pid, max: msg["max"] as? Double ?? 3000, poll: 30, stop: quit) { focusedWindow(prepared(app)).flatMap { axFrame($0) }.flatMap { $0.width > 1 ? true : nil } } ?? false
                if ok { reply(["window": windowTitle(app)]) } else { reply(error: "no window yet") }
            case "loaded":
                let ok = until(pid, max: msg["max"] as? Double ?? 5000, fresh: true, stop: quit) { () -> Bool? in pageLoaded(app) == true ? true : nil } ?? false
                if ok { reply() } else { reply(error: "the page is still loading") }
            case "answer":
                var last = "", since = nowMs(), sawStop = false
                let text = until(pid, max: msg["max"] as? Double ?? 40_000, poll: 250, gap: 100, fresh: true, stop: quit) { () -> String? in // the stream of an answer isn't always announced
                    let now = windowText(app: app, maxChars: 60_000, fromEnd: true)["text"] as? String ?? "", busy = stillAnswering(app)
                    if busy { sawStop = true }
                    if now != last || busy { last = now; since = nowMs() }
                    // Seen working, then not: a short calm is enough. Never seen working: the answer may not have begun.
                    return !busy && hasAnswer(now) && nowMs() - since >= (sawStop ? 200 : 1200) ? now : nil
                }
                if quit() { reply(blocked("Stopped")); return }
                reply(["app": app.label ?? "", "window": windowTitle(app), "text": String((text ?? last).suffix(msg["chars"] as? Int ?? 6000)), "finished": text != nil])
            default: reply(error: "wait_for: window, loaded or answer")
            }
        case "find_text":
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let found = findTextElements(app: app, query: msg["query"] as? String ?? "", max: msg["max"] as? Int ?? 25)
            var shown = 0, scrolled = false
            if msg["highlight"] as? Bool != false, !found.hits.isEmpty {
                let label = msg["label"] as? String ?? ""
                (shown, scrolled) = showAndHighlight(found.hits.map { ($0.el, label) }, window: found.window)
            }
            reply(["app": app.label ?? "", "count": found.hits.count, "onScreen": shown, "scrolled": scrolled,
                   "hits": found.hits.map { ["text": $0.text, "role": $0.role] }])
        case "canvas":
            let action = msg["action"] as? String ?? "render"
            DispatchQueue.main.async {
                if action == "hide" { canvas.hide(); reply(); return }
                if action == "preload", let html = msg["html"] as? String { canvas.prepare(html: html); reply(); return }
                if let html = msg["html"] as? String, !canvas.visible { canvas.show(html: html) }
                if action == "show" { reply(); return }
                canvas.render(msg["data"] as? [String: Any] ?? [:]) { v, err in
                    if let err { reply(error: err) } else if let d = v as? [String: Any], d["ok"] as? Bool == false { reply(error: d["error"] as? String ?? "render failed") } else { reply() }
                }
            }
        case "highlight":
            var rects: [(CGRect, String)] = []
            var byRef: [(el: AXUIElement, label: String)] = []
            for item in msg["items"] as? [[String: Any]] ?? [] {
                if let ref = item["ref"] as? String, let el = element(ref.filter { $0.isLetter || $0.isNumber }) { byRef.append((el, item["label"] as? String ?? "")) }
                else if let x = item["x"] as? Double, let y = item["y"] as? Double, let w = item["w"] as? Double, let h = item["h"] as? Double {
                    rects.append((CGRect(x: x, y: y, width: w, height: h), item["label"] as? String ?? ""))
                }
            }
            var shown = 0, scrolled = false
            if !byRef.isEmpty {
                // refs from a snapshot may point below the fold: scroll the first into view before boxing
                let win = (NSWorkspace.shared.frontmostApplication.map { prepared($0) }).flatMap { axElement($0, kAXFocusedWindowAttribute) }.flatMap { axFrame($0) } ?? (NSScreen.main?.frame ?? .zero)
                (shown, scrolled) = showAndHighlight(byRef, window: win)
            }
            DispatchQueue.main.async { for (r, l) in rects { overlay.highlight(r, label: l, color: .systemGreen) } }
            reply(["boxes": rects.count + shown, "scrolled": scrolled])
        case "text":
            guard AXIsProcessTrusted() else { reply(error: "Accessibility permission missing for this terminal"); return }
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let maxChars = msg["max"] as? Int ?? 6000
            var r = windowText(app: app, maxChars: maxChars)
            let pid = app.processIdentifier
            // A browser builds its page tree on first request; give it a moment once.
            if isChromium(app), (r["chars"] as? Int ?? 0) < 200 {
                _ = until(pid, max: 250, fresh: true) { () -> Bool? in r = windowText(app: app, maxChars: maxChars); return (r["chars"] as? Int ?? 0) >= 200 ? true : nil }
            }
            if msg["settle"] as? Bool == true {
                // Wait for the page: the same text for a moment, and the page itself saying it has loaded. A page with little
                // text may still be filling in, so it gets longer; a short page no longer costs the whole 3 s.
                let start = nowMs()
                var prev = r["text"] as? String ?? "", since = start
                while nowMs() - start < 3000 {
                    let loaded = pageLoaded(app)
                    let n = r["chars"] as? Int ?? 0
                    if n > 0 || loaded == nil, loaded != false, nowMs() - since >= (n >= 300 ? 100 : 600) { break }
                    watch(pid).wait(since: watch(pid).gen, ms: 50)
                    reread(pid) // read for real: what a page adds without saying so is the very thing awaited
                    r = windowText(app: app, maxChars: maxChars)
                    if r["text"] as? String != prev { prev = r["text"] as? String ?? ""; since = nowMs() }
                }
                r["settledMs"] = Int(nowMs() - start)
            }
            reply(r)
        case "screen":
            let f = NSScreen.main?.frame ?? .zero
            reply(["w": f.width, "h": f.height])
        case "window_shot":
            guard let app = runningApp(msg["app"]) else { reply(error: "app not running"); return }
            let c = (msg["crop"] as? [Double]).flatMap { $0.count == 4 ? CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) : nil }
            if let shot = windowShot(app, maxWidth: CGFloat(msg["maxWidth"] as? Double ?? 1280), crop: c, zoom: CGFloat(msg["zoom"] as? Double ?? 2.5)) { reply(shot) } else { reply(error: "no visible window (or Screen Recording permission missing)") }
        case "front_window":
            // A cheap look at what's in front, for checking an action's outcome: app, window title and, for a browser,
            // the page address. No page text.
            guard let a = NSWorkspace.shared.frontmostApplication else { reply(error: "no app in front"); return }
            let el = prepared(a)
            let w = axElement(el, kAXFocusedWindowAttribute) ?? axElement(el, kAXMainWindowAttribute)
            var url = ""
            if let w {
                if let d = axString(w, "AXDocument"), !d.isEmpty { url = d }
                var queue: [(AXUIElement, Int)] = [(w, 0)], seen = 0
                while url.isEmpty, !queue.isEmpty, seen < 400 {
                    let (node, depth) = queue.removeFirst(); seen += 1
                    if axString(node, kAXRoleAttribute) == "AXWebArea" {
                        if let u = axAttr(node, "AXURL") { url = (u as? URL)?.absoluteString ?? "\(u)" }
                        break
                    }
                    if depth < 8, let kids = axAttr(node, kAXChildrenAttribute) as? [AXUIElement] { queue.append(contentsOf: kids.map { ($0, depth + 1) }) }
                }
            }
            reply(["app": a.label ?? "", "title": w.flatMap { axString($0, kAXTitleAttribute) } ?? "", "url": url, "trusted": AXIsProcessTrusted()])
        default: unknown()
        }
    }
}

// Reading a window: its text, tabs, controls and the state of a conversation.
import Cocoa
import ApplicationServices

// Readable text of the front window (page text in browsers), for "find" and "what does it say" requests.
func windowText(app: NSRunningApplication, maxChars: Int, fromEnd: Bool = false) -> [String: Any] {
    let t0 = nowMs()
    let appEl = prepared(app)
    guard let w = focusedWindow(appEl) else {
        return ["app": app.label ?? "", "text": "", "ms": Int(nowMs() - t0), "note": "no window"]
    }
    let m = memo(app.processIdentifier, window: w)
    var out: [String] = []
    var chars = 0, nodes = 0
    var url = ""
    func walk(_ el: AXUIElement, depth: Int) {
        if chars >= maxChars || nodes > 6000 || depth > 60 { return }
        nodes += 1
        let n = m.node(el), role = n.role
        if role == "AXWebArea" && url.isEmpty, let u = axAttr(el, "AXURL") { url = (u as? URL)?.absoluteString ?? "\(u)" }
        var piece = ""
        switch role {
        case "AXStaticText": piece = n.value ?? ""
        case "AXHeading": piece = "# " + (n.title ?? n.desc ?? "")
        case "AXLink":
            let t = n.title ?? n.desc ?? ""
            if !t.isEmpty { piece = "[link] " + t }
        case "AXTextField", "AXTextArea", "AXSearchField":
            if let v = n.value, v.count < 400 { piece = "[field] " + v }
        default: break
        }
        piece = piece.trimmingCharacters(in: .whitespacesAndNewlines)
        func keep() { if !piece.isEmpty && piece != "# " && out.last != piece { out.append(piece); chars += piece.count + 1 } }
        if !fromEnd { keep() }
        if !(role == "AXStaticText" || role == "AXLink" && !piece.isEmpty) {
            for k in fromEnd ? n.kids.reversed() : n.kids { walk(k, depth: depth + 1); if chars >= maxChars { return } }
        }
        if fromEnd { keep() }
    }
    walk(w, depth: 0)
    var text = (fromEnd ? out.reversed() : out).joined(separator: "\n")
    if text.count > maxChars { text = String(fromEnd ? text.suffix(maxChars) : text.prefix(maxChars)) }
    return ["app": app.label ?? "", "window": axString(w, kAXTitleAttribute) ?? "", "url": url, "text": text,
            "chars": text.count, "truncated": chars >= maxChars, "mapAge": max(0, Int(t0 - m.started)), "ms": Int(nowMs() - t0)]
}

// Browser tabs of the front window: Chromium shows them as radio buttons, Safari as tabs.
func tabs(app: NSRunningApplication) -> [(title: String, el: AXUIElement)] {
    let appEl = prepared(app)
    guard let w = axElement(appEl, kAXFocusedWindowAttribute) ?? axElement(appEl, kAXMainWindowAttribute) else { return [] }
    var out: [(String, AXUIElement)] = []
    var seen = 0
    func walk(_ el: AXUIElement, depth: Int) {
        if depth > 14 || seen > 3000 { return }
        seen += 1
        let role = axString(el, kAXRoleAttribute) ?? ""
        if role == "AXWebArea" { return } // tabs live in the browser chrome, not the page
        if role == "AXRadioButton" || role == "AXTab" {
            let t = axString(el, kAXTitleAttribute) ?? axString(el, kAXDescriptionAttribute) ?? ""
            if !t.isEmpty { out.append((t, el)) }
        }
        guard let kids = axAttr(el, kAXChildrenAttribute) as? [AXUIElement] else { return }
        for k in kids { walk(k, depth: depth + 1) }
    }
    walk(w, depth: 0)
    return out
}

// Every piece of text in the front window that contains the query, on screen or scrolled out of view.
// Words as they are said: apps write "Wi‑Fi" with a hyphen that doesn't break, "d’écran" with a curly apostrophe.
func asSaid(_ s: String) -> String {
    let l = s.lowercased()
    if l.utf8.allSatisfy({ $0 < 128 }) { return l }
    let plain: [Unicode.Scalar: Unicode.Scalar] = ["\u{2010}": "-", "\u{2011}": "-", "\u{2019}": "'", "\u{00A0}": " ", "\u{202F}": " "]
    var out = String.UnicodeScalarView()
    for u in l.unicodeScalars { out.append(plain[u] ?? u) }
    return String(out)
}

func findTextElements(app: NSRunningApplication, query: String, max: Int) -> (window: CGRect, hits: [(el: AXUIElement, text: String, role: String)]) {
    let appEl = prepared(app)
    guard let w = focusedWindow(appEl) else { return (.zero, []) }
    let m = memo(app.processIdentifier, window: w)
    let q = asSaid(query)
    var out: [(AXUIElement, String, String)] = []
    var nodes = 0
    func walk(_ el: AXUIElement, depth: Int) {
        if out.count >= max || nodes > 60000 || depth > 80 { return }
        nodes += 1
        let n = m.node(el), role = n.role
        if ["AXStaticText", "AXLink", "AXButton", "AXHeading", "AXCell", "AXMenuItem", "AXTextField", "AXTextArea"].contains(role) {
            let t = [n.value, n.title, n.desc].compactMap { $0 }.first { !$0.isEmpty } ?? ""
            if asSaid(t).contains(q) {
                out.append((el, String(t.prefix(140)), role))
                if role == "AXStaticText" { return }
            }
        }
        for k in n.kids { walk(k, depth: depth + 1) }
    }
    walk(w, depth: 0)
    return (axFrame(w) ?? (NSScreen.main?.frame ?? .zero), out)
}

// The page of the window: has it finished loading? nil when the window holds no page.
func pageLoaded(_ app: NSRunningApplication) -> Bool? {
    let appEl = prepared(app)
    guard let w = focusedWindow(appEl) else { return nil }
    let m = memo(app.processIdentifier, window: w)
    var queue = [w], seen = 0
    while seen < queue.count, seen < 400 {
        let el = queue[seen], n = m.node(el); seen += 1
        if n.role == "AXWebArea" { return axAttr(el, "AXLoaded") as? Bool ?? true }
        queue.append(contentsOf: n.kids)
    }
    return nil
}

// The link or button whose text best matches the words, in what is on screen (or anywhere in the window).
func findPressable(_ app: NSRunningApplication, _ window: AXUIElement, _ query: String, anywhere: Bool = false) -> (el: AXUIElement, text: String)? {
    let q = asSaid(query), screen = NSScreen.main?.frame ?? .zero
    let m = memo(app.processIdentifier, window: window)
    var best: (el: AXUIElement, text: String, score: Int)?
    var nodes = 0
    func walk(_ el: AXUIElement, depth: Int) {
        if nodes > 9000 || depth > 70 { return }
        nodes += 1
        let n = m.node(el)
        if ["AXLink", "AXButton", "AXMenuItem", "AXTab", "AXRadioButton", "AXCheckBox", "AXPopUpButton"].contains(n.role) {
            var t = [n.title, n.desc, n.value].compactMap { $0 }.first { !$0.isEmpty } ?? ""
            if t.isEmpty { t = n.kids.map { m.node($0) }.compactMap { $0.value ?? $0.title }.joined(separator: " ") }
            let lt = asSaid(t)
            if !lt.isEmpty && lt.contains(q), anywhere || axFrame(el)?.intersects(screen) == true {
                let score = (lt == q ? 1000 : 0) - abs(lt.count - q.count) // exact text first, then the closest length
                if best == nil || score > best!.score { best = (el, t, score) }
            }
        }
        for k in n.kids { walk(k, depth: depth + 1) }
    }
    if !q.isEmpty { walk(window, depth: 0) }
    return best.map { ($0.el, $0.text) }
}

// The one enabled-or-not menu item with these words; its menus may be given too ("File > Export"). nil when several have them.
// The Apple menu (restart, shut down, log out) is left out: it is the Mac's, not the app's.
func menuItem(_ app: NSRunningApplication, _ path: String) -> AXUIElement? {
    let words = path.components(separatedBy: CharacterSet(charactersIn: ">›→")).map { plainMenu($0) }.filter { !$0.isEmpty }
    guard let last = words.last, let bar = axElement(prepared(app), kAXMenuBarAttribute) else { return nil }
    var hits: [AXUIElement] = [], seen = 0
    func walk(_ el: AXUIElement, _ above: [String]) {
        for k in axNode(el).kids where seen < 3000 {
            seen += 1
            let n = axNode(k), t = plainMenu(n.title ?? "")
            if n.role == "AXMenuItem", t == last, words.dropLast().allSatisfy({ above.contains($0) }) { hits.append(k) }
            walk(k, t.isEmpty ? above : above + [t])
        }
    }
    for top in axNode(bar).kids.dropFirst() { walk(top, [plainMenu(axNode(top).title ?? "")]) }
    return hits.count == 1 ? hits[0] : nil
}
private func plainMenu(_ s: String) -> String { asSaid(s.replacingOccurrences(of: "…", with: "").replacingOccurrences(of: "...", with: "")).trimmingCharacters(in: .whitespaces) }

// The place to write a message in an app (Claude's composer): found once, then only checked. Never a terminal's hidden
// field nor a search box.
var knownFields: [pid_t: AXUIElement] = [:] // under watchLock
func canHoldMessage(_ el: AXUIElement, in window: AXUIElement) -> CGRect? {
    let n = axNode(el)
    guard n.role == "AXTextArea" || n.role == "AXTextField", axString(el, kAXSubroleAttribute) == nil || !["AXSearchField", "AXSecureTextField"].contains(axString(el, kAXSubroleAttribute)!),
          let own = axElement(el, kAXWindowAttribute), own == window, let f = axFrame(el), f.width >= 120, f.height >= 10 else { return nil }
    let label = [n.title, n.desc, axString(el, kAXPlaceholderValueAttribute)].compactMap { $0 }.joined(separator: " ")
    return label.range(of: "terminal|search|recherche|address|adresse", options: [.regularExpression, .caseInsensitive]) == nil ? f : nil
}
func messageField(_ app: NSRunningApplication) -> (el: AXUIElement, known: Bool)? {
    let pid = app.processIdentifier, appEl = prepared(app)
    guard let w = focusedWindow(appEl) else { return nil }
    if let f = axElement(appEl, kAXFocusedUIElementAttribute), axString(f, kAXRoleAttribute) == "AXTextArea", canHoldMessage(f, in: w) != nil {
        watchLock.lock(); knownFields[pid] = f; watchLock.unlock()
        return (f, true)
    }
    watchLock.lock(); let known = knownFields[pid]; watchLock.unlock()
    if let known, canHoldMessage(known, in: w) != nil { return (known, true) }
    let m = memo(pid, window: w)
    var stack = [w], seen = 0
    var best: (el: AXUIElement, area: Bool, frame: CGRect)?
    while let el = stack.popLast(), seen < 6000 {
        seen += 1
        let n = m.node(el)
        if n.role == "AXTextArea" || n.role == "AXTextField" {
            guard let f = canHoldMessage(el, in: w) else { continue }
            let area = n.role == "AXTextArea"
            // A text area before a one-line field, then the lowest one in the window.
            if best == nil || (area && !best!.area) || (area == best!.area && f.maxY > best!.frame.maxY) { best = (el, area, f) }
        } else if n.role != "AXStaticText" { stack.append(contentsOf: n.kids) }
    }
    watchLock.lock(); knownFields[pid] = best?.el; watchLock.unlock()
    return best.map { ($0.el, false) }
}

// Whether the Claude app is still answering: it shows a stop button by the message field meanwhile. Elsewhere in the window
// the same word stops a task or a server.
func stillAnswering(_ app: NSRunningApplication) -> Bool {
    guard let w = focusedWindow(prepared(app)) else { return false }
    let m = memo(app.processIdentifier, window: w)
    // Every field, not the one that has the keyboard: that may be a comment or an editor beside the conversation.
    var fields: [CGRect] = [], stops: [CGRect] = []
    var stack = [w], seen = 0
    while let el = stack.popLast(), seen < 6000 {
        seen += 1
        let n = m.node(el)
        if n.role == "AXButton", isStopLabel([n.title, n.desc].compactMap { $0 }.first { !$0.isEmpty } ?? "") {
            guard let f = axFrame(el) else { return true }
            stops.append(f)
        } else if n.role == "AXTextArea" || n.role == "AXTextField" { if let f = canHoldMessage(el, in: w) { fields.append(f) } }
        if n.role != "AXStaticText" { stack.append(contentsOf: n.kids) }
    }
    return stops.contains { s in fields.isEmpty || fields.contains { $0.insetBy(dx: -120, dy: -90).intersects(s) } }
}
func isStopLabel(_ t: String) -> Bool {
    t.range(of: #"^(stop|interrupt|arrêter|interrompre)( (la |the )?(réponse( de claude)?|response|claude|claude[’']s response|session|generating|génération))?$"#, options: [.regularExpression, .caseInsensitive]) != nil
}
// Same rule as claudeAnswered in src/brain/agent.ts: after the last thing you said, Claude has said something.
func hasAnswer(_ text: String) -> Bool {
    let you = [text.range(of: "Vous avez dit", options: .backwards), text.range(of: "You said", options: .backwards)].compactMap { $0?.lowerBound }.max()
    guard let you else { return true }
    return text[you...].range(of: "Claude (a répondu|responded|said)", options: .regularExpression) != nil
}

// Text just written by SkySurfing, to know that a field has received it. In memory, for a few seconds.
var typedLast: (pid: pid_t, text: String, before: String, added: Bool, at: Double)? // under watchLock
func squeeze(_ s: String) -> String { s.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ") }
// before: what the field held; added: typed after it rather than put in its place. Unknown before, or a password: not noted.
func noteTyped(_ text: String, _ pid: pid_t, before: String?, added: Bool) {
    watchLock.lock(); defer { watchLock.unlock() }
    typedLast = before.flatMap { text.isEmpty ? nil : (pid, squeeze(text), squeeze($0), added, nowMs()) }
}
func focusedText(_ pid: pid_t) -> String? {
    let root = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(root, 0.4)
    guard let f = axElement(root, kAXFocusedUIElementAttribute), axString(f, kAXSubroleAttribute) != "AXSecureTextField" else { return nil }
    return axString(f, kAXValueAttribute)
}
// The field ends with all of it, and that is new: the same words already there before typing prove nothing.
func received(_ value: String, _ pid: pid_t) -> Bool {
    watchLock.lock(); let t = typedLast; watchLock.unlock()
    guard let t, t.pid == pid, nowMs() - t.at < 5000 else { return false }
    let v = squeeze(value)
    return v.hasSuffix(t.text) && v != t.before && (!t.added || v.count >= t.before.count + t.text.count)
}

// Scrolls the first element into view if none of them is visible, then boxes every one that is on screen.
// Returns (boxes drawn, whether it scrolled).
func showAndHighlight(_ els: [(el: AXUIElement, label: String)], window: CGRect) -> (Int, Bool) {
    let visible: (AXUIElement) -> CGRect? = { el in
        guard let f = axFrame(el), f.width > 1, f.height > 1, f.intersects(window) else { return nil }
        return f
    }
    var scrolled = false
    if let first = els.first, !els.contains(where: { visible($0.el) != nil }) {
        if AXUIElementPerformAction(first.el, "AXScrollToVisible" as CFString) == .success {
            scrolled = true
            var last: CGRect? // on screen and no longer moving, 300 ms at most
            for _ in 0..<15 { usleep(20_000); let f = visible(first.el); if f != nil && f == last { break }; last = f }
        }
    }
    let boxes = els.compactMap { e in visible(e.el).map { ($0, e.label) } }
    DispatchQueue.main.async { for (r, l) in boxes { overlay.highlight(r, label: l, color: .systemGreen) } }
    return (boxes.count, scrolled)
}

func snapshot(app: NSRunningApplication, maxNodes: Int) -> [String: Any] {
    let t0 = nowMs()
    let appEl = prepared(app)
    var lines: [String] = []
    var count = 0
    let prefix = String((app.label ?? "app").prefix(2)).lowercased()
    var newRefs: [String: AXUIElement] = [:]
    let window = focusedWindow(appEl)
    let m = memo(app.processIdentifier, window: window)
    let windowTitle = window.flatMap { axString($0, kAXTitleAttribute) } ?? ""
    func walk(_ el: AXUIElement, depth: Int) {
        if count >= maxNodes || depth > 30 { return }
        let n = m.node(el), role = n.role, title = n.title ?? "", desc = n.desc ?? "", value = n.value ?? "", help = n.help ?? ""
        let label = [title, desc, help].first { !$0.isEmpty } ?? ""
        let keep = actionableRoles.contains(role) || (role == "AXStaticText" && !value.isEmpty && value.count < 80 && depth < 14)
        if keep && (!label.isEmpty || !value.isEmpty || role.contains("Text") || role == "AXSearchField") {
            refLock.lock(); refCounter += 1; let ref = "\(prefix)\(refCounter)"; refLock.unlock()
            newRefs[ref] = el
            var line = "[\(ref)] \(role.replacingOccurrences(of: "AX", with: ""))"
            if !label.isEmpty { line += " \"\(label.prefix(60))\"" }
            if !value.isEmpty && value != label { line += " =\"\(value.prefix(60))\"" }
            lines.append(line)
            count += 1
        }
        for k in n.kids { walk(k, depth: depth + 1); if count >= maxNodes { return } }
    }
    if let w = window { walk(w, depth: 0) }
    // A long sidebar (Claude's list of sessions) can use up every line before the place to write is reached: the fields
    // of the window are always listed.
    if count >= maxNodes, let w = window {
        let known = Array(newRefs.values)
        var seen = 0, fields = 0
        func fieldsIn(_ el: AXUIElement, depth: Int) {
            if seen > 6000 || fields >= 10 || depth > 60 { return }
            seen += 1
            let n = m.node(el), role = n.role
            if ["AXTextArea", "AXTextField", "AXSearchField", "AXComboBox"].contains(role) {
                if known.contains(where: { CFEqual($0, el) }) { return }
                refLock.lock(); refCounter += 1; let ref = "\(prefix)\(refCounter)"; refLock.unlock()
                newRefs[ref] = el; fields += 1
                let label = [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute].compactMap { axString(el, $0) }.first { !$0.isEmpty } ?? ""
                let value = axString(el, kAXSubroleAttribute) == "AXSecureTextField" ? "" : axString(el, kAXValueAttribute) ?? ""
                lines.append("[\(ref)] \(role.dropFirst(2)) \"\(label.prefix(60))\"" + (value.isEmpty ? "" : " =\"\(value.prefix(60))\""))
                return
            }
            if role == "AXStaticText" { return }
            for k in n.kids { fieldsIn(k, depth: depth + 1) }
        }
        lines.append("… list cut here; the window's fields:")
        fieldsIn(w, depth: 0)
    }
    // Menu bar items are cheap and very useful ("File > New Window").
    if let bar = axElement(appEl, kAXMenuBarAttribute) {
        let names = m.node(bar).kids.compactMap { m.node($0).title }.filter { !$0.isEmpty }
        lines.append("menus: " + names.joined(separator: " | "))
    }
    refLock.lock(); for (k, v) in newRefs { refs[k] = v }; refLock.unlock()
    return ["app": app.label ?? "", "pid": Int(app.processIdentifier), "window": windowTitle,
            "tree": lines.joined(separator: "\n"), "nodes": count, "mapAge": max(0, Int(t0 - m.started)), "ms": Int(nowMs() - t0)]
}

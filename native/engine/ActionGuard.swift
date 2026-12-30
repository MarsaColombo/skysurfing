// What stands between a request and the Mac: approval, the target it was given for, and pressing or writing safely.
import Cocoa
import ApplicationServices

func element(_ ref: String) -> AXUIElement? { refLock.lock(); defer { refLock.unlock() }; return refs[ref] }

// No AX objects or field contents go back to the model in a confirmation.
struct ActionTarget: Equatable {
    let pid: pid_t
    let element: AXUIElement?
    let window: AXUIElement?
    let focus: AXUIElement?
    let title, label, role: String
    let operation: Int
    let draftHash: Int?
}
let approvals = ApprovalGate<ActionTarget>()
func blocked(_ reason: String) -> [String: Any] {
    ["ok": false, "safety": "blocked", "error": reason]
}

func checkAction(_ msg: [String: Any], app: NSRunningApplication, element el: AXUIElement?,
                 label known: String = "", keys: [String] = [], forced: ActionRisk? = nil,
                 multiple: Bool = false) -> [String: Any]? {
    let token = msg["approval"] as? String
    let owner = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(owner, 0.4)
    var win: AXUIElement?
    var role = "", labels: [String] = []
    if let el {
        // One cross-process read for all control metadata. Omit AXValue on editable fields.
        let attributes = [kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute,
                          kAXDescriptionAttribute, kAXPlaceholderValueAttribute, kAXWindowAttribute]
        var result: CFArray?
        AXUIElementSetMessagingTimeout(el, 0.4)
        if AXUIElementCopyMultipleAttributeValues(el, attributes as CFArray, [], &result) == .success,
           let values = result as? [AnyObject], values.count == attributes.count {
            role = values[1] as? String == "AXSearchField" ? "AXSearchField" : (values[0] as? String ?? "")
            labels = values[2...4].compactMap { $0 as? String }.filter { !$0.isEmpty }
            if CFGetTypeID(values[5]) == AXUIElementGetTypeID() { win = (values[5] as! AXUIElement) }
        }
        if role.isEmpty { return blocked("Could not verify the target control.") }
        if labels.isEmpty && ["AXButton", "AXLink", "AXMenuItem"].contains(role),
           let value = axString(el, kAXValueAttribute), !value.isEmpty { labels.append(value) }
    }
    if !known.isEmpty && !labels.contains(known) { labels.append(known) }
    let label = labels.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    if win == nil { win = axElement(owner, kAXFocusedWindowAttribute) }
    let title = win.flatMap { axString($0, kAXTitleAttribute) } ?? ""
    let name = app.label ?? "this app"
    let activatesField = msg["cmd"] as? String == "press" && ActionPolicy.isField(role)
    let risk = forced ?? ActionPolicy.classify(keys: activatesField ? ["return"] : keys, role: role,
                                              label: label, window: name + " " + title)
    if risk == .allow && token == nil { return nil }
    if case .block(let why) = risk { return blocked(why) }
    if multiple { return blocked("Risky button in a batch. Stop and review it separately.") }
    if el == nil && forced == nil { return blocked("Could not verify the focused control.") }
    var args = msg
    args.removeValue(forKey: "id")
    args.removeValue(forKey: "approval")
    args.removeValue(forKey: "_received") // a stamp, not part of the action: the approved retry carries a newer one
    guard let encoded = try? JSONSerialization.data(withJSONObject: args, options: .sortedKeys) else { return blocked("Invalid action") }
    let focus = axElement(owner, kAXFocusedUIElementAttribute)
    var draftHash: Int?
    if let focus, ActionPolicy.isField(axString(focus, kAXRoleAttribute) ?? ""),
       axString(focus, kAXSubroleAttribute) != "AXSecureTextField" {
        draftHash = axString(focus, kAXValueAttribute)?.hashValue
    }
    let target = ActionTarget(pid: app.processIdentifier, element: el, window: win, focus: focus,
                              title: title, label: label, role: role, operation: encoded.hashValue, draftHash: draftHash)
    if let token {
        guard approvals.consume(token, for: target), case .confirm = risk else { return blocked("Target changed or approval expired.") }
        return nil
    }
    guard case .confirm(let action) = risk, let code = approvals.issue(target) else { return blocked("Another confirmation is pending.") }
    return ["ok": false, "safety": "confirm", "challenge": code, "question": "\(action) in \(name)?", "error": "Confirmation required"]
}

// An app that didn't answer in time has often received the action all the same, and doing it another way would do it twice.
// Requests are handled in order: if the app answers one sent afterwards, it had received the action.
func answersNow(_ el: AXUIElement) -> Bool {
    guard let app = appOf(el) else { return false }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(root, 1.5)
    return axString(root, kAXRoleAttribute) != nil
}
// Late but received, by a control that has this action: done. Otherwise nobody knows, and .cannotComplete stays.
func perform(_ el: AXUIElement, _ action: String) -> AXError {
    AXUIElementSetMessagingTimeout(el, 0.4)
    var names: CFArray?
    let known = AXUIElementCopyActionNames(el, &names) == .success
    let r = AXUIElementPerformAction(el, action as CFString)
    guard r == .cannotComplete, known, answersNow(el) else { return r }
    return (names as? [String] ?? []).contains(action) ? .success : .actionUnsupported
}
// Late: done only if the field now holds the text. A password can't be read back.
func setText(_ el: AXUIElement, _ text: String) -> AXError {
    AXUIElementSetMessagingTimeout(el, 0.4)
    let r = AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString, text as CFString)
    guard r == .cannotComplete, answersNow(el), axString(el, kAXSubroleAttribute) != "AXSecureTextField" else { return r }
    return axString(el, kAXValueAttribute).map { squeeze($0) == squeeze(text) } == true ? .success : r
}
// The only failures that say the control was not pressed.
func notPressed(_ r: AXError) -> Bool { [.actionUnsupported, .notImplemented, .apiDisabled].contains(r) }
let maybeDone = "the app didn't confirm it: it may have happened, check the screen"

// A native document learns that its text changed when the app next handles an event; text set through Accessibility isn't
// one, and quitting then loses it. A release of the fn key, marked as SkySurfing's, is that event. Web pages don't need it.
func markEdited(_ el: AXUIElement, _ pid: pid_t) {
    guard axString(el, kAXRoleAttribute) == "AXTextArea", axAttr(el, "AXDOMIdentifier") == nil,
          let e = CGEvent(keyboardEventSource: nil, virtualKey: 63, keyDown: false) else { return }
    e.type = .flagsChanged; e.flags = []
    post(e, pid: pid)
}

func appOf(_ el: AXUIElement) -> NSRunningApplication? {
    var pid: pid_t = 0
    guard AXUIElementGetPid(el, &pid) == .success else { return nil }
    return NSRunningApplication(processIdentifier: pid)
}

func controlAt(_ point: CGPoint) -> AXUIElement? {
    var hit: AXUIElement?
    AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(point.x), Float(point.y), &hit)
    var candidate = hit
    for _ in 0..<4 {
        guard let el = candidate else { break }
        if actionableRoles.contains(axString(el, kAXRoleAttribute) ?? "") { return el }
        candidate = axElement(el, kAXParentAttribute)
    }
    return hit
}

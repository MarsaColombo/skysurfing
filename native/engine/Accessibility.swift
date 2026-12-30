// Accessibility
import Cocoa
import ApplicationServices

let refLock = NSLock()
var refs: [String: AXUIElement] = [:]
var refCounter = 0

func axAttr(_ el: AXUIElement, _ name: String) -> AnyObject? {
    var v: AnyObject?
    return AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success ? v : nil
}
func axString(_ el: AXUIElement, _ name: String) -> String? {
    guard let v = axAttr(el, name) else { return nil }
    if let s = v as? String { return s }
    if let n = v as? NSNumber { return n.stringValue }
    return nil
}
func axElement(_ el: AXUIElement, _ name: String) -> AXUIElement? {
    guard let v = axAttr(el, name), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
    return (v as! AXUIElement)
}
func axFrame(_ el: AXUIElement) -> CGRect? {
    guard let pv = axAttr(el, kAXPositionAttribute), let sv = axAttr(el, kAXSizeAttribute) else { return nil }
    var p = CGPoint.zero, s = CGSize.zero
    AXValueGetValue(pv as! AXValue, .cgPoint, &p)
    AXValueGetValue(sv as! AXValue, .cgSize, &s)
    return CGRect(origin: p, size: s)
}

// What a walk needs from a node, in one trip to the app instead of six: each trip waits for the app's main thread.
// An app that refuses the grouped read is asked one attribute at a time, as before.
struct AXNode { let role: String; let title, desc, value, help: String?; let kids: [AXUIElement] }
let nodeAttributes = [kAXRoleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXHelpAttribute, kAXChildrenAttribute]
func axNode(_ el: AXUIElement) -> AXNode {
    var out: CFArray?
    if AXUIElementCopyMultipleAttributeValues(el, nodeAttributes as CFArray, [], &out) == .success,
       let v = out as? [AnyObject], v.count == nodeAttributes.count {
        // A missing attribute comes back as an AXValue holding an error: neither a string nor a number.
        func s(_ i: Int) -> String? { (v[i] as? String) ?? (v[i] as? NSNumber)?.stringValue }
        return AXNode(role: s(0) ?? "", title: s(1), desc: s(2), value: s(3), help: s(4), kids: v[5] as? [AXUIElement] ?? [])
    }
    return AXNode(role: axString(el, kAXRoleAttribute) ?? "", title: axString(el, kAXTitleAttribute), desc: axString(el, kAXDescriptionAttribute),
                  value: axString(el, kAXValueAttribute), help: axString(el, kAXHelpAttribute), kids: axAttr(el, kAXChildrenAttribute) as? [AXUIElement] ?? [])
}

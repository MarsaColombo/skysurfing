import Foundation
import Carbon

// Classify the control at execution time. Never use a field's typed value as its label.
enum ActionRisk: Equatable {
    case allow, confirm(String), block(String)
}

struct ActionPolicy {
    static func keys(_ combo: String) -> [String] {
        combo.lowercased().split { $0 == "+" || $0 == " " }.map(String.init)
    }

    // No accessibility lookups for navigation, zoom, copy, etc.
    static func needsTarget(_ keys: [String]) -> Bool {
        if keys.contains("enter") || keys.contains("return") || keys == ["space"] { return true }
        if keys.contains("shift") && keys.contains("d") && (keys.contains("cmd") || keys.contains("command")) { return true }
        if keys.contains("delete") || keys.contains("forwarddelete") || keys.contains("backspace") { return true }
        return (keys.contains("cmd") || keys.contains("command")) && (keys.contains("q") || keys.contains("w"))
    }

    static func isField(_ role: String) -> Bool {
        ["AXTextField", "AXTextArea", "AXSearchField", "AXComboBox", "AXSecureTextField"].contains(role)
    }

    static func classify(keys: [String] = [], role: String, label: String, window: String = "") -> ActionRisk {
        func matches(_ pattern: String, _ text: String) -> Bool {
            text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
        }
        let enter = keys.contains("enter") || keys.contains("return")
        let editing = isField(role)
        if keys.contains("d") && keys.contains("shift") { return .confirm("Send mail or use shortcut") }
        if keys.contains("q") || keys.contains("w") { return .confirm(keys.contains("q") ? "Quit" : "Close tab or window") }
        if keys.contains("delete") || keys.contains("backspace") || keys.contains("forwarddelete") {
            return editing && keys.count == 1 ? .allow : .confirm("Delete")
        }
        if keys.contains("space") && (editing || keys.count > 1) { return .allow }
        let payment = #"\b(pay(?:ment|pal)?|checkout|check out|buy|purchase|place order|order now|confirm order|credit card|debit card|card number|cvv|cvc|upi|transfer funds|send money|subscribe and pay|payer|paiement|acheter|commander|passer (?:la |ma )?commande|carte (?:bancaire|de crédit)|virement|envoyer de l.argent)\b"#
        let activates = enter || !editing
        if activates && (matches(payment, label) || matches(payment, window)) {
            return .block("Payment or checkout. Complete this step yourself.")
        }
        if !activates { return .allow }
        if role == "AXButton" && label.isEmpty { return .confirm("Activate unlabeled button") }
        if matches(#"\b(delete|trash|erase|remove|discard|empty trash|move to bin|supprimer|effacer|retirer|corbeille)\b"#, label) { return .confirm("Delete or remove") }
        if matches(#"\b(send|reply|post|publish|share|tweet|message|comment|invite|envoyer|répondre|publier|partager|commenter|inviter)\b"#, label) && !(editing && matches(#"^search\b"#, label)) {
            return .confirm("Send or publish")
        }
        if matches(#"\b(submit|confirm|sign up|subscribe|apply|quit|log out|sign out|valider|confirmer|appliquer|s.inscrire|s.abonner|quitter|se déconnecter|déconnexion)\b"#, label) { return .confirm("Submit or confirm") }
        if enter {
            let search = role == "AXSearchField" || (editing && matches(#"^(search\b|find\b|recherche|address and search bar|smart search field)"#, label))
            if keys.count == 1 && search { return .allow }
            return .confirm("Press Enter (may send or submit)")
        }
        return .allow
    }
}

// A prompt is valid for just one retry, on the same target, for at most a minute.
// Simultaneous requests cannot replace the question the user is answering.
final class ApprovalGate<T: Equatable> {
    private let lock = NSLock()
    private var pending: (token: String, target: T, until: TimeInterval)?
    func issue(_ target: T, now: TimeInterval = ProcessInfo.processInfo.systemUptime) -> String? {
        lock.lock(); defer { lock.unlock() }
        if let current = pending, current.until > now { return nil }
        let token = UUID().uuidString
        pending = (token, target, now + 60)
        return token
    }
    func consume(_ token: String, for target: T?, now: TimeInterval = ProcessInfo.processInfo.systemUptime) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard let current = pending, token == current.token else { return false }
        pending = nil
        return current.until > now && current.target == target
    }
}

// Which physical key types each character on this keyboard. Key codes name positions on a US keyboard: on AZERTY the
// "w" position types "z", so cmd+w would undo and cmd+a would quit. Pass a layout ID to test one; nil is the one in use.
// Text Input Sources must be read on the main thread.
func layoutKeys(_ id: String? = nil) -> [String: CGKeyCode] {
    let source: TISInputSource?
    if let id {
        let filter = [kTISPropertyInputSourceID as String: id] as CFDictionary
        source = (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first
    } else { source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue() }
    guard let source, let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return [:] }
    let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
    var keys: [String: CGKeyCode] = [:]
    data.withUnsafeBytes { bytes in
        guard let layout = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return }
        for code in UInt16(0)..<51 where ![36, 48, 49].contains(code) {
            var dead: UInt32 = 0, length = 0
            var out = [UniChar](repeating: 0, count: 4)
            guard UCKeyTranslate(layout, code, UInt16(kUCKeyActionDown), 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask),
                                 &dead, 4, &length, &out) == noErr, length == 1 else { continue }
            let typed = String(utf16CodeUnits: out, count: 1).lowercased()
            if keys[typed] == nil { keys[typed] = code }
        }
    }
    return keys
}

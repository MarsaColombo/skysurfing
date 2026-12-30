// Keyboard
import Cocoa

let keyCodes: [String: CGKeyCode] = [
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15,
    "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
    "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "return": 36, "enter": 36, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41,
    "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "tab": 48, "space": 49, "`": 50, "delete": 51, "backspace": 51,
    "escape": 53, "esc": 53, "left": 123, "right": 124, "down": 125, "up": 126, "pageup": 116, "pagedown": 121, "home": 115, "end": 119,
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111, "forwarddelete": 117]

// Marks every event SkySurfing posts, to tell them from the user's own.
let skyMark: Int64 = 0x736B79
func post(_ e: CGEvent, pid: pid_t?) { e.setIntegerValueField(.eventSourceUserData, value: skyMark); if let pid { e.postToPid(pid) } else { e.post(tap: .cghidEventTap) } }

func pressCombo(_ combo: String, pid: pid_t?) -> String? {
    var flags: CGEventFlags = []
    var key: CGKeyCode?
    let typed = Thread.isMainThread ? layoutKeys() : DispatchQueue.main.sync { layoutKeys() }
    for raw in combo.lowercased().split(whereSeparator: { $0 == "+" || $0 == " " }) {
        let p = String(raw)
        switch p {
        case "cmd", "command": flags.insert(.maskCommand)
        case "shift": flags.insert(.maskShift)
        case "opt", "option", "alt": flags.insert(.maskAlternate)
        case "ctrl", "control": flags.insert(.maskControl)
        case "fn": flags.insert(.maskSecondaryFn)
        // Back and forward: a keyboard with no plain bracket key (AZERTY) uses cmd+arrow, which browsers take too.
        case "[" where typed["["] == nil && !typed.isEmpty: key = keyCodes["left"]
        case "]" where typed["]"] == nil && !typed.isEmpty: key = keyCodes["right"]
        default: key = typed[p] ?? keyCodes[p] // names (return, up) and AZERTY digits keep their position
        }
    }
    guard let k = key else { return "unknown key in \(combo)" }
    // A real arrow carries these two: without them macOS ignores ctrl+arrow (the desktops).
    if (123...126).contains(k) { flags.formUnion([.maskSecondaryFn, .maskNumericPad]) }
    let src = CGEventSource(stateID: .hidSystemState)
    guard let down = CGEvent(keyboardEventSource: src, virtualKey: k, keyDown: true),
          let up = CGEvent(keyboardEventSource: src, virtualKey: k, keyDown: false) else { return "event failed" }
    down.flags = flags; up.flags = flags
    post(down, pid: pid); post(up, pid: pid)
    return nil
}

func typeText(_ text: String, pid: pid_t?) {
    let src = CGEventSource(stateID: .hidSystemState)
    let units = Array(text.utf16)
    var i = 0
    while i < units.count {
        let chunk = Array(units[i..<min(i + 20, units.count)])
        if let down = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: true),
           let up = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: false) {
            down.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
            up.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
            post(down, pid: pid); post(up, pid: pid)
        }
        i += 20
    }
}

// The keys that talk to SkySurfing from any app: push-to-talk, the stop shortcut, two Escapes.
import Cocoa

// Push-to-talk key: a modifier held down (default Right Option, keycode 61). Device masks tell left and right apart.
var pttKeyCode = UInt16(ProcessInfo.processInfo.environment["SKY_PTT_KEYCODE"] ?? "61") ?? 61
let pttMasks: [UInt16: UInt] = [63: 0x800000, 61: 0x40, 58: 0x20, 54: 0x10, 55: 0x08, 62: 0x2000, 59: 0x01, 60: 0x04, 56: 0x02]
let stopKey = StopKey.parse(ProcessInfo.processInfo.environment["SKY_STOP_KEY"] ?? "ctrl+opt+escape")
let stopClock = StopClock()
let actingCommands: Set<String> = ["mouse", "type", "key", "press_text", "press", "set_value", "quit_app", "open_app", "open_url", "applescript", "tile", "show_desktop", "switch_tab", "appearance", "window", "brightness", "media_key", "bluetooth", "wallpaper", "present", "view", "switch", "control_center", "spaces", "display", "mirror", "input_source", "share", "tags", "window_frame", "text_change", "scroll"]
func stopped(_ msg: [String: Any], any: Bool = false) -> Bool {
    guard let cmd = msg["cmd"] as? String, any || actingCommands.contains(cmd), let t = msg["_received"] as? Double else { return false }
    return stopClock.stopped(since: t)
}
// Two Escapes within 400 ms also stop everything, but only while SkySurfing is at work: apps use Escape twice for themselves.
struct DoubleEscape {
    private var last = -1.0
    mutating func pressed(keyCode: UInt16, plain: Bool, at t: Double) -> Bool {
        guard keyCode == 53, plain else { last = -1; return false }
        let twice = last >= 0 && t - last <= 400
        last = twice ? -1 : t
        return twice
    }
}
var doubleEscape = DoubleEscape() // main thread
let idleCommands: Set<String> = ["frontmost", "apps", "perm", "prime", "instances", "hud", "speech_hints", "listen", "desktop_event", "halt", "cancel_approval", "screen"]
// At work: a request shown on the island and not finished, or a command in the last 15 s. Both under watchLock.
var lastWork = 0.0, busyHud = false
func handleStopKey(_ e: NSEvent) {
    let ours = e.cgEvent?.getIntegerValueField(.eventSourceUserData) == skyMark // an Escape SkySurfing itself presses
    if !ours, !e.isARepeat, stopKey != nil, doubleEscape.pressed(keyCode: e.keyCode, plain: e.modifierFlags.intersection(StopKey.relevant).isEmpty, at: nowMs()) {
        watchLock.lock(); let working = busyHud || nowMs() - lastWork < 15_000; watchLock.unlock()
        if working { stopClock.stop(at: nowMs()); emit(["event": "emergency_stop", "combo": "escape escape"]); return }
    }
    guard let k = stopKey, !e.isARepeat, k.matches(keyCode: e.keyCode, flags: e.modifierFlags) else { return }
    stopClock.stop(at: nowMs())
    emit(["event": "emergency_stop", "combo": k.combo])
}

func handleFlags(_ e: NSEvent) {
    guard e.keyCode == pttKeyCode, let l = listener, l.mode == "ptt", e.cgEvent?.getIntegerValueField(.eventSourceUserData) != skyMark else { return }
    let down: Bool
    if e.keyCode == 63 { down = e.modifierFlags.contains(.function) }
    else if let mask = pttMasks[e.keyCode] { down = (e.modifierFlags.rawValue & mask) != 0 }
    else { down = !l.pttActive }
    if down { l.pttDown() } else { l.pttUp() }
}

// One request from Node: refused, dropped, or carried out by the group it belongs to (Commands*.swift). Always one reply.
import Cocoa

struct Request {
    let msg: [String: Any]
    let id: Any, cmd: String, agent: String
    let t0 = nowMs()

    init(_ msg: [String: Any]) {
        self.msg = msg
        id = msg["id"] ?? NSNull()
        cmd = msg["cmd"] as? String ?? ""
        agent = msg["agent"] as? String ?? "skysurfing"
    }

    // Before the reply, so whoever reads next sees the result and not the map from before.
    private func done() { if actingCommands.contains(cmd) { acted() } }
    func reply(error: String, extra: [String: Any]) { var e = extra; e["error"] = error; e["ok"] = false; e["id"] = id; e["ms"] = Int(nowMs() - t0); done(); emit(e) }
    func reply(_ extra: [String: Any] = [:], error: String? = nil) {
        var r: [String: Any] = ["id": id, "ok": error == nil, "ms": Int(nowMs() - t0)]
        if let error { r["error"] = error }
        for (k, v) in extra { r[k] = v }
        done(); emit(r)
    }
    func refuse(_ error: String) { emit(["id": id, "ok": false, "safety": "blocked", "ms": 0, "error": error]) }
    func unknown() { reply(error: "unknown cmd \(cmd)") }
}

private let needsUnlocked: Set<String> = ["mouse", "type", "key", "press_text", "press", "set_value", "quit_app", "view", "control_center", "spaces", "share", "window_frame", "text_change"]

func handle(_ msg: [String: Any]) {
    let r = Request(msg)
    if needsUnlocked.contains(r.cmd) && screenLocked() { r.refuse("the screen is locked; unlock it first"); return }
    // Anything that acts and arrived before a stop is dropped, even if it was queued behind other work.
    if stopped(msg) { r.refuse("Stopped"); return }
    noteReached(msg)
    switch r.cmd {
    case "halt", "cancel_approval", "perm", "desktop_event", "hud", "ghost", "listen", "speech_hints", "quit": r.system()
    case "apps", "instances", "frontmost", "open_app", "quit_app", "open_url", "applescript", "appearance", "volume": r.apps()
    case "snapshot", "menu_item", "prime", "tabs", "switch_tab", "point", "field", "wait_for", "find_text", "canvas", "highlight", "text", "screen", "window_shot", "front_window": r.reading()
    case "press_text", "press", "set_value", "type", "key", "mouse", "draw": r.acting()
    case "show_desktop", "desktop_icons", "tile", "present": r.windows()
    case "menus", "window", "brightness", "media_key", "audio", "bluetooth", "wallpaper", "clipboard": r.mac()
    case "view", "switch", "control_center", "spaces", "display", "mirror", "input_source", "share", "tags", "windows", "window_frame", "text_around", "text_change", "numbers", "numbered", "scroll": r.macSystem()
    default: r.unknown()
    }
}

func route(_ incoming: [String: Any]) {
    var msg = incoming
    msg["_received"] = nowMs() // when it arrived: a stop drops acting commands received before it
    let cmd = msg["cmd"] as? String ?? ""
    if !idleCommands.contains(cmd) { watchLock.lock(); lastWork = nowMs(); watchLock.unlock() }
    if cmd == "hud" { watchLock.lock(); busyHud = ["command", "agent"].contains(msg["state"] as? String ?? ""); watchLock.unlock() }
    // UI and speech work on the main thread; everything else runs concurrently so agents don't queue behind each other.
    if ["hud", "ghost", "listen", "applescript", "desktop_event"].contains(cmd) { DispatchQueue.main.async { handle(msg) } }
    else { workQueue.async { handle(msg) } }
}

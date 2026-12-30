// Eyes and a real mouse (for things with no Accessibility tree: canvases, games, captchas)
import Cocoa
import ApplicationServices

// The app's frontmost normal window: CoreGraphics window number and frame in screen points (top-left origin).
func frontWindow(of app: NSRunningApplication) -> (id: Int, frame: CGRect)? {
    guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
    for w in list where (w[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && (w[kCGWindowLayer as String] as? Int) == 0 {
        guard let b = w[kCGWindowBounds as String] as? [String: Double], let n = w[kCGWindowNumber as String] as? Int else { continue }
        let f = CGRect(x: b["X"] ?? 0, y: b["Y"] ?? 0, width: b["Width"] ?? 0, height: b["Height"] ?? 0)
        if f.width > 200 && f.height > 150 { return (n, f) }
    }
    return nil
}

// The app whose window is just behind the front app's: where keys go when that front app is SkySurfing itself.
func appBehind(_ front: pid_t) -> NSRunningApplication? {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    for w in list where (w[kCGWindowLayer as String] as? Int) == 0 {
        guard let pid = w[kCGWindowOwnerPID as String] as? Int32, pid != front, let app = NSRunningApplication(processIdentifier: pid), app.activationPolicy == .regular else { continue }
        return app
    }
    return nil
}

// A JPEG of one window, scaled so 1 image pixel = 1 screen point: the caller adds the window origin to aim.
// crop: a region in window points (top-left origin) to look at closely, enlarged up to `zoom` times.
func windowShot(_ app: NSRunningApplication, maxWidth: CGFloat = 1280, crop: CGRect? = nil, zoom: CGFloat = 1) -> [String: Any]? {
    guard let w = frontWindow(of: app) else { return nil }
    let raw = NSTemporaryDirectory() + "skysurfing-shot-\(w.id).png"
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    p.arguments = ["-x", "-o", "-l\(w.id)", raw]
    try? p.run(); p.waitUntilExit()
    guard let data = try? Data(contentsOf: URL(fileURLWithPath: raw)), let full = NSBitmapImageRep(data: data)?.cgImage else { return nil }
    let px = CGFloat(full.width) / w.frame.width // pixels per point (2 on Retina)
    let region = (crop ?? CGRect(origin: .zero, size: w.frame.size)).intersection(CGRect(origin: .zero, size: w.frame.size))
    guard !region.isEmpty, let cut = full.cropping(to: CGRect(x: region.minX * px, y: region.minY * px, width: region.width * px, height: region.height * px)) else { return nil }
    let scale = crop == nil ? min(1, maxWidth / region.width) : min(zoom, maxWidth / region.width)
    let size = NSSize(width: (region.width * scale).rounded(), height: (region.height * scale).rounded())
    let out = NSImage(size: size)
    out.lockFocus()
    NSGraphicsContext.current?.imageInterpolation = .high
    NSImage(cgImage: cut, size: region.size).draw(in: NSRect(origin: .zero, size: size))
    out.unlockFocus()
    guard let tiff = out.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
          let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.72]) else { return nil }
    let path = NSTemporaryDirectory() + "skysurfing-shot-\(w.id).jpg"
    try? jpg.write(to: URL(fileURLWithPath: path))
    return ["path": path, "x": w.frame.minX + region.minX, "y": w.frame.minY + region.minY, "w": region.width, "h": region.height, "scale": scale]
}

// One real cursor, several agents: every mouse gesture runs alone, start to finish.
var hiddenForDesktop: [NSRunningApplication] = []
var minimizedForDesktop: [AXUIElement] = []
let mouseLock = NSLock()
var postMouse: (CGEvent) -> Void = { $0.post(tap: .cghidEventTap) } // the tests put their own window here
func mouseEvent(_ t: CGEventType, _ p: CGPoint, clicks: Int64 = 1, from: CGPoint? = nil) {
    guard let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: t == .rightMouseDown || t == .rightMouseUp ? .right : .left) else { return }
    e.setIntegerValueField(.mouseEventClickState, value: clicks)
    e.setIntegerValueField(.eventSourceUserData, value: skyMark)
    if let from { // some apps follow the movement, not the position
        e.setIntegerValueField(.mouseEventDeltaX, value: Int64((p.x - from.x).rounded()))
        e.setIntegerValueField(.mouseEventDeltaY, value: Int64((p.y - from.y).rounded()))
    }
    if t == .leftMouseDown { held = p } else if t == .leftMouseUp { held = nil }
    postMouse(e)
}
// SkySurfing is leaving with the button down: back to where it was pressed, and let go.
var held: CGPoint?
func letGo() { if let p = held { mouseEvent(.leftMouseDragged, p); mouseEvent(.leftMouseUp, p) } }

// Three speeds. A drag at the normal one takes 0.3 s; a click jumps to its target except at the slow one, made to be followed by eye.
enum CursorSpeed: String {
    case slow, normal, fast
    init(_ v: Any?) { self = CursorSpeed(rawValue: v as? String ?? "") ?? ["lent": .slow, "lente": .slow, "rapide": .fast][v as? String ?? ""] ?? .normal }
    var steps: Int { self == .slow ? 60 : self == .normal ? 24 : 12 }
    var pause: Double { self == .slow ? 15 : self == .normal ? 12 : 8 } // ms before each step
}
// A smooth, slightly uneven path; it ends exactly on the target.
func cursorPath(from a: CGPoint, to b: CGPoint, _ speed: CursorSpeed) -> [(CGPoint, Double)] {
    (1...speed.steps).map { i in
        let t = Double(i) / Double(speed.steps), e = t * t * (3 - 2 * t)
        return i == speed.steps ? (b, speed.pause) : (CGPoint(x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e + sin(t * .pi) * 6), speed.pause)
    }
}

// The user's own hand on the mouse, watched only while SkySurfing moves it.
final class UserHand {
    private let lock = NSLock()
    private var event = 0.0, moved = 0.0, travelled = 0.0, monitor: Any?
    // A brush of the table is not a hand: it takes 6 points of travel without a half-second gap.
    func moved(by d: Double, at t: Double) {
        lock.lock(); defer { lock.unlock() }
        if t - event > 500 { travelled = 0 }
        event = t; travelled += d
        if travelled >= 6 { moved = t }
    }
    func movedSince(_ t: Double) -> Bool { lock.lock(); defer { lock.unlock() }; return moved > t }
    // Waits until the hand has been still for 400 ms. All the pauses of a gesture share one patience, so it always ends
    // well before Node stops waiting for it.
    private var patience: Double
    func waitStill(stopped: () -> Bool) -> GestureEnd {
        let t = nowMs(); defer { patience -= nowMs() - t }
        while movedSince(nowMs() - 400) {
            if stopped() { return .stopped }
            if nowMs() - t > patience { return .userBusy }
            usleep(20_000)
        }
        return .done
    }
    init(patience: Double = 5000) { self.patience = patience }
    func start() {
        let on = { self.monitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .rightMouseDown, .scrollWheel]) { e in
            if e.cgEvent?.getIntegerValueField(.eventSourceUserData) == skyMark { return }
            self.moved(by: e.type == .mouseMoved || e.type == .leftMouseDragged ? hypot(e.deltaX, e.deltaY) : 6, at: nowMs())
        } }
        if Thread.isMainThread { on() } else { DispatchQueue.main.sync(execute: on) }
    }
    func end() { DispatchQueue.main.async { if let m = self.monitor { NSEvent.removeMonitor(m); self.monitor = nil } } }
}

enum GestureEnd: Equatable { case done, stopped, userBusy }
// Plays points one after the other with the button held (a drag, a stroke). Checked before every step: a stop ends it, and
// the user's hand on the mouse pauses it until it has been still for 400 ms (5 s at most). A drag that doesn't reach its
// end is taken back to where it began, so nothing is dropped somewhere at random.
func playDrag(_ points: [(CGPoint, Double)], takeBack: Bool, hand: UserHand, stopped: () -> Bool) -> GestureEnd {
    guard let first = points.first?.0, let last = points.last?.0 else { return .done }
    var began = nowMs(), at = first
    func ready() -> GestureEnd {
        if stopped() { return .stopped }
        guard hand.movedSince(began) else { return .done }
        let still = hand.waitStill(stopped: stopped)
        if still != .done { return still }
        began = nowMs()
        mouseEvent(.leftMouseDragged, at) // back where SkySurfing was
        return .done
    }
    if stopped() { return .stopped }
    mouseEvent(.leftMouseDown, first)
    for (p, wait) in points.dropFirst() {
        usleep(useconds_t(max(1, wait) * 1000))
        let r = ready()
        if r != .done {
            if takeBack { mouseEvent(.leftMouseDragged, first); usleep(30_000) }
            mouseEvent(.leftMouseUp, takeBack ? first : at)
            return r
        }
        mouseEvent(.leftMouseDragged, p, from: at); at = p
    }
    // Held still over the target for a moment, so what is there notices the thing before it is let go.
    if takeBack { for _ in 0..<3 { usleep(16_000); mouseEvent(.leftMouseDragged, last) } } else { usleep(30_000) }
    mouseEvent(.leftMouseUp, last)
    return .done
}

// points: screen points with the pause before each (ms). A stroke presses at the first point and lifts at the last.
func mouseGesture(_ action: String, points: [(CGPoint, Double)], typeAfter: String?, app: NSRunningApplication, msg: [String: Any]) -> [String: Any] {
    guard let first = points.first?.0 else { return blocked("Missing point") }
    // Behind another gesture for too long: Node may have given up on this one, so it must not happen later.
    let waitUntil = (msg["_received"] as? Double ?? nowMs()) + 7000
    guard mouseLock.lock(before: Date(timeIntervalSince1970: waitUntil / 1000)) else { return ["ok": false, "error": "The mouse was busy with another gesture"] }
    defer { mouseLock.unlock() }
    let speed = CursorSpeed(msg["speed"]), hand = UserHand(), pid = app.processIdentifier
    hand.start(); defer { hand.end() }
    let halt = { stopped(msg) }
    if halt() { return blocked("Stopped") }
    // Two agents share one mouse: a click on a window that isn't in front only brings it forward (and is lost),
    // and keys go to whatever is in front. So the target app comes to the front first, inside the lock.
    if NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
        bringForward(app)
        for _ in 0..<40 where NSWorkspace.shared.frontmostApplication?.processIdentifier != pid { usleep(10_000) }
        // Its window is really the one under the point, rather than a fixed pause.
        for _ in 0..<15 { usleep(10_000); if controlAt(first).flatMap({ appOf($0) })?.processIdentifier == pid { break } }
    }
    func checkPoint(_ point: CGPoint) -> [String: Any]? {
        if halt() { return blocked("Stopped") }
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { return blocked("Target app changed") }
        guard let hit = controlAt(point), let owner = appOf(hit), owner.processIdentifier == pid else {
            return blocked("Point belongs to another app")
        }
        let hint = msg["label"] as? String ?? ""
        return checkAction(msg, app: app, element: hit, label: hint, multiple: points.count > 1 || action == "double")
    }
    // The user is moving the mouse: wait for them, then aim again.
    func aim(_ p: CGPoint) -> [String: Any]? {
        for _ in 0..<12 {
            let t = nowMs()
            if speed == .slow, let from = CGEvent(source: nil)?.location {
                for (q, wait) in cursorPath(from: from, to: p, .slow) { usleep(useconds_t(wait * 1000)); if halt() { return blocked("Stopped") }; if hand.movedSince(t) { break }; mouseEvent(.mouseMoved, q) }
            } else { mouseEvent(.mouseMoved, p) }
            usleep(25_000)
            if !hand.movedSince(t) { return nil }
            let still = hand.waitStill(stopped: halt)
            if still == .stopped { return blocked("Stopped") }
            if still == .userBusy { break }
        }
        return ["ok": false, "error": "You were using the mouse, so SkySurfing left it to you"]
    }
    if let stop = aim(first) { return stop }
    switch action {
    case "move": break
    case "double":
        if let stop = checkPoint(first) { return stop }
        mouseEvent(.leftMouseDown, first); mouseEvent(.leftMouseUp, first); usleep(60_000)
        mouseEvent(.leftMouseDown, first, clicks: 2); mouseEvent(.leftMouseUp, first, clicks: 2)
    case "right":
        if let stop = checkPoint(first) { return stop }
        mouseEvent(.rightMouseDown, first); usleep(45_000); mouseEvent(.rightMouseUp, first)
    case "triple":
        if let stop = checkPoint(first) { return stop }
        for n in 1...3 { mouseEvent(.leftMouseDown, first, clicks: Int64(n)); mouseEvent(.leftMouseUp, first, clicks: Int64(n)); usleep(60_000) }
    case "hold":
        if let stop = checkPoint(first) { return stop }
        mouseEvent(.leftMouseDown, first); usleep(1_200_000); mouseEvent(.leftMouseUp, first)
    case "drag", "stroke":
        // What is picked up must belong to the app that was named (a drop may be anywhere: that is what a drag is for).
        if NSWorkspace.shared.frontmostApplication?.processIdentifier != pid { return blocked("Target app changed") }
        if let owner = controlAt(first).flatMap({ appOf($0) }), owner.processIdentifier != pid { return blocked("Point belongs to another app") }
        switch playDrag(points, takeBack: action == "drag", hand: hand, stopped: halt) {
        case .stopped: return blocked("Stopped")
        case .userBusy: return ["ok": false, "error": "You were using the mouse, so SkySurfing put things back and left it to you"]
        case .done: break
        }
    default: // click every point given, in order (a grid of squares in one go)
        for (i, (pt, _)) in points.enumerated() {
            if i > 0 { if let stop = aim(pt) { return stop }; usleep(45_000) }
            if let stop = checkPoint(pt) { return stop }
            mouseEvent(.leftMouseDown, pt); usleep(45_000); mouseEvent(.leftMouseUp, pt)
        }
    }
    if let t = typeAfter, !t.isEmpty {
        // The field clicked has the keyboard: 120 ms at most.
        for _ in 0..<12 { usleep(10_000); if let f = axElement(prepared(app), kAXFocusedUIElementAttribute), ActionPolicy.isField(axString(f, kAXRoleAttribute) ?? "") { break } }
        if halt() { return blocked("Stopped") }
        noteTyped(t, pid, before: focusedText(pid), added: true); typeText(t, pid: pid)
    }
    return ["points": points.count, "pid": Int(pid)]
}

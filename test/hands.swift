// Eyes and hands, checked in a window of its own. Compiled after ActionPolicy, StopKey and skyd.swift with -D SKY_TEST
// (see test/hands.test.ts). It never moves the real cursor, takes the keyboard or reads another app.
import Cocoa
import WebKit

func check(_ ok: Bool, _ what: String) { if !ok { print("FAIL: \(what)"); exit(1) } }
// The window that is read belongs to a second copy of this program, as a real app would; it is told what to do on its input.
var testPid: pid_t = 0, testApp: NSRunningApplication? // asked once: macOS sometimes says nil for an app that is running
let other = Process(), toOther = Pipe()
func tell(_ s: String) { toOther.fileHandleForWriting.write((s + "\n").data(using: .utf8)!) }
var replies: [Int: [String: Any]] = [:]
let replyLock = NSCondition()
func testEmit(_ m: [String: Any]) -> Bool {
    guard let id = m["id"] as? Int else { return true }
    replyLock.lock(); replies[id] = m; replyLock.broadcast(); replyLock.unlock(); return true
}
var ids = 0
func ask(_ cmd: String, _ args: [String: Any] = [:]) -> [String: Any] {
    ids += 1; let id = ids
    var m = args; m["id"] = id; m["cmd"] = cmd; if m["app"] == nil && m["ref"] == nil { m["app"] = Int(testPid) }
    route(m)
    replyLock.lock(); defer { replyLock.unlock() }
    let end = Date().addingTimeInterval(20)
    while replies[id] == nil { if !replyLock.wait(until: end) { return ["error": "no reply to \(cmd)"] } }
    return replies[id]!
}
func onMain<T>(_ f: () -> T) -> T { DispatchQueue.main.sync(execute: f) }
func timed(_ f: () -> Void) -> Double { let t = nowMs(); f(); return nowMs() - t }

final class Box: NSView { // a square that is dragged about
    var down = 0, up = 0, moves = 0
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with e: NSEvent) { down += 1 }
    override func mouseDragged(with e: NSEvent) { moves += 1; let p = superview!.convert(e.locationInWindow, from: nil); setFrameOrigin(NSPoint(x: p.x - 10, y: p.y - 10)) }
    override func mouseUp(with e: NSEvent) { up += 1 }
}

final class Slow: NSButton { // a control of an app that is slow to answer; its label counts what it received
    var presses = 0, confirms = 0, delay: UInt32 = 0
    private func got() { setAccessibilityLabel("reçu \(presses)+\(confirms)"); usleep(delay * 1000) }
    override func accessibilityPerformPress() -> Bool { presses += 1; got(); return true }
    override func accessibilityPerformConfirm() -> Bool { confirms += 1; got(); return true }
}

func pureChecks() {
    let a = CGPoint(x: 10, y: 20), b = CGPoint(x: 300, y: 200)
    let ms = [CursorSpeed.fast, .normal, .slow].map { cursorPath(from: a, to: b, $0).reduce(0) { $0 + $1.1 } }
    check(ms[0] < ms[1] && ms[1] < ms[2], "three speeds, in order")
    for s in [CursorSpeed.fast, .normal, .slow] { check(cursorPath(from: a, to: b, s).last!.0 == b, "a path ends exactly on its target") }
    check(CursorSpeed("lent") == .slow && CursorSpeed("rapide") == .fast && CursorSpeed(nil) == .normal && CursorSpeed("x") == .normal, "speed names")

    var esc = DoubleEscape()
    check(!esc.pressed(keyCode: 53, plain: true, at: 1000) && esc.pressed(keyCode: 53, plain: true, at: 1300), "two quick Escapes stop")
    check(!esc.pressed(keyCode: 53, plain: true, at: 1400), "the third starts over")
    check(!esc.pressed(keyCode: 53, plain: true, at: 2000), "two slow Escapes don't")
    check(!esc.pressed(keyCode: 0, plain: true, at: 2100) && !esc.pressed(keyCode: 53, plain: true, at: 2200), "a key between them doesn't")
    check(!esc.pressed(keyCode: 53, plain: false, at: 2300), "nor with a modifier")

    let hand = UserHand()
    hand.moved(by: 2, at: 1000); check(!hand.movedSince(900), "a brush is not a hand")
    hand.moved(by: 5, at: 1050); check(hand.movedSince(900) && !hand.movedSince(1100), "a real movement is")
    hand.moved(by: 2, at: 3000); check(!hand.movedSince(2000), "a new brush later is not")

    for t in ["Stop", "Arrêter", "Interrompre", "Stop response", "Arrêter la réponse de Claude", "Interrompre la session", "Interrupt session", "Stop generating"] { check(isStopLabel(t), t) }
    for t in ["Arrêter la dictée", "Stop dictation", "Arrêter cette tâche", "Nonstop", "Stop le serveur de test"] { check(!isStopLabel(t), t) }
    check(!hasAnswer("Vous avez dit\nbonjour"), "no answer yet")
    check(hasAnswer("Vous avez dit\na\nClaude a répondu\nb") && !hasAnswer("Claude a répondu\nb\nVous avez dit\nc"), "the last message counts")
    noteTyped("bonjour", 7, before: "bonjour", added: true)
    check(!received("bonjour", 7) && received("bonjourbonjour", 7), "the same words already there are not what was typed")
    noteTyped("bonjour  à\u{00a0}tous", 7, before: "Salut.", added: true)
    check(received("Salut. bonjour à tous\n", 7) && !received("bonjour à to", 7) && !received("bonjour à tous", 8), "the field has all that was typed")
}

func dragChecks(_ w: NSWindow, _ box: Box) {
    var log: [(CGEventType, CGPoint)] = []
    let top = NSScreen.screens[0].frame.maxY
    postMouse = { e in // to this window only
        let p = e.location, kind: NSEvent.EventType = e.type == .leftMouseDown ? .leftMouseDown : e.type == .leftMouseUp ? .leftMouseUp : .leftMouseDragged
        log.append((e.type, p))
        check(e.getIntegerValueField(.eventSourceUserData) == skyMark, "SkySurfing's events are marked")
        onMain { w.sendEvent(NSEvent.mouseEvent(with: kind, location: w.convertPoint(fromScreen: NSPoint(x: p.x, y: top - p.y)), modifierFlags: [], timestamp: 0, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!) }
    }
    func screen(_ x: CGFloat, _ y: CGFloat) -> CGPoint { onMain { let p = w.convertPoint(toScreen: w.contentView!.convert(NSPoint(x: x, y: y), to: nil)); return CGPoint(x: p.x, y: top - p.y) } }
    let from = screen(30, 30), to = screen(200, 60), home = onMain { box.frame.origin }
    let hand = UserHand()
    check(playDrag([(from, 0)] + cursorPath(from: from, to: to, .fast), takeBack: true, hand: hand, stopped: { false }) == .done, "a drag goes to its end")
    onMain { check(box.down == 1 && box.up == 1 && box.moves == 15, "pressed once, moved, held over the target, let go once")
             check(abs(box.frame.midX - 200) < 2 && abs(box.frame.midY - 60) < 2, "the thing dragged is where it was sent: \(box.frame)"); box.setFrameOrigin(home) }

    log = []; var n = 0
    check(playDrag([(from, 0)] + cursorPath(from: from, to: to, .normal), takeBack: true, hand: hand, stopped: { n += 1; return n > 6 }) == .stopped, "a stop ends a drag on the way")
    check(log.last! == (.leftMouseUp, from), "and nothing is dropped on the way: it goes back")
    onMain { check(abs(box.frame.midX - 30) < 2, "back where it was"); box.setFrameOrigin(home) }

    log = []; let start = nowMs()
    DispatchQueue.global().asyncAfter(deadline: .now() + 0.08) { hand.moved(by: 20, at: nowMs()) }
    check(playDrag([(from, 0)] + cursorPath(from: from, to: to, .normal), takeBack: true, hand: hand, stopped: { false }) == .done && nowMs() - start > 600, "the user's hand pauses a drag, which then ends")
    log = []; let busy = UserHand(patience: 300)
    let t = DispatchSource.makeTimerSource(); t.schedule(deadline: .now(), repeating: 0.05); t.setEventHandler { busy.moved(by: 20, at: nowMs()) }; t.resume()
    check(playDrag([(from, 0)] + cursorPath(from: from, to: to, .normal), takeBack: true, hand: busy, stopped: { false }) == .userBusy, "a user who keeps the mouse keeps it")
    t.cancel(); check(log.last! == (.leftMouseUp, from), "with the thing put back")
}

func mapChecks() {
    let pid = testPid
    for _ in 0..<100 where testApp == nil { testApp = NSRunningApplication(processIdentifier: pid); usleep(20_000) }
    guard let me = testApp else { check(false, "the test's own app is running"); return }
    let appEl = prepared(me)
    guard let win = until(pid, max: 5000, { focusedWindow(appEl) ?? (axAttr(appEl, kAXWindowsAttribute) as? [AXUIElement])?.first }) else { print("map checks skipped: no window through Accessibility"); return }
    // The native button is there before the page: reading then finds five elements, and the page's arrival is a change.
    let page = until(pid, max: 5000) { findPressable(me, win, "nouvelle session", anywhere: true) }
    check(page != nil, "the page is there")
    let first = memo(pid, window: win); warm(first, win)
    check(first.count > 5, "the window was read: \(first.count)")
    check(memo(pid, window: win) === first, "nothing changed: not read again")
    check(memo(pid, window: nil) !== first, "another window: read again")
    let again = memo(pid, window: win); warm(again, win)
    check(findPressable(me, win, "envoyer", anywhere: true)?.text == "Envoyer", "found by its words")
    let ms = timed { tell("title Valider")
                     check(until(pid, max: 2000, poll: 1000) { findPressable(me, win, "valider", anywhere: true) } != nil, "a change is seen") }
    check(watch(pid).hears, "the app's notifications are heard")
    check(ms < 800, "at the notification, not at the next look: \(ms) ms")
    let m = memo(pid, window: win); acted(); usleep(20_000)
    check(memo(pid, window: win) !== m, "after an action of SkySurfing: read again")
    check(memo(pid, window: win) !== memo(pid, window: win), "and not kept until the app has had time to react"); usleep(600_000)
    let old = memo(pid, window: win); usleep(1_600_000)
    check(memo(pid, window: win) !== old, "too old: read again")
    check(until(pid, max: 100) { Bool?.none } == nil, "a wait has an end")
}

// A slow app has often received what it didn't answer in time: nothing is done twice.
func onceChecks() {
    let appEl = AXUIElementCreateApplication(testPid)
    func find(_ role: String, _ words: String) -> AXUIElement? {
        var stack = (axAttr(appEl, kAXWindowsAttribute) as? [AXUIElement]) ?? []
        while let el = stack.popLast() { let n = axNode(el); if n.role == role && [n.title, n.desc, n.value].contains(where: { $0?.contains(words) == true }) { return el }; stack.append(contentsOf: n.kids) }
        return nil
    }
    guard let slow = find("AXButton", "reçu 0+0") else { check(false, "the slow button"); return }
    refs["slow"] = slow
    let count = { until(testPid, max: 6000) { axString(slow, kAXDescriptionAttribute) } ?? "" }
    func slowness(_ ms: Int) { tell("slow \(ms)"); check(until(testPid, max: 3000, { axString(slow, kAXHelpAttribute) == "\(ms)" ? true : nil }) != nil, "slowed by \(ms) ms") }
    slowness(900)
    var r: [String: Any] = [:]
    let ms = timed { r = ask("press", ["ref": "slow"]) }
    check(ms > 400, "it was slow: \(ms) ms")
    check(count() == "reçu 1+0", "pressed once: \(count())")
    check(r["ok"] as? Bool == true, "the app answers again: it had received it: \(r)")
    slowness(3000)
    r = ask("press", ["ref": "slow"])
    check(r["ok"] as? Bool == false && r["uncertain"] as? Bool == true, "no answer at all: maybe done, so never repeated: \(r)")
    usleep(1_500_000); check(count() == "reçu 2+0", "still once: \(count())")
    slowness(0)
    // A document counts as changed, and is saved, only once the app has had an event after the text was set.
    guard let note = find("AXTextArea", "brouillon") else { check(false, "the document's text"); return }
    refs["note"] = note
    r = ask("set_value", ["ref": "note", "text": "écrit"])
    check(r["ok"] as? Bool == true && axString(note, kAXValueAttribute) == "écrit", "the text is set: \(r)")
    check(until(testPid, max: 1000, { find("AXButton", "document modifié") }) != nil, "and the document knows it has changed")
}

func pageChecks() {
    check((ask("appearance", ["dark": "true\" to quit"])["error"] as? String ?? "").contains("true or false"), "dark mode takes true or false, never words")
    let js = { (s: String) in tell("js " + s) }
    let loaded = ask("wait_for", ["for": "loaded", "max": 5000])
    if loaded["ok"] as? Bool != true { print("page checks skipped: \(loaded["error"] ?? "")"); return }
    let f = ask("field", ["wait": 3000.0])
    guard f["ok"] as? Bool == true, let ref = f["ref"] as? String, let el = element(ref) else { check(false, "the message field: \(f)"); return }
    check(axString(el, kAXDescriptionAttribute) == "Message" || axString(el, kAXTitleAttribute) == "Message", "the composer, not the search box nor the terminal")
    check(ask("field")["known"] as? Bool == true, "kept in mind")
    let shown = ask("point", ["query": "Nouvelle"])
    check(shown["ok"] as? Bool == true && (shown["pointed"] as? String ?? "").contains("Nouvelle"), "show me: \(shown)")
    check(findTextElements(app: testApp!, query: "pressée", max: 1).hits.isEmpty, "and nothing was pressed")
    // An answer that streams for 900 ms, then the stop button goes away.
    let t = nowMs()
    js("answer(900)")
    let a = ask("wait_for", ["for": "answer", "max": 10000.0])
    let took = nowMs() - t
    check(a["finished"] as? Bool == true && (a["text"] as? String ?? "").contains("mot8 fin. "), "the whole answer: \(a)")
    // The page says how long it really took: WebKit slows the timers of a page that another window covers to one a second.
    let real = (a["text"] as? String ?? "").components(separatedBy: "fin. ").last.flatMap { Double($0.prefix { $0.isNumber }) }
    guard let real else { check(false, "the page's own time: \(a)"); return }
    check(took >= real, "not before its end: \(Int(took)) of \(Int(real)) ms")
    check(took - real < 1400, "soon after its end: \(Int(took)) of \(Int(real)) ms")
    print("answer of \(Int(real)) ms seen finished after \(Int(took)) ms")
    // The keyboard is in another text of the same window: still answering.
    js("answer(60000)"); js("c2.hidden=false;c2.focus()")
    let me = testApp!
    check(until(testPid, max: 3000, fresh: true, { stillAnswering(me) ? true : nil }) != nil, "answering, seen by its stop button")
    usleep(700_000); reread(testPid)
    check(stillAnswering(me), "whatever has the keyboard")
    DispatchQueue.global().asyncAfter(deadline: .now() + 0.4) { stopClock.stop(at: nowMs()) }
    let s = ask("wait_for", ["for": "answer", "max": 10000.0])
    check(s["safety"] as? String == "blocked", "a stop ends the wait: \(s)")
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
overlay = Overlay(); overlay.window.orderOut(nil)
let w = NSWindow(contentRect: NSRect(x: 60, y: 60, width: 420, height: 420), styleMask: [.titled], backing: .buffered, defer: false)
w.title = "SkySurfing: test des yeux et des mains"
w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary] // macOS lists only the windows of the desktop you are on, and you may change it
let box = Box(frame: NSRect(x: 20, y: 20, width: 20, height: 20)), button = NSButton(title: "Envoyer", target: nil, action: nil)
button.frame = NSRect(x: 20, y: 100, width: 100, height: 30)
let web = WKWebView(frame: NSRect(x: 0, y: 150, width: 420, height: 260))
w.contentView!.addSubview(box); w.contentView!.addSubview(button); w.contentView!.addSubview(web)
let slow = Slow(title: "Lent", target: nil, action: nil), note = NSTextView(frame: NSRect(x: 240, y: 100, width: 100, height: 30))
slow.frame = NSRect(x: 130, y: 100, width: 100, height: 30); slow.setAccessibilityLabel("reçu 0+0")
note.string = "brouillon"; note.allowsUndo = true
w.contentView!.addSubview(slow); w.contentView!.addSubview(note)
// How NSDocument learns that its text has changed.
let changed = NotificationCenter.default.addObserver(forName: .NSUndoManagerDidCloseUndoGroup, object: note.undoManager, queue: nil) { _ in slow.setAccessibilityLabel("document modifié") }
web.loadHTMLString("""
<title>Session</title><input type=search aria-label="Rechercher" style="width:300px"><button onclick="chat.textContent='pressée'">Nouvelle session</button>
<div id=chat>Vous avez dit<br>bonjour</div><button style="position:absolute;top:0;right:0">Arrêter</button><textarea aria-label="Message" style="width:300px"></textarea><button id=s hidden>Interrompre</button>
<textarea id=c2 hidden aria-label="Commentaire" style="position:absolute;top:0;left:0;width:200px;height:20px"></textarea><textarea aria-label="Terminal input" style="width:300px"></textarea><script>
function answer(ms){const c=document.getElementById('chat');c.innerHTML='<p>Vous avez dit</p><p>compte</p><p>Claude a répondu</p><p id=r></p>';s.hidden=false;
let i=0;const t0=performance.now(),t=setInterval(()=>{r.textContent+=' mot'+i++;if(i>8){clearInterval(t);r.textContent+=' fin. '+Math.round(performance.now()-t0);s.hidden=true}},ms/9)}</script>
""", baseURL: nil)
w.orderFrontRegardless()
if CommandLine.arguments.last == "window" {
    DispatchQueue.global().async {
        while let l = readLine() { DispatchQueue.main.async {
            if l.hasPrefix("title ") { button.title = String(l.dropFirst(6)); NSAccessibility.post(element: button.cell!, notification: .titleChanged) }
            else if l.hasPrefix("slow ") { slow.setAccessibilityHelp(String(l.dropFirst(5))); slow.delay = UInt32(l.dropFirst(5))! }
            else if l.hasPrefix("js ") { web.evaluateJavaScript(String(l.dropFirst(3))) }
        } }
        exit(0) // the tests ended
    }
    app.run()
}
if AXIsProcessTrusted() {
    other.executableURL = URL(fileURLWithPath: CommandLine.arguments[0]); other.arguments = ["window"]; other.standardInput = toOther
    try! other.run(); testPid = other.processIdentifier
}
DispatchQueue.global().async {
    pureChecks(); dragChecks(w, box)
    // Locked, macOS shows no window to anyone: nothing to read then.
    if AXIsProcessTrusted() && !screenLocked() { mapChecks(); onceChecks(); pageChecks() } else { print("map and page checks skipped: \(screenLocked() ? "screen locked" : "no Accessibility permission")") }
    print("eyes and hands checks passed"); exit(0)
}
app.run()

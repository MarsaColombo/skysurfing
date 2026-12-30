// The map of the screen
// What an app's window holds, kept while you talk so it is already read when the sentence ends. Nothing is read at rest:
// a snapshot (Node asks for one as you start speaking, and never for a private app) turns attention on for a few seconds,
// and turning to another app or falling silent turns it off. In memory only.
//
// Fresh means: read after the app's last change notification, at most `maxAge` ago, in the window that has the focus now,
// and before anything SkySurfing itself did there. Any doubt, and the window is read again. The age limit is there because web
// pages do not announce every change.
import Cocoa
import ApplicationServices

final class Memo {
    let started = nowMs(), gen: Int, window: AXUIElement?
    private var nodes: [AXUIElement: AXNode] = [:]
    private let lock = NSLock()
    init(gen: Int, window: AXUIElement?) { self.gen = gen; self.window = window }
    func node(_ el: AXUIElement) -> AXNode {
        lock.lock(); let known = nodes[el]; lock.unlock()
        if let known { return known }
        let n = axNode(el)
        lock.lock(); nodes[el] = n; lock.unlock()
        return n
    }
    var count: Int { lock.lock(); defer { lock.unlock() }; return nodes.count }
}

// The change notifications of one app, as a counter that can be waited on.
final class Watch {
    static let names = [kAXFocusedWindowChangedNotification, kAXMainWindowChangedNotification, kAXFocusedUIElementChangedNotification,
        kAXWindowCreatedNotification, kAXUIElementDestroyedNotification, kAXValueChangedNotification, kAXTitleChangedNotification,
        kAXLayoutChangedNotification, kAXSelectedChildrenChangedNotification, kAXSelectedRowsChangedNotification, kAXRowCountChangedNotification,
        kAXCreatedNotification, kAXMenuOpenedNotification, kAXMenuClosedNotification, kAXWindowMovedNotification, kAXWindowResizedNotification,
        "AXLayoutComplete", "AXLoadComplete", "AXLiveRegionChanged", "AXLiveRegionCreated", "AXExpandedChanged", "AXElementBusyChanged", "AXChildrenChanged", "AXMoved", "AXResized", "AXSheetCreated"]
    let pid: pid_t
    private let cond = NSCondition()
    private var gen_ = 0, changed_ = nowMs()
    private var observer: AXObserver?
    private(set) var hears = false // false: the app didn't answer or announces nothing, so nothing read there is kept
    var lastUsed = nowMs(), attentionUntil = 0.0, warming = false // under watchLock
    var memo: Memo?                                              // under watchLock
    init(pid: pid_t) {
        self.pid = pid
        var o: AXObserver?
        // The pid, not a pointer: a notification already on its way when the watch ends then finds nothing.
        guard AXObserverCreate(pid, { _, _, _, ctx in watching(pid_t(Int(bitPattern: ctx)))?.changed() }, &o) == .success, let o else { return }
        let root = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(root, 0.4)
        for n in Watch.names {
            let e = AXObserverAddNotification(o, root, n as CFString, UnsafeMutableRawPointer(bitPattern: Int(pid)))
            if e == .cannotComplete { hears = false; break } // hung or still launching: don't wait for every one of them
            if e == .success { hears = true }
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .commonModes)
        observer = o
    }
    // On the main thread, where its messages arrive: let go of anywhere else, one being delivered found it gone and the whole
    // app crashed.
    deinit {
        guard let observer else { return }
        DispatchQueue.main.async { CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .commonModes) }
    }
    func changed() { cond.lock(); gen_ += 1; changed_ = nowMs(); cond.broadcast(); cond.unlock() }
    var gen: Int { cond.lock(); defer { cond.unlock() }; return gen_ }
    var quietFor: Double { cond.lock(); defer { cond.unlock() }; return nowMs() - changed_ }
    // Returns at the next change after `g`, or after `ms`.
    func wait(since g: Int, ms: Double) {
        let end = Date().addingTimeInterval(ms / 1000)
        cond.lock(); while gen_ == g && cond.wait(until: end) {}; cond.unlock()
    }
}
let watchLock = NSLock()
var watches: [pid_t: Watch] = [:]
let maxAge = 1500.0, attentionMs = 8000.0
func watching(_ pid: pid_t) -> Watch? { watchLock.lock(); defer { watchLock.unlock() }; return watches[pid] }
func watch(_ pid: pid_t) -> Watch {
    if let w = watching(pid) { watchLock.lock(); w.lastUsed = nowMs(); watchLock.unlock(); return w }
    let new = Watch(pid: pid)
    if !new.hears { return new } // not kept: tried again next time
    watchLock.lock(); defer { watchLock.unlock() }
    if let w = watches[pid] { return w }
    watches[pid] = new
    if watches.count == 1 { DispatchQueue.global().asyncAfter(deadline: .now() + 10, execute: sweepWatches) }
    return new
}
// Watches nobody used for 20 s end, and what they had read goes with them: at rest nothing is observed.
func sweepWatches() {
    watchLock.lock()
    let old = watches.filter { nowMs() - $0.value.lastUsed > 20_000 }
    for pid in old.keys { watches[pid] = nil }
    let left = !watches.isEmpty
    watchLock.unlock()
    if left { DispatchQueue.global().asyncAfter(deadline: .now() + 10, execute: sweepWatches) }
}
// SkySurfing just did something: what was read before no longer counts, nor what is read in the next half second, before the
// app has reacted.
var actedAt = 0.0 // under watchLock
func acted() {
    watchLock.lock(); actedAt = nowMs(); let all = Array(watches.values); watchLock.unlock()
    all.forEach { $0.changed() }
}
func reread(_ pid: pid_t) { watching(pid)?.changed() } // look for real next time
func focusedWindow(_ appEl: AXUIElement) -> AXUIElement? { axElement(appEl, kAXFocusedWindowAttribute) ?? axElement(appEl, kAXMainWindowAttribute) }
// What is known of the app's window if it is still fresh, else an empty memo to fill.
func memo(_ pid: pid_t, window: AXUIElement?) -> Memo {
    let w = watch(pid), gen = w.gen
    watchLock.lock(); defer { watchLock.unlock() }
    if let m = w.memo, m.gen == gen, nowMs() - m.started < maxAge, m.started - actedAt > 500, m.window == window { return m }
    let m = Memo(gen: gen, window: window)
    if w.hears { w.memo = m }
    return m
}
// Attention: for a few seconds the window is read again whenever it changes, or as its reading gets old. Reading takes at
// most a quarter of the time, however busy the page is.
func attend(_ app: NSRunningApplication) {
    let w = watch(app.processIdentifier)
    watchLock.lock()
    w.attentionUntil = nowMs() + attentionMs
    let started = w.warming
    w.warming = true
    watchLock.unlock()
    if started { return }
    DispatchQueue.global(qos: .utility).async {
        while true {
            let g = w.gen
            watchLock.lock()
            let over = nowMs() > w.attentionUntil || app.isTerminated || watches[w.pid] !== w
            if over { w.warming = false }
            let current = w.memo.flatMap { $0.started - actedAt > 500 ? $0 : nil }
            watchLock.unlock()
            if over || screenLocked() || NSWorkspace.shared.frontmostApplication?.processIdentifier != w.pid {
                watchLock.lock(); w.warming = false; watchLock.unlock()
                return
            }
            if let current, current.gen == g, nowMs() - current.started < maxAge * 0.6 { w.wait(since: g, ms: 200); continue }
            if w.quietFor < 40, let current, nowMs() - current.started < 400 { usleep(20_000); continue } // still moving
            let t = nowMs()
            let appEl = prepared(app)
            if let win = focusedWindow(appEl) {
                let m = memo(w.pid, window: win)
                warm(m, win)
                if let bar = axElement(appEl, kAXMenuBarAttribute) { m.node(bar).kids.forEach { _ = m.node($0) } } // the titles only
            }
            usleep(useconds_t(min(1000, max(30, (nowMs() - t) * 3)) * 1000))
        }
    }
}
func warm(_ m: Memo, _ root: AXUIElement) {
    var stack = [root], seen = 0
    while let el = stack.popLast(), seen < 4000 { seen += 1; stack.append(contentsOf: m.node(el).kids.reversed()) }
}
// Waits for something real instead of a fixed time: looks at once, then at each change of the app (and every `poll` ms for
// what it doesn't announce), until it is there, `max` ms are gone or `stop` says so.
func until<T>(_ pid: pid_t, max: Double, poll: Double = 50, gap: Double = 8, fresh: Bool = false, stop: () -> Bool = { false }, _ look: () -> T?) -> T? {
    let w = watch(pid), end = nowMs() + max
    while true {
        if fresh { reread(pid) } // before the count is taken, or this would wake the wait below
        let g = w.gen
        if let v = look() { return v }
        let left = end - nowMs()
        if left <= 0 || stop() { return nil }
        usleep(useconds_t(min(gap, left) * 1000)) // a page that never stops changing must not take a whole core
        w.wait(since: g, ms: min(poll, Swift.max(0, end - nowMs())))
    }
}

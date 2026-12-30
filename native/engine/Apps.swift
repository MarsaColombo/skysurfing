// Finding apps by the name people say, and telling two copies of one app apart.
import Cocoa
import ApplicationServices

let appAliases: [String: String] = ["chrome": "google chrome", "vs code": "visual studio code", "vscode": "visual studio code",
    "settings": "system settings", "teams": "microsoft teams", "word": "microsoft word", "excel": "microsoft excel",
    "powerpoint": "microsoft powerpoint", "outlook": "microsoft outlook", "opera": "opera gx", "whatsapp": "whatsapp"]
func canonical(_ name: String) -> String { let n = name.lowercased().trimmingCharacters(in: .whitespaces); return appAliases[n] ?? n }

// Finds an installed app by name: exact, then prefix, then contains; shortest name wins ties.
func findAppURL(_ query: String) -> URL? {
    let q = canonical(query).replacingOccurrences(of: ".app", with: "")
    let dirs = ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", NSHomeDirectory() + "/Applications"]
    var best: (url: URL, score: Int, len: Int)?
    for d in dirs {
        guard let items = try? FileManager.default.contentsOfDirectory(atPath: d) else { continue }
        for item in items where item.hasSuffix(".app") {
            let name = String(item.dropLast(4)).lowercased().replacingOccurrences(of: "\u{200e}", with: "")
            let score: Int? = name == q ? 0 : name.hasPrefix(q) ? 1 : name.contains(q) ? 2 : nil
            guard let sc = score else { continue }
            if best == nil || sc < best!.score || (sc == best!.score && name.count < best!.len) {
                best = (URL(fileURLWithPath: d).appendingPathComponent(item), sc, name.count)
            }
        }
    }
    return best?.url
}

// One app can run several times, each with its own data folder (one Claude per account, opened by small launcher apps).
// macOS calls them all "Claude". Node sends which folder belongs to which launcher (the "instances" command), and every
// copy then goes by its launcher's name: "Claude Privé". A copy with no launcher keeps the app's name.
var instanceNames: [String: String] = [:] // data folder -> name; main queue sets it once at the start
var dataDirs: [pid_t: String] = [:], lastInFront: [String: pid_t] = [:]
let instanceLock = NSLock()
func dataDir(_ pid: pid_t) -> String {
    var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid], size = 0
    guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > 4 else { return "" }
    var buf = [UInt8](repeating: 0, count: size)
    guard sysctl(&mib, 3, &buf, &size, nil, 0) == 0 else { return "" }
    let flag = "--user-data-dir="
    return buf[4..<size].split(separator: 0).lazy.map { String(decoding: $0, as: UTF8.self) }.first { $0.hasPrefix(flag) }.map { String($0.dropFirst(flag.count)) } ?? ""
}
extension NSRunningApplication {
    var label: String? {
        instanceLock.lock(); defer { instanceLock.unlock() }
        guard !instanceNames.isEmpty else { return localizedName }
        if dataDirs[processIdentifier] == nil { dataDirs[processIdentifier] = dataDir(processIdentifier) }
        return instanceNames[dataDirs[processIdentifier]!] ?? localizedName
    }
}

func runningApp(_ query: Any?) -> NSRunningApplication? {
    #if SKY_TEST
    if let pid = query as? Int, pid == Int(testPid) { return testApp }
    #endif
    let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
    if let pid = query as? Int { return apps.first { Int($0.processIdentifier) == pid } }
    guard let raw = query as? String, !raw.isEmpty else { return NSWorkspace.shared.frontmostApplication }
    let q = canonical(raw)
    if let exact = apps.first(where: { ($0.label ?? "").lowercased() == q }) { return exact }
    // "Claude" with three of them running: the one in front, else the one last in front.
    let copies = apps.filter { ($0.localizedName ?? "").lowercased() == q }
    if copies.count > 1 {
        instanceLock.lock(); let last = lastInFront[q]; instanceLock.unlock()
        return copies.first { $0.isActive } ?? copies.first { $0.processIdentifier == last } ?? copies[0]
    }
    return apps.first { ($0.label ?? "").lowercased().hasPrefix(q) }
        ?? apps.first { ($0.label ?? "").lowercased().contains(q) }
        ?? apps.first { ($0.bundleIdentifier ?? "").lowercased().contains(q) }
}

let actionableRoles: Set<String> = ["AXButton", "AXTextField", "AXTextArea", "AXSearchField", "AXCheckBox", "AXRadioButton",
    "AXPopUpButton", "AXMenuButton", "AXLink", "AXTab", "AXComboBox", "AXMenuItem", "AXSlider", "AXCell", "AXRow", "AXDisclosureTriangle",
    "AXSecureTextField", "AXIncrementor", "AXSegmentedControl", "AXTabGroup"]

// macOS may ignore activate() when it comes from an app in the background, which SkySurfing is most of the time.
// Accessibility's own "frontmost" isn't refused.
func bringForward(_ app: NSRunningApplication, allWindows: Bool = false) {
    app.unhide()
    app.activate(options: allWindows ? [.activateAllWindows] : [])
    AXUIElementSetAttributeValue(AXUIElementCreateApplication(app.processIdentifier), kAXFrontmostAttribute as CFString, kCFBooleanTrue)
}
// Puts an app in front of the user and says whether it got there: out of the Dock, unhidden, its window on top. A launch
// that is still going on is waited for; an app that stays behind is opened again, like a click in the Dock.
func showApp(_ app: NSRunningApplication, launched: Bool = false, _ done: @escaping (Bool) -> Void) {
    let inFront = { NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier }
    func windows() -> [AXUIElement] { (axAttr(prepared(app), kAXWindowsAttribute) as? [AXUIElement]) ?? [] }
    func reopen() { if let url = app.bundleURL { NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) } }
    let all = windows()
    // All its windows are in the Dock: one comes back, or the app would be in front with nothing to see.
    if let first = all.first, all.allSatisfy({ (axAttr($0, kAXMinimizedAttribute) as? Bool) == true }) {
        AXUIElementSetAttributeValue(first, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
    }
    bringForward(app, allWindows: true)
    if all.isEmpty && !launched { reopen() }
    func wait(_ tries: Int) {
        if inFront() { done(true); return }
        if tries == 0 || app.isTerminated { done(false); return }
        if tries == 100 { reopen() } else if tries % 25 == 0 { bringForward(app, allWindows: true) }
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.01) { wait(tries - 1) }
    }
    wait(launched ? 400 : 150)
}

// The app the last actions worked in, often without it being in front: "present" shows it once they are done.
private let reachedLock = NSLock()
private var reached: NSRunningApplication?
func noteReached(_ msg: [String: Any]) {
    let cmd = msg["cmd"] as? String ?? ""
    var app: NSRunningApplication?
    switch cmd {
    case "press", "set_value": app = (msg["ref"] as? String).flatMap(element).flatMap(appOf)
    case "type", "key", "press_text", "find_text", "highlight", "switch_tab", "window": if msg["app"] != nil { app = runningApp(msg["app"]) }
    case "applescript": // one that only plays, pauses or reads has nothing to show
        let src = msg["source"] as? String ?? "", ns = src as NSString
        guard src.range(of: "\\b(?:make new|open|show|reveal|activate|set URL)\\b", options: [.regularExpression, .caseInsensitive]) != nil,
              let m = try? NSRegularExpression(pattern: "application \"([^\"]+)\"").firstMatch(in: src, range: NSRange(location: 0, length: ns.length)) else { return }
        app = runningApp(ns.substring(with: m.range(at: 1)))
    case "open_app", "open_url", "tile", "show_desktop", "quit_app": reachedLock.lock(); reached = nil; reachedLock.unlock(); return // they show the result themselves
    default: return
    }
    guard let app, app.activationPolicy == .regular else { return }
    reachedLock.lock(); reached = app; reachedLock.unlock()
}
func takeReached() -> NSRunningApplication? { reachedLock.lock(); defer { reached = nil; reachedLock.unlock() }; return reached }

var treeAsked: [pid_t: Double] = [:] // under watchLock
func prepared(_ app: NSRunningApplication) -> AXUIElement {
    let appEl = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(appEl, 0.4)
    // Chromium and Electron only build their tree when asked. Chrome does so 2 s after the last request: asked again at every
    // look, it never did. Once every 5 s at most, then.
    let pid = app.processIdentifier
    watchLock.lock()
    let due = nowMs() - (treeAsked[pid] ?? 0) > 5000
    if due { treeAsked[pid] = nowMs() }
    watchLock.unlock()
    guard due else { return appEl }
    var r = AXUIElementSetAttributeValue(appEl, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    if isChromium(app) { r = AXUIElementSetAttributeValue(appEl, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue) }
    if r == .cannotComplete { watchLock.lock(); treeAsked[pid] = nil; watchLock.unlock() } // still launching: it heard nothing
    return appEl
}
func isChromium(_ app: NSRunningApplication) -> Bool {
    let b = (app.bundleIdentifier ?? "").lowercased()
    return ["chrome", "chromium", "opera", "brave", "edgemac", "vivaldi", "thebrowser", "comet"].contains { b.contains($0) }
}

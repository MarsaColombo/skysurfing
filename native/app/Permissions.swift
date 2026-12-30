import AppKit
import CoreBluetooth
import Security

// The questions macOS would otherwise ask in the middle of an order, asked together while the user is setting SkySurfing up:
// one per app it drives, one per personal folder, one for Bluetooth. An order waiting behind one of them looks like a refusal.
final class EarlyPermissions {
    private static let core = ["com.apple.finder", "com.apple.systemevents", "com.apple.Notes", "com.apple.reminders", "com.apple.iCal", "com.apple.AddressBook", "com.apple.Music"]
    private static let players = ["com.google.Chrome", "com.apple.Safari", "company.thebrowser.Browser", "company.thebrowser.dia", "com.brave.Browser", "com.microsoft.edgemac", "com.operasoftware.Opera", "com.spotify.client"]
    private static let folders: [FileManager.SearchPathDirectory] = [.desktopDirectory, .documentDirectory, .downloadsDirectory]
    private let queue = DispatchQueue(label: "skysurfing.permissions")
    private let known = UserDefaults.standard // an app that is closed can't be asked where it stands: its last answer is kept
    private var bluetooth: CBCentralManager?
    private var asking = false

    // After an update signed without a certificate, macOS has forgotten every answer: those kept here would be wrong.
    init() {
        var me: SecCode?, still: SecStaticCode?, rule: SecRequirement?, text: CFString?
        guard SecCodeCopySelf([], &me) == errSecSuccess, let me, SecCodeCopyStaticCode(me, [], &still) == errSecSuccess, let still,
              SecCodeCopyDesignatedRequirement(still, [], &rule) == errSecSuccess, let rule, SecRequirementCopyString(rule, [], &text) == errSecSuccess, let now = text as String? else { return }
        guard known.string(forKey: "signature") != now else { return }
        for key in known.dictionaryRepresentation().keys where ["asked.", "automation.", "folder."].contains(where: key.hasPrefix) { known.removeObject(forKey: key) }
        known.set(now, forKey: "signature")
    }

    private func installed(_ id: String) -> URL? { NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) }
    private var defaultBrowser: String? {
        URL(string: "https://example.com").flatMap { NSWorkspace.shared.urlForApplication(toOpen: $0) }.flatMap { Bundle(url: $0)?.bundleIdentifier }
    }
    // What the window waits for: these and the usual browser. The other browsers and players are asked about too, without insisting.
    private var everything: [String] { Array(Set(Self.core + Self.players + [defaultBrowser].compactMap { $0 })).filter { installed($0) != nil }.sorted() }
    // Once, at launch: whatever macOS was never asked about, all in a row, so that no order meets a question later. An app
    // installed since gets its turn at the next launch; what was refused is never asked again.
    func askWhatIsLeft(_ why: @escaping () -> Void) {
        looking.async {
            let apps = self.everything.filter { !self.known.bool(forKey: "asked.\($0)") && self.automation($0, ask: false) == "unasked" }
            let folders = Self.folders.contains { self.known.string(forKey: "folder.\($0.rawValue)") == nil }
            guard !apps.isEmpty || folders else { return }
            DispatchQueue.main.async {
                why()
                self.ask("files") { _ in if !apps.isEmpty { self.ask("apps") { _ in } } }
            }
        }
    }
    private var wanted: [String] { (Self.core + [defaultBrowser].compactMap { $0 }).filter { installed($0) != nil } }
    private func name(_ id: String) -> String { installed(id).map { FileManager.default.displayName(atPath: $0.path).replacingOccurrences(of: ".app", with: "") } ?? id }
    private func running(_ id: String) -> Bool { !NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty }

    // Blocks while macOS's dialog is up when ask is true: never on the main thread.
    private func automation(_ id: String, ask: Bool) -> String {
        let target = NSAppleEventDescriptor(bundleIdentifier: id)
        let code = AEDeterminePermissionToAutomateTarget(target.aeDesc, typeWildCard, typeWildCard, ask)
        let state = code == noErr ? "granted" : code == OSStatus(errAEEventNotPermitted) ? "denied" : code == -1744 ? "unasked" : nil
        if let state { known.set(state, forKey: "automation.\(id)"); return state }
        return known.string(forKey: "automation.\(id)") ?? "unasked"
    }
    private func overall(_ states: [String]) -> String { states.contains("unasked") ? "unasked" : states.contains("denied") ? "denied" : "granted" }

    // What was last seen, at once; macOS is asked again beside it, never while a window waits.
    private let looking = DispatchQueue(label: "skysurfing.permissions.look")
    private var last: [String: String] = [:], at = Date.distantPast
    func states() -> [String: String] {
        if -at.timeIntervalSinceNow > 2 { at = Date(); looking.async { let now = self.look(); DispatchQueue.main.async { self.last = now } } }
        return last
    }
    private func look() -> [String: String] {
        // Switched on in System Settings since: reading a folder that was refused asks nothing.
        for f in Self.folders where known.string(forKey: "folder.\(f.rawValue)") == "denied" { if canRead(f) { known.set("granted", forKey: "folder.\(f.rawValue)") } }
        let apps = wanted.map { ($0, automation($0, ask: false)) }
        let bt: String
        switch CBManager.authorization { case .allowedAlways: bt = "granted"; case .notDetermined: bt = "unasked"; default: bt = "denied" }
        return ["apps": overall(apps.map { $0.1 }), "appsLeft": apps.filter { $0.1 != "granted" }.map { name($0.0) }.joined(separator: ", "),
                "files": overall(Self.folders.map { known.string(forKey: "folder.\($0.rawValue)") ?? "unasked" }), "bluetooth": bt]
    }

    // done(true) once everything asked for was allowed.
    func ask(_ kind: String, done: @escaping (Bool) -> Void) {
        if kind == "bluetooth" {
            guard CBManager.authorization == .notDetermined else { done(CBManager.authorization == .allowedAlways); return }
            bluetooth = CBCentralManager(delegate: nil, queue: nil, options: [CBCentralManagerOptionShowPowerAlertKey: false]) // asks by itself; the window polls the answer
            done(true); return
        }
        guard !asking else { return }
        asking = true
        queue.async {
            var ok = true
            if kind == "apps" {
                for id in self.everything where self.automation(id, ask: false) != "granted" {
                    let opened = !self.running(id) && self.open(id) // it has to be running to be asked about
                    if self.automation(id, ask: true) != "granted" { ok = false }
                    self.known.set(true, forKey: "asked.\(id)")
                    if opened { NSRunningApplication.runningApplications(withBundleIdentifier: id).forEach { $0.terminate() } }
                }
            } else {
                for folder in Self.folders {
                    let can = self.canRead(folder) // looking inside is what makes macOS ask
                    self.known.set(can ? "granted" : "denied", forKey: "folder.\(folder.rawValue)")
                    if !can { ok = false }
                }
            }
            let now = self.look()
            DispatchQueue.main.async { self.asking = false; self.last = now; done(ok) }
        }
    }
    private func canRead(_ folder: FileManager.SearchPathDirectory) -> Bool {
        guard let url = FileManager.default.urls(for: folder, in: .userDomainMask).first else { return true }
        return (try? FileManager.default.contentsOfDirectory(atPath: url.path)) != nil
    }
    // In the background, without a window in the way.
    private func open(_ id: String) -> Bool {
        guard let url = installed(id) else { return false }
        let how = NSWorkspace.OpenConfiguration(); how.activates = false; how.hides = true; how.addsToRecentItems = false
        let ready = DispatchSemaphore(value: 0)
        NSWorkspace.shared.openApplication(at: url, configuration: how) { _, _ in ready.signal() }
        return ready.wait(timeout: .now() + 15) == .success
    }
}

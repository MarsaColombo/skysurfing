#if APP_SHELL
import Cocoa
import Darwin
import AVFoundation
import Speech

// All bundle and per-user paths live here so development and packaged lookup cannot drift apart.
enum AppPaths {
    static var isPackaged: Bool {
        if ProcessInfo.processInfo.environment["SKY_APP"] == "1" { return true }
        // Finder does not inherit our child-process environment. Detect the staged bundle directly.
        guard let root = Bundle.main.resourceURL else { return false }
        return FileManager.default.fileExists(atPath: root.appendingPathComponent("orchestrator/src/main.ts").path)
    }

    static var resources: URL? {
        if let root = ProcessInfo.processInfo.environment["SKY_RESOURCES"], !root.isEmpty {
            return URL(fileURLWithPath: root, isDirectory: true)
        }
        return Bundle.main.resourceURL
    }

    static var support: URL {
        URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
            .appendingPathComponent("Library/Application Support/SkySurfing", isDirectory: true)
    }

    static var logs: URL {
        URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
            .appendingPathComponent("Library/Logs/SkySurfing", isDirectory: true)
    }

    static func developmentAsset(_ name: String) -> URL {
        let executable = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
        return executable.deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("native/\(name)")
    }

    static func overlay() -> URL? {
        isPackaged ? resources?.appendingPathComponent("assets/overlay.html") : developmentAsset("overlay.html")
    }

    static func menuIcon(_ name: String) -> URL? {
        isPackaged ? resources?.appendingPathComponent("assets/\(name).svg") : developmentAsset("brand/\(name).svg")
    }

    static func desktop() -> URL? {
        isPackaged ? resources?.appendingPathComponent("assets/desktop.html") : developmentAsset("desktop.html")
    }
}

// Node output is useful for diagnostics, but a secret must never survive even if a dependency prints its environment.
private final class RedactingLog {
    private let lock = NSLock()
    private let handle: FileHandle
    private let secret: Data
    private var pending = Data()

    init?(url: URL, secret: String?) {
        let manager = FileManager.default
        try? manager.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !manager.fileExists(atPath: url.path) { manager.createFile(atPath: url.path, contents: nil) }
        guard let handle = try? FileHandle(forWritingTo: url) else { return nil }
        self.handle = handle
        self.secret = secret.flatMap { $0.isEmpty ? nil : $0.data(using: .utf8) } ?? Data()
        try? handle.seekToEnd()
        try? manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }

    func append(_ data: Data) {
        lock.lock(); defer { lock.unlock() }
        pending.append(data)
        redact()
        writeReady(flushing: false)
    }

    func finish() {
        lock.lock(); defer { lock.unlock() }
        redact()
        writeReady(flushing: true)
        try? handle.synchronize()
    }

    private func redact() {
        guard !secret.isEmpty else { return }
        let replacement = Data("[redacted]".utf8)
        while let range = pending.range(of: secret) { pending.replaceSubrange(range, with: replacement) }
    }

    private func writeReady(flushing: Bool) {
        // Keep enough trailing bytes to recognize a secret split across two pipe reads.
        let held = flushing ? 0 : max(0, secret.count - 1)
        let count = max(0, pending.count - held)
        guard count > 0 else { return }
        handle.write(pending.prefix(count))
        pending.removeFirst(count)
    }
}

final class AppShell: NSObject, NSApplicationDelegate {
    let application: NSApplication
    let socketURL: URL
    var transport: UnixSocketTransport!
    weak var desktop: DesktopWindow?

    private var node: Process?
    private var nodeOwnsProcessGroup = false
    private var nodeLog: RedactingLog?
    private var lockFD: Int32 = -1
    private var stopping = false
    private var cleaned = false
    private var shutdownStarted = false
    private var restarting = false // the engine only: the window stays
    private var startWanted = false
    var engineRunning: Bool { node != nil }
    private var french: Bool {
        (SettingsStore.current()["SKY_LOCALE"] as? String ?? Locale.preferredLanguages.first ?? "en").hasPrefix("fr")
    }
    private func tr(_ fr: String, _ en: String) -> String { french ? fr : en }
    private var statusItem: NSStatusItem?

    init(application: NSApplication) {
        self.application = application
        if let custom = ProcessInfo.processInfo.environment["SKY_NATIVE_SOCKET"], !custom.isEmpty {
            socketURL = URL(fileURLWithPath: custom)
        } else {
            socketURL = AppPaths.support.appendingPathComponent("run/native.sock")
        }
        super.init()
    }

    // The lock is acquired before touching the socket: a second executable can never unlink the live server's path.
    func prepare() -> Bool {
        do {
            try FileManager.default.createDirectory(at: AppPaths.support.appendingPathComponent("run"), withIntermediateDirectories: true)
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: AppPaths.support.path)
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: AppPaths.support.appendingPathComponent("run").path)
        } catch {
            log("app support directory: \(error.localizedDescription)")
            return false
        }
        let lockURL = AppPaths.support.appendingPathComponent("run/app.lock")
        lockFD = open(lockURL.path, O_CREAT | O_RDWR, mode_t(0o600))
        guard lockFD >= 0, flock(lockFD, LOCK_EX | LOCK_NB) == 0 else {
            if lockFD >= 0 { Darwin.close(lockFD); lockFD = -1 }
            if let bundleID = Bundle.main.bundleIdentifier {
                NSRunningApplication.runningApplications(withBundleIdentifier: bundleID)
                    .first { $0.processIdentifier != getpid() }?.activate(options: [.activateAllWindows])
            }
            return false
        }
        application.delegate = self
        application.setActivationPolicy(.regular)
        transport = UnixSocketTransport(socketURL: socketURL)
        transport.isEngine = { [weak self] pid in DispatchQueue.main.sync { self?.node?.processIdentifier == pid } }
        return true
    }

    func start() {
        installMenu()
        transport.start()
        // During the welcome nothing listens or acts until the page says so (startEngine).
        if FirstRun.state(in: AppPaths.support)["done"] as? Bool == true { startEngine(); desktop?.askWhatIsLeft() }
        else { desktop?.receive("engine", data: ["state": "off"]) }
    }

    func startEngine() {
        if restarting { startWanted = true; return } // asked while the old one is still closing
        guard node == nil, !stopping else { return }
        // The welcome replaces the tour sketched on the screen; Help still plays it.
        let toured = AppPaths.support.appendingPathComponent("tutorial-done")
        if !FileManager.default.fileExists(atPath: toured.path) { try? Data().write(to: toured) }
        desktop?.receive("engine", data: ["state": "starting"])
        launchNode()
    }

    // Stops the engine only; the window and its page stay.
    func stopEngine(then next: (() -> Void)? = nil) {
        guard node != nil else { next?(); return }
        guard !restarting else { return }
        restarting = true
        desktop?.receive("engine", data: ["state": "starting"])
        stopNode { [weak self] in
            // ponytail: the closed socket reports itself on the main queue just after the process ends; without this pause
            // that report would stop the new engine. Tie disconnects to a connection id if it ever shows.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                guard let self else { return }
                self.node = nil
                self.restarting = false
                self.desktop?.receive("engine", data: ["state": "off"])
                next?()
                if self.startWanted { self.startWanted = false; self.startEngine() }
            }
        }
    }

    func restartEngine() { stopEngine { [weak self] in self?.startEngine() } }

    // One question to src/desktop-api.ts: JSON in on stdin (so a key never shows in a process list), one JSON line out.
    func api(_ request: [String: Any], completion: @escaping ([String: Any]) -> Void) {
        let answer = { (result: [String: Any]) in DispatchQueue.main.async { completion(result) } }
        guard let resources = AppPaths.resources, let input = try? JSONSerialization.data(withJSONObject: request) else {
            answer(["ok": false, "error": "resources"]); return
        }
        let process = Process(), stdin = Pipe(), stdout = Pipe()
        process.executableURL = resources.appendingPathComponent("node/bin/node")
        process.currentDirectoryURL = resources.appendingPathComponent("orchestrator")
        process.arguments = [resources.appendingPathComponent("orchestrator/src/desktop-api.ts").path]
        let op = request["op"] as? String ?? ""
        var environment = controlledEnvironment(withKey: op == "tryBrain") // the only question that uses the key
        environment["SKY_KEYCHAIN"] = "off" // loading the settings must not read a key; desktop-api.ts turns it back on when asked to
        process.environment = environment
        process.standardInput = stdin; process.standardOutput = stdout; process.standardError = FileHandle.nullDevice
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                try process.run()
                let limit = DispatchWorkItem { if process.isRunning { process.terminate() } }
                DispatchQueue.global().asyncAfter(deadline: .now() + (op == "signIn" ? 330 : op == "pullModel" ? 3600 : 45), execute: limit) // the user is in the browser, or a model is being downloaded
                try? stdin.fileHandleForWriting.write(contentsOf: input)
                try? stdin.fileHandleForWriting.close()
                let data = stdout.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit(); limit.cancel()
                answer((try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? ["ok": false, "error": "no answer"])
            } catch { answer(["ok": false, "error": error.localizedDescription]) }
        }
    }

    private func controlledEnvironment(withKey: Bool = true) -> [String: String] {
        let old = ProcessInfo.processInfo.environment
        var environment: [String: String] = [
            "HOME": NSHomeDirectory(),
            "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
            "LANG": old["LANG"] ?? "en_US.UTF-8",
            "SKY_APP": "1",
            "SKY_HOME": AppPaths.support.path,
            "SKY_NATIVE_SOCKET": socketURL.path,
            "SKY_WHISPER_PORT": "0",
            "SKY_LOG": AppPaths.logs.appendingPathComponent("audit.jsonl").path,
            "NODE_ENV": "production",
        ]
        if let resources = AppPaths.resources { environment["SKY_RESOURCES"] = resources.path }
        for key in ["LC_ALL", "LC_CTYPE", "TMPDIR"] where old[key]?.isEmpty == false { environment[key] = old[key] }
        if let whisper = Bundle.main.executableURL?.deletingLastPathComponent().appendingPathComponent("whisper-server"),
           FileManager.default.isExecutableFile(atPath: whisper.path) {
            environment["SKY_WHISPER_BINARY"] = whisper.path
        }
        guard withKey else { return environment }
        // The key is inherited only through the child environment, never argv or native log messages.
        let key = old["ANTHROPIC_API_KEY"].flatMap { $0.isEmpty ? nil : $0 } ?? KeychainStore.apiKey()
        if let key { environment["ANTHROPIC_API_KEY"] = key }
        return environment
    }

    private func launchNode() {
        guard let resources = AppPaths.resources else {
            nodeFailed("Application resources are unavailable")
            return
        }
        let executable = resources.appendingPathComponent("node/bin/node")
        let orchestrator = resources.appendingPathComponent("orchestrator", isDirectory: true)
        let entry = orchestrator.appendingPathComponent("src/main.ts")
        guard FileManager.default.isExecutableFile(atPath: executable.path), FileManager.default.fileExists(atPath: entry.path) else {
            nodeFailed("Bundled Node or orchestrator is missing")
            return
        }

        let process = Process()
        process.executableURL = executable
        // Without both permissions it takes typed orders only: starting to listen would make macOS ask out of the blue.
        let mayListen = AVCaptureDevice.authorizationStatus(for: .audio) == .authorized && SFSpeechRecognizer.authorizationStatus() == .authorized
        process.arguments = [entry.path] + (mayListen ? [] : ["--text"])
        process.currentDirectoryURL = orchestrator
        let environment = controlledEnvironment()
        process.environment = environment
        nodeLog = RedactingLog(url: AppPaths.logs.appendingPathComponent("orchestrator.log"), secret: environment["ANTHROPIC_API_KEY"])
        let output = Pipe(), errors = Pipe()
        process.standardOutput = output
        process.standardError = errors
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil } else { self?.nodeLog?.append(data) }
        }
        errors.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil } else { self?.nodeLog?.append(data) }
        }
        process.terminationHandler = { [weak self] process in
            output.fileHandleForReading.readabilityHandler = nil
            errors.fileHandleForReading.readabilityHandler = nil
            self?.nodeLog?.finish()
            DispatchQueue.main.async {
                guard let self, !self.stopping, !self.restarting else { return }
                self.node = nil
                self.nodeFailed("Orchestrator stopped (status \(process.terminationStatus)). Use Restart to try again.")
            }
        }
        do {
            try process.run()
            // A separate group lets quit include whisper-server and any other orchestrator children.
            nodeOwnsProcessGroup = setpgid(process.processIdentifier, process.processIdentifier) == 0
            node = process
        } catch {
            output.fileHandleForReading.readabilityHandler = nil
            errors.fileHandleForReading.readabilityHandler = nil
            nodeLog?.finish()
            nodeFailed("Could not start orchestrator: \(error.localizedDescription)")
        }
    }

    private func nodeFailed(_ message: String) {
        log(message)
        desktop?.receive("engine", data: ["state": "failed", "error": message])
        desktop?.receive("node", data: ["connected": false, "ok": false, "error": message])
    }

    private func childProcesses(of parent: pid_t) -> [pid_t] {
        // Fallback for platforms where setpgid races Process.exec: include whisper-server and nested helpers.
        let process = Process(), output = Pipe()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        process.arguments = ["-P", String(parent)]
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
            let data = output.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            return String(decoding: data, as: UTF8.self).split(whereSeparator: \.isNewline).compactMap { pid_t(String($0)) }
        } catch { return [] }
    }

    private func signalChildren(of parent: pid_t, _ signal: Int32) {
        for child in childProcesses(of: parent) {
            signalChildren(of: child, signal)
            Darwin.kill(child, signal)
        }
    }

    private func signalNodeTree(_ pid: pid_t, _ signal: Int32) {
        if nodeOwnsProcessGroup { Darwin.kill(-pid, signal) }
        else {
            signalChildren(of: pid, signal)
            Darwin.kill(pid, signal)
        }
    }

    private func stopNode(kill: Bool = false, completion: (() -> Void)? = nil) {
        guard let process = node else { completion?(); return }
        let pid = process.processIdentifier
        if process.isRunning { signalNodeTree(pid, kill ? SIGKILL : SIGTERM) }
        guard completion != nil else { return }
        DispatchQueue.global(qos: .utility).async {
            let deadline = Date().addingTimeInterval(2)
            while process.isRunning && Date() < deadline { usleep(50_000) }
            if process.isRunning { self.signalNodeTree(pid, SIGKILL) }
            DispatchQueue.main.async { completion?() }
        }
    }

    func nodeDisconnected() {
        guard !stopping, !restarting else { return }
        stopNode()
    }

    private func finishShutdown() {
        guard !cleaned else { return }
        cleaned = true
        nodeLog?.finish()
        if lockFD >= 0 { flock(lockFD, LOCK_UN); Darwin.close(lockFD); lockFD = -1 }
    }

    private func shutdown(completion: @escaping () -> Void) {
        if shutdownStarted { return }
        shutdownStarted = true
        stopping = true
        listener?.stop()
        desktop?.shutdown()
        transport.close()
        stopNode { [weak self] in
            self?.finishShutdown()
            completion()
        }
    }

    func restart() {
        guard !stopping else { return }
        let relauncher = Process()
        relauncher.executableURL = URL(fileURLWithPath: "/bin/sh")
        relauncher.arguments = ["-c", "while /bin/kill -0 \"$SKY_RESTART_PID\" 2>/dev/null; do /bin/sleep 0.2; done; /usr/bin/open \"$SKY_RESTART_PATH\""]
        relauncher.environment = [
            "SKY_RESTART_PID": String(getpid()),
            "SKY_RESTART_PATH": Bundle.main.bundleURL.path,
            "HOME": NSHomeDirectory(),
            "PATH": "/usr/bin:/bin",
        ]
        relauncher.standardOutput = FileHandle.nullDevice
        relauncher.standardError = FileHandle.nullDevice
        do {
            try relauncher.run()
            application.terminate(self)
        } catch {
            desktop?.receive("restartApp", data: ["ok": false, "error": error.localizedDescription])
        }
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if cleaned { return .terminateNow }
        shutdown { sender.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopping = true
        transport?.close()
        stopNode(kill: true)
        finishShutdown()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        desktop?.show(section: "Home")
        return true
    }

    private func item(_ title: String, _ action: Selector, _ key: String = "") -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.target = self
        return item
    }

    private func installMenu() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let holder = NSMenuItem(), menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            holder.submenu = menu
            main.addItem(holder)
        }
        add("SkySurfing", [
            item(tr("Accueil", "Home"), #selector(home), "1"), item(tr("Ce que je sais faire", "What I can do"), #selector(actions), "2"),
            item(tr("Mémoire", "Memory"), #selector(memory), "3"), item(tr("Historique", "History"), #selector(activity), "4"),
            item(tr("Réglages…", "Settings…"), #selector(settings), ","), .separator(),
            item(tr("Quitter SkySurfing", "Quit SkySurfing"), #selector(quit), "q"),
        ])
        // Without these, Command-C and Command-V do nothing in the window: no way to paste a key.
        func edit(_ title: String, _ action: String, _ key: String) -> NSMenuItem { NSMenuItem(title: title, action: Selector((action)), keyEquivalent: key) }
        add(tr("Édition", "Edit"), [
            edit(tr("Annuler", "Undo"), "undo:", "z"), edit(tr("Rétablir", "Redo"), "redo:", "Z"), .separator(),
            edit(tr("Couper", "Cut"), "cut:", "x"), edit(tr("Copier", "Copy"), "copy:", "c"), edit(tr("Coller", "Paste"), "paste:", "v"),
            edit(tr("Tout sélectionner", "Select All"), "selectAll:", "a"),
        ])
        add(tr("Fenêtre", "Window"), [
            edit(tr("Réduire", "Minimize"), "performMiniaturize:", "m"), edit(tr("Fermer", "Close"), "performClose:", "w"),
        ])
        application.mainMenu = main

        // Menu bar icon: reopens the window or quits without going through the Dock.
        let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        status.button?.toolTip = "SkySurfing"
        statusItem = status
        showAwake(false)
        refreshStatusMenu()
        // Full surfer: listening, no name needed. Outlined surfer: it waits to be called.
        NotificationCenter.default.addObserver(forName: Notification.Name("SkyAwake"), object: nil, queue: .main) { [weak self] note in
            self?.showAwake(note.userInfo?["on"] as? Bool ?? false)
        }
    }

    private func showAwake(_ on: Bool) {
        let image = AppPaths.menuIcon(on ? "menu-awake" : "menu-idle").flatMap { NSImage(contentsOf: $0) }
            ?? NSImage(systemSymbolName: on ? "cloud.fill" : "cloud", accessibilityDescription: nil)
        image?.isTemplate = true
        image?.size = NSSize(width: 18, height: 18)
        image?.accessibilityDescription = on ? tr("SkySurfing écoute", "SkySurfing is listening") : tr("SkySurfing en veille", "SkySurfing is asleep")
        statusItem?.button?.image = image
    }

    // Built again after each saved setting, so its ticks and its language follow the window.
    func refreshStatusMenu() {
        let settings = SettingsStore.current(), bar = NSMenu()
        bar.addItem(item(tr("Ouvrir SkySurfing", "Open SkySurfing"), #selector(home)))
        bar.addItem(item(tr("Historique", "History"), #selector(activity)))
        bar.addItem(item(tr("Réglages…", "Settings…"), #selector(self.settings)))
        bar.addItem(.separator())
        let handsFree = item(tr("Mains libres : dire « Sky, … »", "Hands-free: say “Sky, …”"), #selector(toggleHandsFree))
        handsFree.state = settings["SKY_MODE"] as? String == "wake" ? .on : .off
        bar.addItem(handsFree)
        let speaks = item(tr("Répondre à voix haute", "Answer out loud"), #selector(toggleSpeech))
        speaks.state = settings["SKY_SPEAK"] as? String == "1" ? .on : .off
        bar.addItem(speaks)
        bar.addItem(.separator())
        bar.addItem(item(tr("Quitter SkySurfing", "Quit SkySurfing"), #selector(quit)))
        statusItem?.menu = bar
    }

    @objc private func home() { desktop?.show(section: "Home") }
    @objc private func actions() { desktop?.show(section: "Actions") }
    @objc private func memory() { desktop?.show(section: "Memory") }
    @objc private func activity() { desktop?.show(section: "Activity") }
    @objc private func settings() { desktop?.show(section: "Settings") }
    @objc private func quit() { application.terminate(self) }

    private func toggle(_ key: String, on: String, off: String) {
        let next = SettingsStore.current()[key] as? String == on ? off : on
        do { try SettingsStore.save([key: next]) } catch { NSSound.beep(); return }
        refreshStatusMenu()
        desktop?.receive("settings", data: SettingsStore.current())
        if engineRunning { restartEngine() }
    }
    @objc private func toggleHandsFree() { toggle("SKY_MODE", on: "wake", off: "ptt") }
    @objc private func toggleSpeech() { toggle("SKY_SPEAK", on: "1", off: "0") }
}
#endif

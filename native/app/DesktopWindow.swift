#if APP_SHELL
import Cocoa
import WebKit
import ApplicationServices
import AVFoundation
import Speech

private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

final class DesktopWindow: NSObject, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    static let forwardedEvents: Set<String> = [
        "speech_start", "partial", "final", "hold", "listening", "ptt_down", "ptt_up", "ptt_empty", "ptt_audio",
        "no_mic", "audio_error", "speech_failed", "audio_restart", "mic_connected", "mic_lost", "desktop_input",
    ]

    private var window: NSWindow!
    private var web: WKWebView!
    private var loaded = false
    private var pending: [String] = []
    private let downloader = WhisperDownloader()
    private let saves = DispatchQueue(label: "skysurfing.settings", qos: .utility)
    var onRestart: (() -> Void)?

    override init() {
        super.init()
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(WeakScriptHandler(self), name: "sky")
        let bootstrap = WKUserScript(source: """
        window.skyDesktop = window.skyDesktop || {};
        window.skyDesktop.send = (action, payload) =>
          window.webkit.messageHandlers.sky.postMessage(JSON.stringify({ action, payload }));
        window.__skyDesktopQueue = window.__skyDesktopQueue || [];
        window.__skyDesktopDrain = window.setInterval(() => {
          const receive = window.skyDesktop && window.skyDesktop.receive;
          const queue = window.__skyDesktopQueue;
          if (typeof receive !== "function" || !queue.length) return;
          window.__skyDesktopQueue = [];
          for (const [name, data] of queue) receive(name, data);
        }, 100);
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        configuration.userContentController.addUserScript(bootstrap)
        web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 780),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "SkySurfing"
        // The page goes up to the edge; its first 28 points stay empty (ui/src/desktop.css), so the window can be dragged there.
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.minSize = NSSize(width: 720, height: 560)
        window.isReleasedWhenClosed = false
        // The page's own ground (ui/src/tokens.css), so opening or resizing shows no white edge.
        window.backgroundColor = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            ? NSColor(srgbRed: 11 / 255, green: 26 / 255, blue: 48 / 255, alpha: 1) : NSColor(srgbRed: 243 / 255, green: 248 / 255, blue: 253 / 255, alpha: 1) }
        web.underPageBackgroundColor = window.backgroundColor
        window.delegate = self
        window.contentView = web
        window.center()
    }

    func load(_ url: URL) {
        guard FileManager.default.fileExists(atPath: url.path) else {
            log("desktop: \(url.path) is missing, run the UI build")
            return
        }
        web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    }

    func show(section: String) {
        window.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate(ignoringOtherApps: true)
        receive("navigate", data: ["section": section])
    }

    func shutdown() {
        permissionTimer?.invalidate()
        micListener?.stop()
        downloader.cancel()
        pending.removeAll()
        web.evaluateJavaScript("window.clearInterval(window.__skyDesktopDrain)")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "sky")
    }

    deinit {
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "sky")
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        sender.orderOut(nil) // the island and speech remain active; the Dock icon reopens this window.
        return false
    }

    // Hidden or covered: the page stops drawing the surfer.
    func windowDidChangeOcclusionState(_ notification: Notification) {
        receive("visible", data: ["on": window.occlusionState.contains(.visible)])
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(ownPage(action))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        for javascript in pending { web.evaluateJavaScript(javascript) }
        pending.removeAll()
        sendInitialState()
    }

    private func sendInitialState() {
        receive("settings", data: SettingsStore.current())
        let state = FirstRun.state(in: AppPaths.support)
        receive("welcome", data: ["done": state["done"] as? Bool ?? false, "step": state["step"] as? String ?? ""])
        receive("mac", data: [
            "whisperEngine": Bundle.main.executableURL.map { FileManager.default.isExecutableFile(atPath: $0.deletingLastPathComponent().appendingPathComponent("whisper-server").path) } ?? false,
            "whisperModel": FileManager.default.fileExists(atPath: AppPaths.support.appendingPathComponent("models/ggml-small-q5_1.bin").path),
            "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            "language": Locale.preferredLanguages.first ?? "en",
            "speech": SFSpeechRecognizer.supportedLocales().map(\.identifier).sorted(),
        ])
        // Which languages have their model on this Mac: asking takes a moment. For the others, Apple writes the words down.
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let here = SFSpeechRecognizer.supportedLocales().filter { SFSpeechRecognizer(locale: $0)?.supportsOnDeviceRecognition == true }.map { $0.identifier.replacingOccurrences(of: "_", with: "-") }
            DispatchQueue.main.async { self?.receive("heardHere", data: ["locales": here]) }
        }
        sendPermissions(always: true)
        // macOS sends nothing when a switch is flipped in System Settings: look while the window is open.
        permissionTimer?.invalidate()
        permissionTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            guard let self, self.window.isVisible else { return }
            self.sendPermissions()
        }
    }

    private let early = EarlyPermissions()
    private var permissionTimer: Timer?
    private var lastPermissions: [String: String] = [:]
    private func permissions() -> [String: String] {
        func name(_ raw: Int) -> String { raw == 3 ? "granted" : raw == 0 ? "unasked" : "denied" } // 1 restricted, 2 denied
        return [
            "accessibility": AXIsProcessTrusted() ? "granted" : "unasked",
            "microphone": name(AVCaptureDevice.authorizationStatus(for: .audio).rawValue),
            "speech": SFSpeechRecognizer.authorizationStatus() == .authorized ? "granted" : SFSpeechRecognizer.authorizationStatus() == .notDetermined ? "unasked" : "denied",
            "screen": CGPreflightScreenCaptureAccess() ? "granted" : "unasked",
        ].merging(early.states()) { mine, _ in mine }
    }
    private func sendPermissions(always: Bool = false) {
        let now = permissions()
        guard always || now != lastPermissions else { return }
        lastPermissions = now
        receive("permissions", data: now)
    }

    // Every native-to-UI message goes through the same receive(name, data) contract.
    func receive(_ name: String, data: Any) {
        if !Thread.isMainThread {
            DispatchQueue.main.async { self.receive(name, data: data) }
            return
        }
        let envelope: [String: Any] = ["name": name, "data": data]
        guard JSONSerialization.isValidJSONObject(envelope),
              let encoded = try? JSONSerialization.data(withJSONObject: envelope),
              let json = String(data: encoded, encoding: .utf8) else { return }
        let javascript = """
        (() => {
          const message = \(json);
          if (window.skyDesktop && typeof window.skyDesktop.receive === "function") {
            window.skyDesktop.receive(message.name, message.data);
          } else {
            (window.__skyDesktopQueue = window.__skyDesktopQueue || []).push([message.name, message.data]);
          }
        })();
        """
        if loaded { web.evaluateJavaScript(javascript) }
        else {
            pending.append(javascript)
            if pending.count > 200 { pending.removeFirst() }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        var object: [String: Any]?
        if let dictionary = message.body as? [String: Any] { object = dictionary }
        else if let string = message.body as? String, let data = string.data(using: .utf8) {
            object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        }
        guard let object, let action = object["action"] as? String else {
            receive("error", data: ["ok": false, "error": "Expected a JSON object with an action"])
            return
        }
        let payload = object["payload"] as? [String: Any] ?? object
        switch action {
        case "runCommand": runCommand(payload)
        case "openPermissions": openPermissions(payload)
        case "repairAccessibility": repairAccessibility()
        case "saveSettings": saveSettings(object, payload: payload)
        case "downloadWhisper": downloadWhisper()
        case "openLogs": openLogs()
        case "openLink": openLink(payload)
        case "welcome": saveWelcome(payload)
        case "startEngine": appShell?.startEngine(); reply(action)
        case "restartEngine": appShell?.restartEngine(); reply(action)
        case "stopEngine": appShell?.stopEngine(); reply(action)
        case "micTest": micTest(on: payload["on"] as? Bool ?? false)
        case "api": api(payload)
        case "restartApp": restartApp()
        case "startListening": startListening()
        case "stopListening": stopListening()
        default: fail(action, "Unknown desktop action")
        }
    }

    private func reply(_ action: String, _ extra: [String: Any] = [:]) {
        var data = extra
        data["ok"] = true
        receive(action, data: data)
    }

    private func fail(_ action: String, _ message: String) {
        receive(action, data: ["ok": false, "error": message])
        receive("error", data: ["action": action, "ok": false, "error": message])
    }

    private func runCommand(_ payload: [String: Any]) {
        guard orchestratorReady else {
            fail("runCommand", "SkySurfing is still starting")
            return
        }
        guard let text = (payload["text"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
            fail("runCommand", "Command text is required")
            return
        }
        emit(["event": "desktop_input", "text": text, "t": nowMs()])
        reply("runCommand")
    }

    // Ask once with macOS's own dialog; the settings pane opens only where that dialog can no longer help.
    private func openPermissions(_ payload: [String: Any]) {
        let kind = payload["kind"] as? String ?? "accessibility"
        let after: (Bool) -> Void = { granted in DispatchQueue.main.async { self.sendPermissions(always: true); if !granted { self.openPane(kind) } } }
        switch kind {
        case "microphone" where AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined: AVCaptureDevice.requestAccess(for: .audio, completionHandler: after)
        case "speech" where SFSpeechRecognizer.authorizationStatus() == .notDetermined: SFSpeechRecognizer.requestAuthorization { after($0 == .authorized) }
        case "screen": after(CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess())
        case "accessibility":
            // Puts SkySurfing in the list, so there is a switch to flip.
            after(AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary))
        case "apps", "files", "bluetooth": early.ask(kind, done: after)
        default: openPane(kind)
        }
    }

    // An update signed without a certificate is another app to macOS: its switch stays on in System Settings and does nothing.
    // Forgetting the old answer and asking again is the only way out.
    private func repairAccessibility() {
        guard let id = Bundle.main.bundleIdentifier else { return }
        DispatchQueue.global(qos: .userInitiated).async {
            let reset = Process()
            reset.executableURL = URL(fileURLWithPath: "/usr/bin/tccutil"); reset.arguments = ["reset", "Accessibility", id]
            reset.standardOutput = FileHandle.nullDevice; reset.standardError = FileHandle.nullDevice
            try? reset.run(); reset.waitUntilExit()
            DispatchQueue.main.async { self.openPermissions(["kind": "accessibility"]) }
        }
    }

    func askWhatIsLeft() {
        early.askWhatIsLeft { self.show(section: "Settings"); self.receive("navigate", data: ["section": "Settings", "page": "permissions"]) }
    }

    private func openPane(_ kind: String) {
        let panes = [
            "accessibility": "com.apple.preference.security?Privacy_Accessibility", "microphone": "com.apple.preference.security?Privacy_Microphone",
            "speech": "com.apple.preference.security?Privacy_SpeechRecognition", "screen": "com.apple.preference.security?Privacy_ScreenCapture",
            "apps": "com.apple.preference.security?Privacy_Automation", "files": "com.apple.preference.security?Privacy_FilesAndFolders", "bluetooth": "com.apple.preference.security?Privacy_Bluetooth",
            "sound": "com.apple.Sound-Settings.extension?input", "voices": "com.apple.Accessibility-Settings.extension?SpokenContent",
            "storage": "com.apple.settings.Storage", "dictation": "com.apple.Keyboard-Settings.extension",
        ]
        guard let pane = panes[kind], let url = URL(string: "x-apple.systempreferences:\(pane)") else { return }
        NSWorkspace.shared.open(url)
    }

    // Only the pages the window links to: a page can't open anything else through here.
    private static let linkHosts: Set<String> = ["platform.claude.com", "platform.openai.com", "aistudio.google.com", "platform.deepseek.com", "openrouter.ai",
                                                 "console.groq.com", "ollama.com", "lmstudio.ai", "claude.ai", "github.com"]
    private func openLink(_ payload: [String: Any]) {
        guard let url = (payload["url"] as? String).flatMap(URL.init(string:)), url.scheme == "https", Self.linkHosts.contains(url.host ?? "") else { return }
        NSWorkspace.shared.open(url)
    }

    private func saveWelcome(_ payload: [String: Any]) {
        var change: [String: Any] = [:]
        if let done = payload["done"] as? Bool { change["done"] = done }
        if let step = payload["step"] as? String { change["step"] = step }
        FirstRun.save(change, in: AppPaths.support)
    }

    private func api(_ payload: [String: Any]) {
        let id = payload["id"] as? Int ?? 0
        guard AppPaths.isPackaged, let appShell else { receive("api", data: ["id": id, "ok": false, "error": "app only"]); return }
        appShell.api(["op": payload["op"] as? String ?? "", "args": payload["args"] as? [String: Any] ?? [:]]) { [weak self] result in
            self?.receive("api", data: result.merging(["id": id]) { $1 })
        }
    }

    // The microphone test: its own listener, with the engine stopped, so what you say is shown and never carried out.
    private var micListener: Listener?
    private var micTimer: Timer?
    private var engineWasOn = false
    private func micTest(on: Bool) {
        guard on else { stopMicTest(); return }
        guard micListener == nil else { return }
        guard permissions()["microphone"] == "granted", permissions()["speech"] == "granted" else { fail("micTest", "permissions"); return }
        let test = Listener(locale: SettingsStore.current()["SKY_LOCALE"] as? String ?? "en-US", silenceMs: 550, mode: "ptt")
        test.whisper = false
        micListener = test
        let begin = {
            guard self.micListener === test else { return } // stopped before it began
            test.start { error in
                DispatchQueue.main.async {
                    guard self.micListener === test else { test.stop(); return }
                    if let error { self.stopMicTest(); self.fail("micTest", error); return }
                    test.pttDown()
                    self.receive("micTest", data: ["on": true, "mic": test.micName])
                    self.micTimer = Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { [weak self] _ in
                        self?.receive("micLevel", data: ["level": Double(test.pttPeak)])
                        test.pttPeak = 0
                    }
                }
            }
        }
        engineWasOn = appShell?.engineRunning == true
        if engineWasOn { appShell?.stopEngine(then: begin) } else { begin() }
    }

    private func stopMicTest() {
        guard let test = micListener else { return }
        micListener = nil
        micTimer?.invalidate(); micTimer = nil
        test.pttUp()
        receive("micTest", data: ["on": false])
        // The last words arrive just after the end; only then may the engine hear anything again.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
            test.stop()
            if self.engineWasOn { self.engineWasOn = false; appShell?.startEngine() }
        }
    }

    private func saveSettings(_ object: [String: Any], payload: [String: Any]) {
        var settings = (payload["settings"] as? [String: Any]) ?? (object["settings"] as? [String: Any])
        if settings == nil {
            settings = payload.filter { $0.key != "action" && $0.key != "payload" }
        }
        guard let settings else { fail("saveSettings", "Settings must be a JSON object"); return }
        saves.async { // one at a time, in the order they were chosen
            do {
                try SettingsStore.save(settings)
                DispatchQueue.main.async {
                    self.reply("saveSettings")
                    self.receive("settings", data: SettingsStore.current())
                    appShell?.refreshStatusMenu()
                    self.receive("settings_saved", data: ["ok": true])
                }
            } catch {
                // Never include the settings object or its values in an error/log.
                DispatchQueue.main.async { self.fail("saveSettings", error.localizedDescription) }
            }
        }
    }

    private func downloadWhisper() {
        downloader.start(progress: { [weak self] event in
            guard let self else { return }
            self.receive("downloadWhisperProgress", data: event)
            let stage = event["stage"] as? String ?? "downloading"
            let fraction = event["fraction"] as? Double ?? (["complete", "verifying"].contains(stage) ? 1 : 0)
            let detail = stage == "verifying" ? "Verifying the official checksum" : stage == "metadata" ? "Reading official model metadata" : "Downloading Whisper Small"
            self.receive("download_progress", data: ["progress": Int((fraction * 100).rounded()), "detail": detail, "stage": stage])
        }, completion: { [weak self] url, error in
            if let error { self?.fail("downloadWhisper", error) }
            else {
                self?.reply("downloadWhisper", ["path": url?.path ?? ""])
                self?.receive("download_complete", data: ["ok": true, "path": url?.path ?? ""])
            }
        })
    }

    private func openLogs() {
        do {
            try FileManager.default.createDirectory(at: AppPaths.logs, withIntermediateDirectories: true)
            let opened = NSWorkspace.shared.open(AppPaths.logs)
            reply("openLogs", ["opened": opened, "path": AppPaths.logs.path])
        } catch {
            fail("openLogs", error.localizedDescription)
        }
    }

    private func restartApp() {
        guard AppPaths.isPackaged, let onRestart else {
            fail("restartApp", "Restart is available in the app, not the development process")
            return
        }
        reply("restartApp")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: onRestart)
    }

    private func startListening() {
        guard let listener, listener.mode == "ptt", listener.running else {
            fail("startListening", "Push-to-talk is not running. Start the native listener in ptt mode first.")
            return
        }
        if !listener.pttActive { listener.pttDown() }
        reply("startListening", ["listening": listener.pttActive])
    }

    private func stopListening() {
        guard let listener, listener.mode == "ptt" else {
            fail("stopListening", "No push-to-talk listener is available to stop.")
            return
        }
        if listener.pttActive { listener.pttUp() }
        reply("stopListening", ["listening": listener.pttActive])
    }
}
#endif

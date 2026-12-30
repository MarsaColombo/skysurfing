// The engine itself: stops, approvals, permissions, the island, listening.
import Cocoa
import ApplicationServices
import Speech
import AVFoundation

extension Request {
    func system() {
        switch cmd {
        case "halt": // a stop from SkySurfing itself (voice, typed, or the shortcut seen by Node)
            stopClock.stop(at: nowMs())
            reply()
        case "cancel_approval":
            _ = approvals.consume(msg["token"] as? String ?? "", for: nil)
            reply()
        case "perm":
            reply(["accessibility": AXIsProcessTrusted(), "speech": SFSpeechRecognizer.authorizationStatus().rawValue,
                   "microphone": AVCaptureDevice.authorizationStatus(for: .audio).rawValue])
        #if APP_SHELL
        case "desktop_event":
            guard let name = msg["name"] as? String, !name.isEmpty else { reply(error: "desktop_event requires a name"); return }
            if name == "orchestrator_ready" { orchestratorReady = true }
        #if APP_SHELL
            if name == "awake" { NotificationCenter.default.post(name: Notification.Name("SkyAwake"), object: nil, userInfo: ["on": (msg["data"] as? [String: Any])?["on"] as? Bool ?? false]) }
        #endif
            desktop?.receive(name, data: msg["data"] ?? [:])
            reply()
        #endif
        case "hud":
            let text = msg["text"] as? String ?? "", state = msg["state"] as? String ?? ""
            DispatchQueue.main.async {
                overlay.setHud(text, state: state)
                #if APP_SHELL
                desktop?.receive("hud", data: ["text": text, "state": state])
                #endif
            }
            reply()
        case "ghost":
            let x = CGFloat(msg["x"] as? Double ?? 0), y = CGFloat(msg["y"] as? Double ?? 0)
            DispatchQueue.main.async { overlay.ghost(agent, x: x, y: y, color: colorFor(agent), label: msg["label"] as? String ?? "") }
            reply()
        case "listen":
            if msg["on"] as? Bool == false { DispatchQueue.main.async { listener?.stop() }; reply(); return }
            let l = Listener(locale: msg["locale"] as? String ?? "en-US", silenceMs: msg["silenceMs"] as? Int ?? 550, mode: msg["mode"] as? String ?? "ptt")
            if let keycode = msg["pttKeyCode"] as? NSNumber { pttKeyCode = keycode.uint16Value }
            if let stt = msg["stt"] as? String { l.whisper = stt == "whisper" }
            l.onDeviceOnly = msg["onDeviceOnly"] as? Bool ?? false
            l.hints = (msg["hints"] as? [String] ?? []).prefix(100).map { $0 }
            listener = l
            l.start { err in if let err { reply(error: err) } else { reply() } }
        case "speech_hints":
            // New names (an app installed, a profile added): used from the next phrase on.
            let h = (msg["hints"] as? [String] ?? []).prefix(100).map { $0 }
            DispatchQueue.main.async { listener?.hints = h }
            reply()
        case "quit":
            stopClock.stop(at: nowMs()); letGo()
            reply()
        #if APP_SHELL
            DispatchQueue.main.async {
                if let appShell { appShell.application.terminate(appShell.application) }
                else { listener?.stop(); nativeTransport?.close(); exit(0) }
            }
        #else
            exit(0)
        #endif
        default: unknown()
        }
    }
}

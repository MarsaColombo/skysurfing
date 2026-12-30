// Speech (on-device, streaming)
// Modes: "ptt" listens only while the push-to-talk key is held and finishes on release (exact, no silence wait);
// "always" and "wake" listen all the time and finish after real silence. Apple's recogniser marks a result final at
// every short pause, so finished segments are joined into one utterance instead of each becoming a command.
import Cocoa
import Speech
import AVFoundation

final class Listener {
    let recognizer: SFSpeechRecognizer?
    // Microphone through a capture session, not AVAudioEngine: the engine ties input to the speaker output, and a Bluetooth
    // headset switching to its call microphone changes both and stops the engine over and over.
    let session = AVCaptureSession()
    let audioOut = AVCaptureAudioDataOutput()
    let audioQueue = DispatchQueue(label: "skysurfing.audio", qos: .userInteractive)
    var sink: AudioSink?
    var micName = "unknown"
    var runtimeObserver: NSObjectProtocol?
    var request: SFSpeechAudioBufferRecognitionRequest?
    var task: SFSpeechRecognitionTask?
    var requestStarted: Double = 0
    let lock = NSLock()
    var committed = ""      // finished segments of the current utterance
    var lastText = ""       // the segment being heard now
    var lastChange: Double = 0 // when the words last changed
    var utteranceStart: Double = 0
    var endTimer: DispatchWorkItem?
    var running = false
    var finished = true
    var extended = false
    var pttActive = false
    // Names the recogniser should favour (installed apps, Chrome profiles): it doesn't know "ecultify" or "Kiro".
    var hints: [String] = []
    let mode: String
    let silenceMs: Int
    var watchdog: Timer?
    var configObserver: NSObjectProtocol?
    var lastStart: Double = 0
    var restarting = false
    var pttBuffers = 0      // audio chunks received while the key was held
    var pttPeak: Float = 0  // loudest sample while the key was held (0…1)
    // A sentence that stops on one of these words is almost never finished ("open the…", "search for…").
    static let dangling: Set<String> = ["open", "close", "search", "find", "go", "play", "type", "show", "the", "a", "an", "to", "and",
        "for", "in", "on", "of", "my", "then", "with", "about", "called", "named", "into", "from", "at", "is", "what", "which", "how",
        "can", "could", "please", "also", "draw", "add", "make", "write", "reply", "send", "tell", "but", "or", "so", "if"]

    init(locale: String, silenceMs: Int, mode: String) {
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale))
        self.silenceMs = silenceMs
        self.mode = mode
    }

    var full: String { [committed, lastText].filter { !$0.isEmpty }.joined(separator: " ") }

    var onDeviceOnly = false // Local Only: never Apple's server recognition
    func start(completion: @escaping (String?) -> Void) {
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else { completion("speech recognition not authorized (\(status.rawValue))"); return }
            if self.onDeviceOnly && self.recognizer?.supportsOnDeviceRecognition != true {
                completion("on-device speech recognition isn't available for \(self.recognizer?.locale.identifier ?? "this language"), and Local Only won't send audio to Apple. Use \"any language\" speech (whisper.cpp) in setup, or type")
                return
            }
            AVCaptureDevice.requestAccess(for: .audio) { granted in
                guard granted else { completion("microphone not authorized"); return }
                DispatchQueue.main.async {
                    self.watchDevices()
                    do { try self.startEngine(); completion(nil) }
                    catch {
                        // No microphone yet (headset off or disconnected): start as soon as one connects.
                        self.running = true
                        emit(["event": "no_mic", "error": "\(error.localizedDescription)"])
                        completion(nil)
                    }
                }
            }
        }
    }

    private func startEngine() throws {
        guard let rec = recognizer, rec.isAvailable else { throw NSError(domain: "skysurfing", code: 1, userInfo: [NSLocalizedDescriptionKey: "recognizer unavailable for locale"]) }
        guard let device = AVCaptureDevice.default(for: .audio) else { throw NSError(domain: "skysurfing", code: 2, userInfo: [NSLocalizedDescriptionKey: "no microphone"]) }
        micName = device.localizedName
        session.beginConfiguration()
        for i in session.inputs { session.removeInput(i) }
        let input = try AVCaptureDeviceInput(device: device)
        guard session.canAddInput(input) else { session.commitConfiguration(); throw NSError(domain: "skysurfing", code: 3, userInfo: [NSLocalizedDescriptionKey: "can't use \(micName)"]) }
        session.addInput(input)
        if sink == nil {
            let s = AudioSink(); s.listener = self; sink = s
            audioOut.setSampleBufferDelegate(s, queue: audioQueue)
            if session.canAddOutput(audioOut) { session.addOutput(audioOut) }
        }
        session.commitConfiguration()
        audioQueue.async { self.session.startRunning() }
        running = true
        if mode != "ptt" { beginUtterance() }
        if runtimeObserver == nil { runtimeObserver = NotificationCenter.default.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main) { [weak self] n in
            emit(["event": "audio_error", "error": "\((n.userInfo?[AVCaptureSessionErrorKey] as? NSError)?.localizedDescription ?? "capture error")"])
            self?.reconnect("capture error")
        } }
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            guard let self, self.running else { return }
            if !self.session.isRunning && !self.session.inputs.isEmpty { self.reconnect("microphone stopped") }
            else if self.mode != "ptt" && self.full.isEmpty && nowMs() - self.requestStarted > 50_000 { self.newSegment() } // recogniser tasks go stale
        }
        emit(["event": "listening", "onDevice": rec.supportsOnDeviceRecognition, "locale": rec.locale.identifier, "mode": mode, "mic": micName])
    }

    var deviceObservers: [NSObjectProtocol] = []
    func watchDevices() {
        guard deviceObservers.isEmpty else { return }
        let nc = NotificationCenter.default
        deviceObservers.append(nc.addObserver(forName: AVCaptureDevice.wasConnectedNotification, object: nil, queue: .main) { [weak self] n in
            guard let self, let d = n.object as? AVCaptureDevice, d.hasMediaType(.audio) else { return }
            if !self.session.isRunning || self.session.inputs.isEmpty {
                do { try self.startEngine(); emit(["event": "mic_connected", "mic": d.localizedName]) } catch {}
            }
        })
        deviceObservers.append(nc.addObserver(forName: AVCaptureDevice.wasDisconnectedNotification, object: nil, queue: .main) { [weak self] n in
            guard let self, let d = n.object as? AVCaptureDevice, d.hasMediaType(.audio), d.localizedName == self.micName else { return }
            emit(["event": "mic_lost", "mic": d.localizedName])
            // fall back to whatever microphone is left, if any
            if AVCaptureDevice.default(for: .audio) != nil { do { try self.startEngine() } catch {} }
        })
    }

    func reconnect(_ why: String) {
        guard running, !restarting else { return }
        restarting = true
        audioQueue.async {
            self.session.stopRunning()
            self.session.startRunning()
            DispatchQueue.main.async {
                self.restarting = false
                emit(["event": "audio_restart", "reason": why, "mic": self.micName])
                if self.pttActive { self.newSegment() }
            }
        }
    }

    // Called on the audio queue for every chunk the microphone delivers.
    var lastLevelSent: Double = 0
    func onAudio(_ sb: CMSampleBuffer, level: Float?) {
        lock.lock(); let r = request; let talking = pttActive; lock.unlock()
        r?.appendAudioSampleBuffer(sb)
        if talking {
            pttBuffers += 1
            if let level {
                pttPeak = max(pttPeak, level)
                let now = nowMs()
                if now - lastLevelSent > 60 { lastLevelSent = now; DispatchQueue.main.async { overlay.level(level) } } // the island's level bars
            }
        }
    }

    func stop() {
        running = false
        watchdog?.invalidate()
        audioQueue.async { self.session.stopRunning() }
        lock.lock(); request?.endAudio(); task?.cancel(); request = nil; task = nil; lock.unlock()
    }

    // MARK: push-to-talk
    // "Any language" mode (SKY_STT=whisper): the key records clean 16 kHz audio for Whisper, which detects the
    // language itself. Apple's recogniser only follows the one language it was set to.
    var whisper = ProcessInfo.processInfo.environment["SKY_STT"] == "whisper"
    var recorder: AVAudioRecorder?
    var recordStart: Double = 0

    func pttDown() {
        guard running, !pttActive else { return }
        pttBuffers = 0; pttPeak = 0
        pttActive = true
        if whisper {
            let url = URL(fileURLWithPath: NSTemporaryDirectory() + "skysurfing-ptt.wav")
            let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1,
                                           AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false]
            recorder = try? AVAudioRecorder(url: url, settings: settings)
            recorder?.record()
            recordStart = nowMs()
            emit(["event": "ptt_down", "t": nowMs()])
            return
        }
        beginUtterance()
        emit(["event": "ptt_down", "t": nowMs()])
    }

    func pttUp() {
        guard pttActive else { return }
        pttActive = false
        let mic = AVCaptureDevice.default(for: .audio)?.localizedName ?? "unknown"
        emit(["event": "ptt_up", "t": nowMs(), "buffers": pttBuffers, "peak": Double(pttPeak), "mic": mic, "engineRunning": session.isRunning])
        if whisper, let rec = recorder {
            rec.stop(); recorder = nil
            let ms = nowMs() - recordStart
            if ms < 250 || pttPeak < 0.01 { emit(["event": "ptt_empty", "t": nowMs()]); return } // a tap, or silence
            emit(["event": "ptt_audio", "path": rec.url.path, "ms": Int(ms), "t": nowMs()])
            return
        }
        lock.lock(); let r = request; lock.unlock()
        r?.endAudio() // the recogniser now sends its final result for the last segment
        // Words that haven't changed for 150 ms are what you said: act now instead of waiting for the recogniser's final pass.
        if !full.isEmpty && nowMs() - lastChange > 150 { finishUtterance(); return }
        let item = DispatchWorkItem { [weak self] in self?.finishUtterance() }
        endTimer?.cancel(); endTimer = item
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(450), execute: item)
    }

    // MARK: utterances and segments
    private func beginUtterance() {
        committed = ""; lastText = ""; utteranceStart = 0; finished = false; extended = false
        endTimer?.cancel()
        newSegment()
    }

    private func newSegment() {
        guard running, let rec = recognizer else { return }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        if rec.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
        req.taskHint = .dictation
        req.addsPunctuation = false
        req.contextualStrings = hints
        lock.lock()
        request?.endAudio(); task?.cancel()
        request = req
        lock.unlock()
        lastText = ""
        requestStarted = nowMs()
        task = rec.recognitionTask(with: req) { [weak self] result, error in
            guard let self else { return }
            if let result {
                let text = result.bestTranscription.formattedString
                DispatchQueue.main.async { self.onResult(text, isFinal: result.isFinal, req: req) }
            } else if let error {
                DispatchQueue.main.async { if self.request === req { self.recogniserFailed((error as NSError).code, req) } }
            }
        }
    }

    private var health = SpeechHealth()
    private func recogniserFailed(_ code: Int, _ req: SFSpeechAudioBufferRecognitionRequest) {
        let next = health.failed(code: code)
        if next.tell { emit(["event": "speech_failed", "reason": SpeechHealth.reason(freeBytes: SpeechHealth.freeBytes(), code: code), "code": code]) }
        guard next.wait > 0, lastText.isEmpty, mode != "ptt" || pttActive else { onResult(lastText, isFinal: true, req: req); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + next.wait) { [weak self] in
            guard let self, self.request === req, self.mode != "ptt" || self.pttActive else { return }
            self.newSegment()
        }
    }

    private func onResult(_ text: String, isFinal: Bool, req: SFSpeechAudioBufferRecognitionRequest) {
        guard request === req, !finished else { return }
        if !text.isEmpty {
            health.heard()
            if utteranceStart == 0 { utteranceStart = nowMs(); emit(["event": "speech_start", "t": utteranceStart]) }
            if text != lastText { lastText = text; lastChange = nowMs(); emit(["event": "partial", "text": full, "t": nowMs()]) }
        }
        if isFinal {
            committed = full; lastText = ""
            if mode == "ptt" {
                if pttActive { newSegment() } else { finishUtterance() }
            } else {
                newSegment()
                if !committed.isEmpty { scheduleSilence() }
            }
            return
        }
        if mode != "ptt" && !text.isEmpty { scheduleSilence() }
    }

    private func scheduleSilence() {
        endTimer?.cancel()
        extended = false
        let item = DispatchWorkItem { [weak self] in self?.endOfSilence() }
        endTimer = item
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(silenceMs), execute: item)
    }

    private func endOfSilence() {
        let last = full.lowercased().split(separator: " ").last.map(String.init) ?? ""
        if !extended && Listener.dangling.contains(last) {
            // Probably mid-sentence: give the speaker more time once before finishing.
            extended = true
            emit(["event": "hold", "word": last, "t": nowMs()])
            let item = DispatchWorkItem { [weak self] in self?.finishUtterance() }
            endTimer = item
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(silenceMs + 1100), execute: item)
            return
        }
        finishUtterance()
    }

    private func finishUtterance() {
        guard !finished else { return }
        endTimer?.cancel()
        let text = full.trimmingCharacters(in: .whitespaces)
        finished = true
        if !text.isEmpty {
            emit(["event": "final", "text": text, "speechStart": utteranceStart, "t": nowMs(), "silenceMs": mode == "ptt" ? 0 : silenceMs, "ptt": mode == "ptt"])
        } else if mode == "ptt" {
            emit(["event": "ptt_empty", "t": nowMs()])
        }
        if mode == "ptt" {
            lock.lock(); request?.endAudio(); task?.cancel(); request = nil; task = nil; lock.unlock()
        } else {
            beginUtterance()
        }
    }
}

final class AudioSink: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    weak var listener: Listener?
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        // Peak level from the capture connection, in dB → 0…1
        let db = connection.audioChannels.first?.peakHoldLevel
        listener?.onAudio(sampleBuffer, level: db.map { powf(10, $0 / 20) })
    }
}

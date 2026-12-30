// SkySurfing's second ear: one recorded sentence in, its words (Cohere Transcribe 2.0 Nano, French and English) and its voice print (WeSpeaker) out, both on
// this Mac. It never listens by itself and never uses the network: the models are read from the folder given.
//   skyear <models>      stdin: {"id":1,"wav":"/path"}   stdout: {"id":1,"text":"…","ms":80,"voice":[256 numbers]}
import AVFoundation
import CoreML
import FluidAudio

setvbuf(stdout, nil, _IOLBF, 0)
func emit(_ d: [String: Any]) {
    if let j = try? JSONSerialization.data(withJSONObject: d), let s = String(data: j, encoding: .utf8) { print(s) }
}
func samples(_ path: String) throws -> [Float] {
    let f = try AVAudioFile(forReading: URL(fileURLWithPath: path)) // voicelab writes 16 kHz mono
    guard f.fileFormat.sampleRate == 16000, f.fileFormat.channelCount == 1, f.length > 0,
          let b = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: AVAudioFrameCount(f.length)) else { throw CocoaError(.fileReadCorruptFile) }
    try f.read(into: b)
    return Array(UnsafeBufferPointer(start: b.floatChannelData![0], count: Int(b.frameLength)))
}

/// The voice without the silence around it. On a one-second order, that silence is half the sound: the same person then scored
/// 0.01 against their own print, and 0.42 or more without it (someone else: 0.28 at most).
func spoken(_ a: [Float]) -> [Float] {
    let n = 320 // 20 ms
    let level = stride(from: 0, to: a.count - n + 1, by: n).map { i in (a[i..<i + n].reduce(0) { $0 + $1 * $1 } / Float(n)).squareRoot() }
    guard let loudest = level.max() else { return a }
    let floor = level.sorted()[level.count / 10], limit = max(loudest * 0.02, min(floor * 2, loudest * 0.3))
    guard let first = level.firstIndex(where: { $0 > limit }), let last = level.lastIndex(where: { $0 > limit }), last - first >= 15 else { return a }
    return Array(a[first * n..<(last + 1) * n])
}

// Filled when the transcription is loaded; until then the words are left empty and Apple's are used.
final class Loaded: @unchecked Sendable {
    private let lock = NSLock(); private var models: CoherePipeline.LoadedModels?
    var now: CoherePipeline.LoadedModels? { get { lock.withLock { models } } set { lock.withLock { models = newValue } } }
}

let dir = URL(fileURLWithPath: CommandLine.arguments.dropFirst().first ?? ".")
do {
    // Who speaks comes first, on the graphics chip. The Neural Engine needs its own copy of each model, which macOS throws away when the
    // disk is nearly full and then takes 20 s to make again: meanwhile nobody was recognised, so nobody was obeyed.
    let speaker = dir.appendingPathComponent("speaker"), who = DiarizerManager(), quick = MLModelConfiguration()
    quick.computeUnits = .cpuAndGPU // 0.4 s with nothing kept; processor alone 5.5 s, Neural Engine 9 s
    who.initialize(models: try DiarizerModels.load(localSegmentationModel: speaker.appendingPathComponent("pyannote_segmentation.mlmodelc"),
                                                   localEmbeddingModel: speaker.appendingPathComponent("wespeaker_v2.mlmodelc"), configuration: quick))
    emit(["event": "ready"])
    let nano = dir.appendingPathComponent("cohere-transcribe-2.0-nano"), asr = CoherePipeline(), loaded = Loaded()
    Task.detached {
        do {
            loaded.now = try await CoherePipeline.loadModels(encoderDir: nano, decoderDir: nano, vocabDir: nano, model: .transcribe2Nano, wordTimestamps: false)
            emit(["event": "words"])
        } catch { emit(["event": "error", "error": "\(error)"]); exit(1) }
    }
    while let line = readLine() {
        guard let q = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], let wav = q["wav"] as? String else { continue }
        let t0 = Date()
        do {
            let audio = try samples(wav)
            var text = "", failed: String?
            // French is a hint, not a lock: English words and sentences are still written in English. Without it, "non" comes out in Portuguese.
            if let models = loaded.now {
                do { text = try await asr.transcribeLong(audio: audio, models: models, language: .french).text } catch { failed = "\(error)" }
            }
            let heardMs = Int(Date().timeIntervalSince(t0) * 1000)
            let voice = (try? who.extractSpeakerEmbedding(from: spoken(audio))) ?? []
            if let failed { FileHandle.standardError.write(Data("\(failed)\n".utf8)) }
            emit(["id": q["id"] ?? 0, "text": text, "ms": heardMs, "voiceMs": Int(Date().timeIntervalSince(t0) * 1000) - heardMs, "voice": voice.map { Double($0) }])
        } catch { emit(["id": q["id"] ?? 0, "text": "", "error": "\(error)"]) }
    }
} catch { emit(["event": "error", "error": "\(error)"]); exit(1) }

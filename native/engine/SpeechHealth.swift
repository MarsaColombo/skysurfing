// Apple's recogniser can fail over and over (a full disk is enough): how long to wait before asking it again, and when
// to say so instead of listening in silence.
import Foundation

struct SpeechHealth {
    private var failures = 0
    // Silence, and requests SkySurfing itself ended, are not failures.
    static let harmless: Set<Int> = [203, 209, 216, 301, 1110]

    mutating func heard() { failures = 0 }

    // tell: only once per breakdown. After it, it still tries again, less often, and recovers by itself.
    mutating func failed(code: Int) -> (wait: Double, tell: Bool) {
        if Self.harmless.contains(code) { return (0, false) }
        failures += 1
        return (failures == 1 ? 0.5 : 10, failures == 2)
    }

    // 201: "Siri and Dictation are disabled", which macOS asks for in some languages.
    static func reason(freeBytes: Int?, code: Int = 0) -> String { code == 201 ? "dictation" : (freeBytes ?? .max) < 1_000_000_000 ? "disk" : "engine" }
    static func freeBytes() -> Int? {
        try? URL(fileURLWithPath: NSHomeDirectory()).resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity
    }
}

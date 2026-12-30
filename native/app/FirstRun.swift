#if APP_SHELL
import Foundation

// How far the welcome got, and which setting names are secrets.
enum FirstRun {
    private static let secret = try! NSRegularExpression(pattern: "(_API_KEY|_TOKEN|SECRET|PASSWORD)$|^api_?key$", options: .caseInsensitive)
    static func isSecret(_ key: String) -> Bool {
        secret.firstMatch(in: key, range: NSRange(key.startIndex..., in: key)) != nil
    }

    // { done: Bool, step: String }
    static func state(in home: URL) -> [String: Any] {
        guard let data = try? Data(contentsOf: home.appendingPathComponent("welcome.json")) else { return [:] }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }
    static func save(_ change: [String: Any], in home: URL) {
        let next = state(in: home).merging(change) { $1 }
        guard let data = try? JSONSerialization.data(withJSONObject: next, options: [.prettyPrinted, .sortedKeys]) else { return }
        try? data.write(to: home.appendingPathComponent("welcome.json"), options: .atomic)
    }
}
#endif

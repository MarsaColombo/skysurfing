#if APP_SHELL
import Foundation

// Claude's key, kept and read through Apple's own `security`, like the other providers' keys (src/brain/providers/keys.ts).
// macOS ties an item to the program that made it. Made by the app itself, it asked for the Mac's password after every
// update, because each build is another program to it; `security` never changes.
enum KeychainStore {
    private static let item = ["-s", "skysurfing", "-a", "anthropic-api-key"]

    static func apiKey() -> String? {
        guard let key = run(["find-generic-password"] + item + ["-w"]).map({ $0.trimmingCharacters(in: .whitespacesAndNewlines) }), !key.isEmpty else { return nil }
        // A key kept by an earlier version belongs to that app: kept again this way, it is asked for one last time.
        if !UserDefaults.standard.bool(forKey: "keychain.shared") { try? saveAPIKey(key) }
        return key
    }

    static func saveAPIKey(_ value: String) throws {
        // No quote or space: the line given to `security` can't be cut in two.
        guard value.isEmpty || value.range(of: "^[!#-&(-~]{8,512}$", options: .regularExpression) != nil else { throw error("That isn't a complete key") }
        _ = run(["delete-generic-password"] + item)
        guard !value.isEmpty else { return }
        // On its standard input: a key in the arguments would show in the process list.
        _ = run(["-i"], input: "add-generic-password -U \(item.joined(separator: " ")) -w \"\(value)\"\n")
        guard run(["find-generic-password"] + item + ["-w"])?.trimmingCharacters(in: .whitespacesAndNewlines) == value else { throw error("The Keychain refused the key") }
        UserDefaults.standard.set(true, forKey: "keychain.shared")
    }

    private static func run(_ arguments: [String], input: String? = nil) -> String? {
        let process = Process(), output = Pipe(), entry = Pipe()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/security"); process.arguments = arguments
        process.standardOutput = output; process.standardError = FileHandle.nullDevice; process.standardInput = entry
        guard (try? process.run()) != nil else { return nil }
        if let input { entry.fileHandleForWriting.write(Data(input.utf8)) }
        try? entry.fileHandleForWriting.close()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return process.terminationStatus == 0 ? String(data: data, encoding: .utf8) : nil
    }

    private static func error(_ message: String) -> NSError { NSError(domain: "SkyKeychain", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
}
#endif

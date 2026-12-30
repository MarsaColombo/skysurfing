// Events and replies: one JSON line each, to Node and to the window.
import Cocoa

let outLock = NSLock()
func emit(_ obj: [String: Any]) {
    #if SKY_TEST
    if testEmit(obj) { return }
    #endif
    #if APP_SHELL
    nativeTransport?.send(obj)
    if let event = obj["event"] as? String {
        if event == "desktop_event", let name = obj["name"] as? String {
            desktop?.receive(name, data: obj["data"] ?? [:])
        } else if DesktopWindow.forwardedEvents.contains(event) {
            var data = obj; data.removeValue(forKey: "event")
            desktop?.receive(event, data: data)
        }
    }
    #else
    guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
    outLock.lock(); defer { outLock.unlock() }
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0A]))
    #endif
}
func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }
func log(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }

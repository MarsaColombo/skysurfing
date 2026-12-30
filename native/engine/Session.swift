// What the engine holds while it runs.
import Cocoa
import ApplicationServices

var overlay: Overlay!
var listener: Listener?
#if APP_SHELL
var desktop: DesktopWindow?
var nativeTransport: JSONLineTransport?
var appShell: AppShell?
var orchestratorReady = false
#endif
let workQueue = DispatchQueue(label: "skysurfing.work", qos: .userInteractive, attributes: .concurrent)

func colorFor(_ name: String) -> NSColor {
    let palette: [NSColor] = [.systemGreen, .systemBlue, .systemPink, .systemOrange, .systemTeal]
    return palette[abs(name.hashValue) % palette.count]
}

func showGhost(on el: AXUIElement, name: String, label: String) {
    guard let f = axFrame(el) else { return }
    DispatchQueue.main.async { overlay.ghost(name, x: f.midX, y: f.midY, color: colorFor(name), label: label) }
}


// Locked screen: keys and clicks would land in the login window's password field, so input is refused.
func screenLocked() -> Bool {
    (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool ?? false
}

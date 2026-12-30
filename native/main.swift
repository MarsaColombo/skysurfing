// skyd — the native half of SkySurfing.
// One process: on-device speech-to-text, a click-through overlay (live transcript + ghost cursors),
// and Mac control through Accessibility and per-app keyboard events, so actions don't need the real cursor.
// Protocol: JSON lines. Development uses stdin/stdout; SkySurfing.app uses its private Unix socket with the same messages.
import Cocoa

func emitReady() {
    emit(["event": "ready", "actionPolicy": 1, "accessibility": AXIsProcessTrusted(), "pid": Int(ProcessInfo.processInfo.processIdentifier),
          "emergencyStop": stopKey?.combo ?? "off"])
}
// The emergency stop shortcut works whichever app is in front (it needs the Accessibility permission SkySurfing already has).
func installStopKeyMonitors() {
    NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { handleStopKey($0) }
    NSEvent.addLocalMonitorForEvents(matching: .keyDown) { handleStopKey($0); return $0 }
}

let app = NSApplication.shared
#if APP_SHELL
if AppPaths.isPackaged {
    let shell = AppShell(application: app)
    guard shell.prepare() else { exit(0) } // another SkySurfing.app already owns the private socket
    appShell = shell
    nativeTransport = shell.transport
} else {
    app.setActivationPolicy(.prohibited) // see the same line below
    nativeTransport = StdioTransport()
}
overlay = Overlay()
desktop = DesktopWindow()
appShell?.desktop = desktop
desktop?.onRestart = { appShell?.restart() }
if let page = AppPaths.desktop() { desktop?.load(page) }
if appShell != nil { desktop?.show(section: "Home") }
nativeTransport?.onMessage = { msg in route(msg) }
nativeTransport?.onConnect = {
    desktop?.receive("node", data: ["connected": true, "ok": true])
    emitReady()
}
nativeTransport?.onDisconnect = {
    orchestratorReady = false
    stopClock.stop(at: nowMs()) // nobody is left to ask for what is still running
    listener?.stop()
    if appShell != nil {
        appShell?.nodeDisconnected()
        desktop?.receive("node", data: ["connected": false, "ok": false, "error": "Orchestrator disconnected. Use Restart to reconnect."])
    } else {
        letGo()
        nativeTransport?.close()
        exit(0)
    }
}
installStopKeyMonitors()
if let appShell { appShell.start() } else { nativeTransport?.start() }
NSEvent.addGlobalMonitorForEvents(matching: .flagsChanged) { handleFlags($0) }
NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { handleFlags($0); return $0 }
app.run()
#else
// Not .accessory: macOS brings such an app to the front as it starts, and what you are typing then goes nowhere.
app.setActivationPolicy(.prohibited)
overlay = Overlay()
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8),
              let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        route(msg)
    }
    stopClock.stop(at: nowMs()); letGo()
    exit(0)
}
NSEvent.addGlobalMonitorForEvents(matching: .flagsChanged) { handleFlags($0) }
NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { handleFlags($0); return $0 }
installStopKeyMonitors()
emitReady()
app.run()
#endif

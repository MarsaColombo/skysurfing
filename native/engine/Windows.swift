// Arranging windows and reusing tabs.
import Cocoa
import ApplicationServices

// Puts two apps' front windows side by side on the main screen (left half, right half).
func tile(_ apps: [NSRunningApplication]) -> String? {
    guard let screen = NSScreen.main else { return "no screen" }
    let full = screen.frame, vis = screen.visibleFrame
    let top = full.maxY - vis.maxY, width = (vis.width / CGFloat(apps.count)).rounded(.down)
    let leave = CGFloat(Double(ProcessInfo.processInfo.environment["SKY_TILE_BOTTOM"] ?? "0") ?? 0) // room kept free at the bottom
    for (i, app) in apps.enumerated() {
        let el = prepared(app)
        guard let w = axElement(el, kAXFocusedWindowAttribute) ?? axElement(el, kAXMainWindowAttribute) else { return "\(app.label ?? "app") has no window" }
        var pos = CGPoint(x: vis.minX + CGFloat(i) * width, y: top), size = CGSize(width: width, height: vis.height - leave)
        AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, AXValueCreate(.cgPoint, &pos)!)
        AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, AXValueCreate(.cgSize, &size)!)
        AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, AXValueCreate(.cgPoint, &pos)!)
        if ProcessInfo.processInfo.environment["SKY_TILE_SOLO"] == "1" { // keep only the tiled window of each app
            for other in (axAttr(el, kAXWindowsAttribute) as? [AXUIElement]) ?? [] where !CFEqual(other, w) {
                AXUIElementSetAttributeValue(other, kAXMinimizedAttribute as CFString, kCFBooleanTrue)
            }
        }
    }
    return nil
}


// Finds a tab already on this page (same host and path) in a browser that takes AppleScript, and shows it.
// Runs osascript with a short deadline: a busy browser must never stall SkySurfing.
func reuseTab(app: String, url: URL) -> String? {
    let name: String
    switch app.lowercased() {
    case let n where n.contains("chrome"): name = "Google Chrome"
    case let n where n.contains("brave"): name = "Brave Browser"
    case let n where n.contains("edge"): name = "Microsoft Edge"
    default: return nil
    }
    guard NSRunningApplication.runningApplications(withBundleIdentifier: "com.google.Chrome").first != nil || name != "Google Chrome",
          let host = url.host?.replacingOccurrences(of: "www.", with: "") else { return nil }
    let path = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    let script = """
    tell application "\(name)"
      repeat with w in windows
        set i to 0
        repeat with t in tabs of w
          set i to i + 1
          set u to URL of t
          if u contains "\(host)" and (\(path.isEmpty ? "true" : "u contains \"\(path)\"")) then
            set active tab index of w to i
            set index of w to 1
            activate
            return u
          end if
        end repeat
      end repeat
    end tell
    return ""
    """
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript"); p.arguments = ["-e", script]
    let out = Pipe(); p.standardOutput = out; p.standardError = Pipe()
    guard (try? p.run()) != nil else { return nil }
    let deadline = Date().addingTimeInterval(1.5)
    while p.isRunning && Date() < deadline { usleep(20_000) }
    if p.isRunning { p.terminate(); return nil }
    let found = String(data: out.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return found.isEmpty ? nil : found
}

func windowTitle(_ app: NSRunningApplication) -> String { focusedWindow(prepared(app)).flatMap { axString($0, kAXTitleAttribute) } ?? "" }
var beforeNew: [pid_t: (field: AXUIElement?, title: String)] = [:] // as cmd+n was pressed, under watchLock

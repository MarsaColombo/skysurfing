// Overlay
// A click-through window over the whole screen showing native/overlay.html (built from ui/): the island with what
// SkySurfing heard and is doing, ghost cursors, highlight boxes. Calls made before the page has loaded are queued.
import Cocoa
import WebKit

// SkySurfing's windows show the pages shipped with it and nothing else: no link, script or text can take one to a site.
func ownPage(_ action: WKNavigationAction) -> WKNavigationActionPolicy {
    action.targetFrame?.isMainFrame == true && action.navigationType == .other && action.request.url?.isFileURL == true ? .allow : .cancel
}

final class Overlay: NSObject, WKNavigationDelegate {
    var window: NSWindow!
    let web: WKWebView
    var loaded = false
    var queue: [String] = []
    let screenFrame: NSRect

    override init() {
        screenFrame = NSScreen.main?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        web = WKWebView(frame: NSRect(origin: .zero, size: screenFrame.size))
        super.init()
        // A panel, not a window: SkySurfing has a Dock icon, and macOS shows only a non-activating panel of such an app over
        // another app in full screen.
        let panel = NSPanel(contentRect: screenFrame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.hidesOnDeactivate = false
        window = panel
        window.isOpaque = false
        window.backgroundColor = .clear
        window.level = .screenSaver
        window.ignoresMouseEvents = true
        window.hasShadow = false
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        web.setValue(false, forKey: "drawsBackground")
        web.navigationDelegate = self
        window.contentView = web
        #if APP_SHELL
        let page = AppPaths.overlay()
        #else
        let exe = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
        let page: URL? = exe.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("native/overlay.html")
        #endif
        if let page, FileManager.default.fileExists(atPath: page.path) { web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent()) }
        else { log("overlay: \(page?.path ?? "unknown") is missing, run npm run build:ui") }
        window.orderFrontRegardless()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(ownPage(action))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        for js in queue { web.evaluateJavaScript(js) }
        queue.removeAll()
    }

    private func call(_ fn: String, _ arg: Any) {
        guard let data = try? JSONSerialization.data(withJSONObject: [arg], options: [.fragmentsAllowed]),
              let json = String(data: data, encoding: .utf8) else { return }
        // the page may still be starting up: calls wait in window.__skyQueue until it is ready
        let js = "window.sky ? window.sky.\(fn)(...\(json)) : (window.__skyQueue = window.__skyQueue || []).push([\"\(fn)\", \(json)])"
        if loaded { web.evaluateJavaScript(js) } else { queue.append(js) }
    }

    func setHud(_ text: String, state: String) { call("hud", ["text": text, "state": state]) }
    func draw(_ msg: [String: Any]) { call("draw", msg.filter { $0.key != "id" && $0.key != "cmd" }) }
    func level(_ v: Float) { if loaded { call("level", Double(v)) } }

    // r in Accessibility coordinates (top-left origin, points), as the page uses.
    func highlight(_ r: CGRect, label: String, color: NSColor) {
        call("highlight", ["x": r.minX, "y": r.minY, "w": r.width, "h": r.height, "label": label])
    }

    // One small number on each control; none clears them.
    func numbers(_ frames: [CGRect]) { call("numbers", ["items": frames.map { ["x": $0.minX, "y": $0.minY, "w": $0.width, "h": $0.height] }]) }

    func ghost(_ name: String, x: CGFloat, y: CGFloat, color: NSColor, label: String) {
        call("ghost", ["name": name, "x": x, "y": y, "label": label, "color": hex(color)])
    }

    private func hex(_ c: NSColor) -> String {
        let s = c.usingColorSpace(.sRGB) ?? c
        return String(format: "#%02x%02x%02x", Int(s.redComponent * 255), Int(s.greenComponent * 255), Int(s.blueComponent * 255))
    }
}

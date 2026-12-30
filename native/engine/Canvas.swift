// Canvas (a full-screen live diagram the agent draws as you talk)
import Cocoa
import WebKit

final class Canvas: NSObject, WKNavigationDelegate {
    var window: NSWindow?
    var web: WKWebView?
    var loaded = false

    // Builds the window and loads the page without showing it, so the first "open a canvas" is instant.
    func prepare(html: String) {
        if window == nil { build(html: html) }
    }

    func show(html: String) {
        prepare(html: html)
        window?.alphaValue = 0
        window?.orderFrontRegardless()
        NSAnimationContext.runAnimationGroup { ctx in ctx.duration = 0.2; window?.animator().alphaValue = 1 }
    }

    private func build(html: String) {
        do {
            let frame = NSScreen.main?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
            let w = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            w.hidesOnDeactivate = false
            w.level = .floating
            w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            w.backgroundColor = NSColor(red: 0.04, green: 0.05, blue: 0.06, alpha: 1)
            let v = WKWebView(frame: frame)
            v.navigationDelegate = self
            v.setValue(false, forKey: "drawsBackground")
            w.contentView = v
            let url = URL(fileURLWithPath: html)
            v.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
            window = w; web = v
        }
    }

    func hide() {
        guard let w = window else { return }
        NSAnimationContext.runAnimationGroup({ ctx in ctx.duration = 0.15; w.animator().alphaValue = 0 }, completionHandler: { w.orderOut(nil) })
    }

    var visible: Bool { window?.isVisible == true && (window?.alphaValue ?? 0) > 0 }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(ownPage(action))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded = true }

    func render(_ data: [String: Any], attempt: Int = 0, done: @escaping (Any?, String?) -> Void) {
        guard let web else { done(nil, "canvas is not open"); return }
        if !loaded {
            if attempt > 60 { done(nil, "canvas page did not load"); return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { self.render(data, attempt: attempt + 1, done: done) }
            return
        }
        web.callAsyncJavaScript("return await window.skyRender(data)", arguments: ["data": data], in: nil, in: .page) { result in
            switch result {
            case .success(let v): done(v, nil)
            case .failure(let e): done(nil, e.localizedDescription)
            }
        }
    }
}
let canvas = Canvas()

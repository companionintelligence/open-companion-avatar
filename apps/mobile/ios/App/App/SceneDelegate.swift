import UIKit
import Capacitor
import WebKit

// Serve the signed entry document with its usual origin. Routing the first navigation
// through the custom scheme can stall WebKit for seconds before it starts any scripts.
// All subresources and later navigations (including Reload app) stay with Capacitor.
private final class StudioWebView: WKWebView {
    var initialDocument: URL?
    var onReload: (() -> Void)?

    override func load(_ request: URLRequest) -> WKNavigation? {
        guard let file = initialDocument else { return super.load(request) }
        initialDocument = nil
        guard request.httpMethod == "GET", let url = request.url,
              url.absoluteString == "capacitor://localhost" || url.absoluteString == "capacitor://localhost/",
              let html = try? Data(contentsOf: file) else {
            return super.load(request)
        }
        return super.load(html, mimeType: "text/html", characterEncodingName: "utf-8", baseURL: url)
            ?? super.load(request)
    }

    // Capacitor reloads when iOS has ended the web process, for example to free memory. WebKit gives the
    // document above no history entry, and without one its own reload of an ended process does nothing.
    override func reload() -> WKNavigation? {
        guard backForwardList.currentItem == nil, let app = URL(string: "capacitor://localhost/") else {
            return super.reload()
        }
        // Only here: the cover waits for the app itself, and other pages such as ?duet=1 would stay under it.
        onReload?()
        return super.load(URLRequest(url: app))
    }
}

// Capacitor 8.6 asked iOS synchronously about two optional networking plugins
// during document injection. On cold starts WebKit can stall in that IPC
// before the first line of the app runs. Both flags are already known here.
// Capacitor 8.7 no longer asks, and then this answers nothing.
private final class StudioController: CAPBridgeViewController {
    weak var startup: StudioStartup?
    private var skipPluginProbes = false
    private var entryDocument: URL?

    override func webViewConfiguration(for config: InstanceConfiguration) -> WKWebViewConfiguration {
        if config.appStartPath == nil,
           let folder = Bundle.main.resourceURL?.appendingPathComponent("public"),
           config.appLocation.standardizedFileURL.path == folder.standardizedFileURL.path {
            entryDocument = folder.appendingPathComponent("index.html")
        }
        skipPluginProbes = !config.getPluginConfig("CapacitorCookies").getBoolean("enabled", false) &&
              !config.getPluginConfig("CapacitorHttp").getBoolean("enabled", false)
        return super.webViewConfiguration(for: config)
    }

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        // Capacitor replaces the content controller after webViewConfiguration returns.
        // Install on the final controller, before Capacitor injects its bridge.
        if skipPluginProbes { installPluginFlags(on: configuration.userContentController) }
        startup?.observeMount(in: configuration.userContentController)
        if let entryDocument {
            configuration.userContentController.addScriptMessageHandler(
                StudioFiles(owner: self), contentWorld: .page, name: "studioFiles"
            )
            let view = StudioWebView(frame: frame, configuration: configuration)
            view.initialDocument = entryDocument
            view.onReload = { [weak self] in self?.coverAgain() }
            return view
        }
        return super.webView(with: frame, configuration: configuration)
    }

    /// The page is empty until the app has started again. The cover says so, and has the Reload app button.
    private func coverAgain() {
        guard startup?.superview == nil, let window = webView?.window,
              let content = webView?.configuration.userContentController else { return }
        let cover = StudioStartup(frame: window.bounds)
        startup = cover
        cover.listen(in: content)
        window.addSubview(cover)
        cover.start(self)
    }

    private func installPluginFlags(on controller: WKUserContentController) {
        let startupConfig = #"""
        (() => {
          if (location.protocol !== 'capacitor:' || location.host !== 'localhost') return;
          const native = window.prompt;
          const checks = new Set(['{"type":"CapacitorCookies.isEnabled"}', '{"type":"CapacitorHttp"}']);
          function restore() {
            if (window.prompt === check) window.prompt = native;
          }
          function check(...args) {
            if (args.length !== 1 || !checks.delete(args[0])) return native.apply(window, args);
            if (!checks.size) restore();
            return 'false';
          }
          window.prompt = check;
          setTimeout(restore, 0);
        })();
        """#
        controller.addUserScript(WKUserScript(
            source: startupConfig, injectionTime: .atDocumentStart, forMainFrameOnly: true
        ))
    }
}

// WKWebView doesn't save blob: anchors. Accept exports only from the signed
// page, never accept paths, and let the user choose the destination in Files.
private final class StudioFiles: NSObject, WKScriptMessageHandlerWithReply, UIDocumentPickerDelegate {
    private weak var owner: UIViewController?
    private var file: URL?
    private var stream: FileHandle?
    private var remaining = 0
    private var result: ((Any?, String?) -> Void)?
    private var timeout: Timer?

    init(owner: UIViewController) {
        self.owner = owner
    }

    private func discard() {
        timeout?.invalidate()
        timeout = nil
        try? stream?.close()
        stream = nil
        if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        file = nil
        remaining = 0
    }

    deinit { discard() }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let view = message.webView,
              view.url?.scheme == "capacitor", view.url?.host == "localhost",
              let owner, view.window != nil, view.isDescendant(of: owner.view),
              let body = message.body as? [String: Any], let op = body["op"] as? String,
              result == nil else { return reply(nil, "Export unavailable.") }
        do {
            switch op {
            case "start":
                guard let name = body["name"] as? String,
                      ["job.json", "guide.companion.json", "portrait-job.zip", "turntable-job.zip", "head-study.png"].contains(name),
                      let size = body["size"] as? Int, size > 0,
                      size <= (name == "turntable-job.zip" ? 193 * 1024 * 1024 :
                              name == "portrait-job.zip" ? 97 * 1024 * 1024 :
                              name == "head-study.png" ? 12 * 1024 * 1024 : 8192)
                else { throw CocoaError(.fileWriteInvalidFileName) }
                discard()
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
                let url = folder.appendingPathComponent(name)
                file = url
                try Data().write(to: url, options: .completeFileProtection)
                stream = try FileHandle(forWritingTo: url)
                remaining = size
            case "append":
                guard let stream, let raw = body["data"] as? String, raw.utf8.count <= 256 * 1024,
                      let bytes = Data(base64Encoded: raw), !bytes.isEmpty, bytes.count <= remaining
                else { throw CocoaError(.fileWriteUnknown) }
                try stream.write(contentsOf: bytes)
                remaining -= bytes.count
            case "save":
                guard let file, let stream, remaining == 0, owner.presentedViewController == nil
                else { throw CocoaError(.fileWriteUnknown) }
                try stream.close()
                self.stream = nil
                timeout?.invalidate()
                let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
                picker.delegate = self
                result = reply
                owner.present(picker, animated: true)
                return
            case "cancel":
                discard()
                return reply(false, nil)
            default:
                throw CocoaError(.fileWriteUnknown)
            }
            timeout?.invalidate()
            timeout = Timer.scheduledTimer(withTimeInterval: 60, repeats: false) { [weak self] _ in
                self?.discard()
            }
            reply(true, nil)
        } catch {
            discard()
            reply(nil, "Unable to save this export.")
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finish(!urls.isEmpty)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finish(false)
    }

    private func finish(_ saved: Bool) {
        discard()
        let reply = result
        result = nil
        reply?(saved, nil)
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let window = UIWindow(windowScene: windowScene)
        self.window = window
        let controller = StudioController()
        let startup = StudioStartup(frame: window.bounds)
        controller.startup = startup
        window.rootViewController = controller
        window.makeKeyAndVisible()
        window.addSubview(startup)
        startup.start(controller)

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// WebKit can take time to launch its content process. The first visible status and
/// recovery action must be available even before the first HTML document arrives.
private final class StudioStartup: UIView, WKScriptMessageHandler {
    private weak var controller: CAPBridgeViewController?
    private let retry = UIButton(type: .system)
    private var attempt = 0

    // Detect the actual React mount without polling WebKit during its coldest work.
    // The page's own scripts have no access to this isolated message handler.
    func observeMount(in content: WKUserContentController) {
        let studioReady = #"""
        (() => {
          if (location.protocol !== 'capacitor:' || location.host !== 'localhost') return;
          const check = () => {
            if (!document.querySelector('#root .app-container')) return;
            observer.disconnect();
            window.webkit?.messageHandlers?.avatarStudioReady?.postMessage('mounted');
          };
          const observer = new MutationObserver(check);
          observer.observe(document, { childList: true, subtree: true });
          check();
        })();
        """#
        listen(in: content)
        content.addUserScript(WKUserScript(
            source: studioReady, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient
        ))
    }

    // The script above stays with the web view. finish() takes its listener away.
    func listen(in content: WKUserContentController) {
        content.add(self, contentWorld: .defaultClient, name: "avatarStudioReady")
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === controller?.webView,
              let url = message.frameInfo.request.url, url.scheme == "capacitor", url.host == "localhost",
              message.body as? String == "mounted" else { return }
        finish()
    }

    private func finish() {
        attempt += 1
        controller?.webView?.configuration.userContentController
            .removeScriptMessageHandler(forName: "avatarStudioReady", contentWorld: .defaultClient)
        removeFromSuperview()
    }

    func start(_ controller: CAPBridgeViewController) {
        self.controller = controller
        autoresizingMask = [.flexibleWidth, .flexibleHeight]
        backgroundColor = UIColor(red: 4/255, green: 22/255, blue: 32/255, alpha: 1)
        let progress = UIActivityIndicatorView(style: .large)
        progress.color = .white
        progress.startAnimating()
        let title = UILabel()
        title.text = "Opening Companion Avatar…"
        title.font = .preferredFont(forTextStyle: .headline)
        title.adjustsFontForContentSizeCategory = true
        title.numberOfLines = 0
        title.textAlignment = .center
        title.textColor = .white
        retry.setTitle("Reload app", for: .normal)
        retry.setTitleColor(UIColor(red: 0.65, green: 0.93, blue: 0.86, alpha: 1), for: .normal)
        retry.addTarget(self, action: #selector(reload), for: .touchUpInside)
        let layout = UIStackView(arrangedSubviews: [progress, title, retry])
        layout.axis = .vertical
        layout.alignment = .center
        layout.spacing = 16
        layout.translatesAutoresizingMaskIntoConstraints = false
        addSubview(layout)
        NSLayoutConstraint.activate([
            layout.centerXAnchor.constraint(equalTo: centerXAnchor),
            layout.centerYAnchor.constraint(equalTo: centerYAnchor),
            layout.widthAnchor.constraint(lessThanOrEqualTo: safeAreaLayoutGuide.widthAnchor, constant: -32),
            retry.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        ])
        waitForStudio()
    }

    @objc private func reload() {
        controller?.loadWebView()
        waitForStudio()
    }

    private func waitForStudio() {
        attempt += 1
        let current = attempt
        retry.isHidden = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self, self.attempt == current else { return }
            self.retry.isHidden = false
        }
        // Retain a recovery path if the mount notification is lost or script injection fails.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.25) { [weak self] in
            guard let self, self.attempt == current else { return }
            self.checkView(current)
        }
    }

    private func checkView(_ current: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self, self.window != nil, self.attempt == current else { return }
            // Observe only the mounted app root. A committed navigation can still be blank.
            guard let webView = self.controller?.webView, webView.url?.scheme == "capacitor" else {
                self.checkView(current)
                return
            }
            webView.evaluateJavaScript("!!document.querySelector('#root .app-container')") { [weak self] result, _ in
                guard let self, self.attempt == current else { return }
                if result as? Bool == true {
                    self.finish()
                } else {
                    self.checkView(current)
                }
            }
        }
    }
}

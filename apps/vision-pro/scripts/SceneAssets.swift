import Foundation
import WebKit

/// Read packaged, signed resources without a file URL, network server, or a listener.
@MainActor final class SceneAssets: NSObject, WKURLSchemeHandler {
    nonisolated override init() { super.init() }
    private let root = Bundle.main.resourceURL!.appendingPathComponent("static-web", isDirectory: true)
        .resolvingSymlinksInPath()
    private static let media = [
        "html": "text/html", "js": "text/javascript", "mjs": "text/javascript",
        "css": "text/css", "svg": "image/svg+xml", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "png": "image/png", "webp": "image/webp", "wav": "audio/wav", "mp3": "audio/mpeg",
        "glb": "model/gltf-binary", "vrm": "model/gltf-binary", "wasm": "application/wasm",
        "json": "application/json", "woff2": "font/woff2", "txt": "text/plain"
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "scene", url.scheme == "avatar-local",
              url.user == nil, url.password == nil, url.port == nil,
              task.request.httpMethod == "GET" || task.request.httpMethod == "HEAD" else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        // Ignore cache-version queries, including John's versioned point cloud.
        let path = url.path == "/" ? "index.html" : url.path
        let file = root.appendingPathComponent(path).standardizedFileURL.resolvingSymlinksInPath()
        let found = file.path.hasPrefix(root.path + "/")
        let data = found ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
        let headers = ["Content-Type": Self.media[file.pathExtension] ?? "application/octet-stream",
                       "Content-Length": String(data?.count ?? 0), "Access-Control-Allow-Origin": "*",
                       "X-Content-Type-Options": "nosniff"]
        guard let response = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200,
            httpVersion: "HTTP/1.1", headerFields: headers) else {
            task.didFailWithError(URLError(.badServerResponse))
            return
        }
        task.didReceive(response)
        if task.request.httpMethod == "GET", let data { task.didReceive(data) }
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

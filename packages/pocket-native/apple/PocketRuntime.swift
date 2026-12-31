import Foundation

// Confine the model and its tokenizer to a single worker. A late callback
// from a closed view cannot continue a newer view's answer.
final class PocketRuntime: @unchecked Sendable {
    private let queue = DispatchQueue(label: "computer.ci.pocket", qos: .userInitiated)
    private var session = ""
    private var turn = -1
    private var handle: UnsafeMutableRawPointer?
    private let path: String

    init(path: String) { self.path = path }
    deinit { if let handle { pocket_close(handle) } }

    struct Response: Sendable {
        let data: Data
        let done: Bool
        init(_ data: Data = Data(), done: Bool = false) { self.data = data; self.done = done }
    }
    enum Failure: Error { case unavailable, stale, decode }
    func exchange(_ op: String, session owner: String, turn number: Int = -1,
                  system: String = "", question: String = "") async throws -> Response {
        try await withCheckedThrowingContinuation { continuation in
            queue.async { [self] in
                do {
                    let res = try perform(op, owner, number, system, question)
                    continuation.resume(returning: res)
                } catch { continuation.resume(throwing: error) }
            }
        }
    }
    private func perform(_ op: String, _ owner: String, _ number: Int,
                         _ system: String, _ question: String) throws -> Response {
        guard !owner.isEmpty && owner.utf8.count <= 64 else { throw Failure.stale }
        if op == "warm" {
            if session != owner, let handle { pocket_reset(handle) }
            session = owner
            turn = -1
            if handle == nil { handle = pocket_open(path, 1) }
            guard handle != nil else { throw Failure.unavailable }
            return Response()
        }
        guard session == owner, let ctx = handle else { throw Failure.stale }
        switch op {
        case "close":
            pocket_close(ctx)
            handle = nil
            session = ""
            turn = -1
        case "reset":
            pocket_reset(ctx)
            turn = -1
        case "begin":
            turn = -1
            guard number >= 0, !system.utf8.contains(0), !question.utf8.contains(0),
                  system.utf8.count <= 4096, question.utf8.count <= 4096,
                  pocket_begin(ctx, system, question, 64) == 0 else { throw Failure.decode }
            turn = number
        case "next":
            guard number >= 0 && number == turn else { throw Failure.stale }
            var buffer = [CChar](repeating: 0, count: 4096)
            var data = Data()
            for _ in 0..<4 {
                let count = pocket_next(ctx, &buffer, 4096)
                if count < 0 { turn = -1; throw Failure.decode }
                if count == 0 { turn = -1; return Response(data, done: true) }
                buffer.withUnsafeBytes { data.append(contentsOf: $0.prefix(Int(count))) }
            }
            return Response(data)
        default: throw Failure.stale
        }
        return Response()
    }
}

#if POCKET_SPEECH
extension PocketRuntime {
    private static let speechQueue = DispatchQueue(label: "computer.ci.offlineSpeech", qos: .userInitiated)
    static func speech(_ text: String, voice: Int) async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            speechQueue.async {
                var raw: UnsafeMutablePointer<Int16>?
                var count: Int32 = 0
                var rate: Int32 = 0
                guard !text.isEmpty, text.utf8.count <= 1024, !text.utf8.contains(0),
                      pocket_speak(text, voice == 1 ? 1 : 0, &raw, &count, &rate) == 0,
                      let raw else {
                    continuation.resume(throwing: Failure.decode)
                    return
                }
                defer { pocket_speech_free(raw) }
                guard rate == 16000, count > 0, count <= rate * 60 else {
                    continuation.resume(throwing: Failure.decode)
                    return
                }
                continuation.resume(returning: Data(bytes: raw, count: Int(count) * 2))
            }
        }
    }
}
#endif

#if os(iOS)
import WebKit

@MainActor
final class PocketPage: NSObject, WKScriptMessageHandlerWithReply {
    private let runtime: PocketRuntime
    init(_ path: String) { runtime = PocketRuntime(path: path) }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == "capacitor", origin.host == "localhost",
              let body = message.body as? [String: Any], let op = body["op"] as? String,
              let session = body["session"] as? String else { replyHandler(nil, "Unavailable"); return }
        let number = body["turn"] as? Int ?? -1
        let question = body["question"] as? String ?? ""
        let system = body["system"] as? String ?? ""
        Task {
            do {
                #if POCKET_SPEECH
                if op == "speech" {
                    let data = try await PocketRuntime.speech(question, voice: number)
                    replyHandler(["data": data.base64EncodedString(), "done": true], nil)
                    return
                }
                #endif
                let result = try await runtime.exchange(op, session: session, turn: number, system: system, question: question)
                replyHandler(["data": result.data.base64EncodedString(), "done": result.done], nil)
            } catch { replyHandler(nil, "Local model unavailable") }
        }
    }
}
#endif

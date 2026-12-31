import Foundation
import SwiftUI
#if POCKET_NATIVE
import AVFoundation
#endif

/// One delegate per request. No cookies, disk caching or redirects to other hosts.
private final class JuneStream: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    typealias Rows = AsyncThrowingStream<Data, Error>
    private let source: Rows.Continuation
    private var buffer = Data()
    private var received = 0
    private init(_ source: Rows.Continuation) { self.source = source }
    static func lines(_ request: URLRequest) -> Rows {
        Rows { source in
            let config = URLSessionConfiguration.ephemeral
            config.httpShouldSetCookies = false
            config.urlCache = nil
            config.timeoutIntervalForRequest = 20
            config.timeoutIntervalForResource = 40
            let session = URLSession(configuration: config, delegate: JuneStream(source), delegateQueue: nil)
            let task = session.dataTask(with: request)
            source.onTermination = { _ in session.invalidateAndCancel() }
            task.resume()
        }
    }
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) { completionHandler(nil) }
    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        if (response as? HTTPURLResponse)?.statusCode == 200 && response.mimeType == "application/x-ndjson" {
            completionHandler(.allow)
        } else {
            source.finish(throwing: URLError(.badServerResponse))
            completionHandler(.cancel)
        }
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        received += data.count
        guard received < 5_000_000 else {
            source.finish(throwing: URLError(.dataLengthExceedsMaximum))
            return
        }
        buffer.append(data)
        while let i = buffer.firstIndex(of: 10) {
            let line = buffer.prefix(upTo: i)
            if !line.isEmpty { source.yield(Data(line)) }
            buffer.removeSubrange(...i)
        }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        defer { session.finishTasksAndInvalidate() }
        if let error {
            source.finish(throwing: error)
        } else if !buffer.isEmpty {
            source.finish(throwing: URLError(.cannotParseResponse))
        } else {
            source.finish()
        }
    }
}
private struct JuneLine: Decodable {
    struct Route: Decodable {
        let reported: String
        let served: String
        let id: String
        let status: Int
    }
    struct Speech: Decodable {
        let rate: Int
        let pcm: Data
    }
    let route: Route?
    let ready, done: Bool?
    let query, text, error, safety: String?
    let speech: Speech?
    let elapsed: Int?
}
@MainActor final class JuneVoice: ObservableObject {
    enum Phase { case offline, connecting, idle, requesting, listening, thinking, speaking }
    @Published private(set) var phase = Phase.offline
    @Published var caption = "Connect a private voice gateway to speak with June."
    @Published var question = ""
    @Published var host = ""
    @Published var access = ""
    @Published var showSettings = false
    private(set) var audio = JuneAudio()
    private var id = UUID()
    private var current = UUID()
    private var job: Task<Void, Never>?
    private var timer: Task<Void, Never>?
    private var pending = 0
    private var complete = false
    var level: Float { phase == .speaking ? audio.level : 0 }
    var enabled: Bool { phase != .offline && phase != .connecting }
    init() {
        #if targetEnvironment(simulator)
            host = "http://127.0.0.1:5199"
        #endif
    }
    private func request(_ body: [String: Any]) throws -> URLRequest {
        let local: Bool
        #if targetEnvironment(simulator)
            local = host == "http://127.0.0.1:5199"
        #else
            local = false
        #endif
        guard let url = URL(string: host), url.host != nil, url.user == nil, url.password == nil,
            url.query == nil, url.fragment == nil, ["", "/"].contains(url.path),
            local || (url.scheme == "https" && (32...128).contains(access.utf8.count))
        else { throw URLError(.badURL) }
        var req = URLRequest(url: url.appendingPathComponent("api/room/turn"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("1", forHTTPHeaderField: "X-Companion-Room")
        if !local { req.setValue("Bearer " + access, forHTTPHeaderField: "Authorization") }
        req.httpBody = try JSONSerialization.data(
            withJSONObject: body.merging(["session": id.uuidString.lowercased()]) { $1 })
        return req
    }
    #if POCKET_NATIVE
    @Published private(set) var local = false
    @Published var draft = ""
    private var pocket: PocketRuntime?
    private var synth: AVSpeechSynthesizer?
    private var sequence = 0

    func localChat() {
        close()
        guard let path = Bundle.main.path(forResource: "model", ofType: "gguf", inDirectory: "PocketPack")
        else { caption = "The local model is missing."; return }
        local = true
        id = UUID()
        let session = id.uuidString
        let turn = UUID()
        current = turn
        phase = .connecting
        caption = "Loading Pocket on this device…"
        let model = PocketRuntime(path: path)
        pocket = model
        job = Task {
            do {
                _ = try await model.exchange("warm", session: session)
                guard self.current == turn else { return }
                self.caption = "Ask about this room. Your text stays on this device."
                self.phase = .idle
            } catch {
                guard self.current == turn else { return }
                self.close()
                self.caption = "Couldn’t load Pocket on this device."
            }
        }
    }

    func askLocal() {
        let line = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let pocket, local, phase == .idle, !line.isEmpty, line.utf8.count <= 1024 else { return }
        draft = ""
        question = line
        phase = .thinking
        let turn = UUID()
        current = turn
        sequence += 1
        let number = sequence
        let session = id.uuidString
        caption = "Thinking…"
        complete = false
        pending = 0
        job = Task { [weak self] in
            guard let self else { return }
            do {
                let guide = "You are June, an AI museum guide. Give one short answer. Use these facts when relevant. A floppy disk stored documents and programs. Its magnetic disk had a square plastic case. Punched cards encoded data as holes. Magnetic tape reads data in sequence."
                _ = try await pocket.exchange("begin", session: session, turn: number, system: guide, question: line)
                var bytes = Data()
                while self.current == turn && !Task.isCancelled {
                    let next = try await pocket.exchange("next", session: session, turn: number)
                    guard self.current == turn else { return }
                    bytes.append(next.data)
                    if let partial = String(data: bytes, encoding: .utf8), !partial.isEmpty { self.caption = partial }
                    if next.done { break }
                }
                guard self.current == turn, !Task.isCancelled else { return }
                guard let text = String(data: bytes, encoding: .utf8), !text.isEmpty else {
                    throw PocketRuntime.Failure.decode
                }
                #if POCKET_SPEECH
                do {
                    let data = try await PocketRuntime.speech(text, voice: 0)
                    guard self.current == turn else { return }
                    try self.audio.play(data, rate: 16_000, onStart: { [weak self] _ in
                        guard let self, self.current == turn else { return }
                        self.phase = .speaking
                    }, onEnd: { [weak self] in
                        guard let self, self.current == turn else { return }
                        self.phase = .idle
                    })
                } catch {
                    if self.current == turn { self.readLocal(text, turn: turn) }
                }
                #else
                self.readLocal(text, turn: turn)
                #endif
            } catch {
                guard self.current == turn else { return }
                self.caption = "No local answer. Try a shorter question."
                self.phase = .idle
            }
        }
    }

    // Feed the same PCM queue that animates June in the gateway mode.
    private func readLocal(_ text: String, turn: UUID) {
        if synth == nil { synth = AVSpeechSynthesizer() }
        let utterance = AVSpeechUtterance(string: text)
        guard let synth, let voice = AVSpeechSynthesisVoice(language: "en-US") else { phase = .idle; return }
        utterance.voice = voice
        timer = Task {
            try? await Task.sleep(nanoseconds: 8_000_000_000)
            guard !Task.isCancelled, current == turn, phase == .thinking else { return }
            cancel() // Captions remain usable when no local voice is installed.
        }
        synth.write(utterance) { [weak self] buffer in
            guard let pcm = buffer as? AVAudioPCMBuffer else { return }
            let finished = pcm.frameLength == 0
            let bytes = Self.convertPocket(pcm)
            Task { @MainActor in
                guard let self, self.current == turn else { return }
                if finished {
                    self.complete = true
                    self.settle()
                    return
                }
                guard !bytes.isEmpty else { return }
                do {
                    self.pending += 1
                    try self.audio.play(bytes, rate: 24_000, onStart: { [weak self] _ in
                        guard let self, self.current == turn else { return }
                        self.phase = .speaking
                    }, onEnd: { [weak self] in
                        guard let self, self.current == turn else { return }
                        self.pending -= 1
                        self.settle()
                    })
                } catch { self.cancel() }
            }
        }
    }

    nonisolated private static func convertPocket(_ pcm: AVAudioPCMBuffer) -> Data {
        let n = Int(pcm.frameLength)
        let rate = pcm.format.sampleRate
        guard rate > 0, n > 0, let samples = pcm.floatChannelData?[0] else { return Data() }
        let count = Int((Double(n) * 24_000 / rate).rounded())
        var result = Data(capacity: count * 2)
        for i in 0..<count {
            let position = Double(i) * rate / 24_000
            let a = min(Int(position), n-1)
            let sample = samples[a] + Float(position - Double(a)) * (samples[min(n-1,a+1)] - samples[a])
            var v = Int16(max(-1, min(1, sample)) * 32767).littleEndian
            withUnsafeBytes(of: &v) { result.append(contentsOf: $0) }
        }
        return result
    }
    #endif

    func connect() {
        cancel()
        id = UUID()
        phase = .connecting
        caption = "Warming up speech and Qwen4…"
        submit(["prepare": true], prepare: true)
    }
    func cancel() {
        #if POCKET_NATIVE
        synth?.stopSpeaking(at: .immediate)
        #endif
        current = UUID()
        job?.cancel()
        job = nil
        timer?.cancel()
        timer = nil
        audio.interrupt()
        pending = 0
        complete = false
        phase = enabled ? .idle : .offline
    }
    func close() {
        cancel()
        #if POCKET_NATIVE
        local = false
        draft = ""
        synth = nil
        pocket = nil
        #endif
        audio.close()
        phase = .offline
        access = ""
        question = ""
        caption = "Voice disconnected"
    }
    func toggleMic() {
        if phase == .listening {
            timer?.cancel()
            do { try send(audio.finishMic()) } catch {
                cancel()
                caption = "No speech recorded. Tap Talk and try again."
            }
            return
        }
        guard phase == .idle else {
            cancel()
            caption = "Stopped"
            return
        }
        phase = .requesting
        caption = "Starting microphone…"
        job = Task { [weak self] in
            guard let self else { return }
            do {
                try await audio.beginMic()
                try Task.checkCancellation()
                phase = .listening
                caption = "Listening · Tap Send when you finish"
                timer = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(15))
                    if !Task.isCancelled, self?.phase == .listening { self?.toggleMic() }
                }
            } catch {
                if !Task.isCancelled {
                    cancel()
                    caption = error.localizedDescription
                }
            }
        }
    }
    private func send(_ samples: Data) throws {
        guard (8000...480000).contains(samples.count) else { throw URLError(.zeroByteResource) }
        question = ""
        phase = .thinking
        caption = "Listening back…"
        submit(["pcm": samples.base64EncodedString()], prepare: false)
    }
    private func settle() {
        if complete && pending == 0 { phase = .idle }
    }
    private func submit(_ body: [String: Any], prepare: Bool) {
        let turn = UUID()
        current = turn
        complete = false
        pending = 0
        job = Task { [weak self] in
            guard let self else { return }
            do {
                try audio.prepare()
                var verified = false
                var finished = false
                var chunks = 0
                var full = ""
                let stream = JuneStream.lines(try request(body))
                for try await row in stream {
                    guard current == turn, !Task.isCancelled else { return }
                    let event = try JSONDecoder().decode(JuneLine.self, from: row)
                    guard event.error == nil, !finished else { throw URLError(.badServerResponse) }
                    if prepare {
                        guard event.ready == true else { throw URLError(.badServerResponse) }
                        finished = true
                    } else if let safety = event.safety {
                        guard !verified, event.done == true, event.route == nil, event.speech == nil,
                            !safety.isEmpty else { throw URLError(.badServerResponse) }
                        caption = safety
                        finished = true
                    } else if let q = event.query {
                        question = q
                        caption = "Thinking…"
                    } else if let route = event.route {
                        guard !verified, route.status == 200, route.served == "beta-max",
                            route.reported == "qwen4:35b-a3b", !route.id.isEmpty
                        else { throw URLError(.badServerResponse) }
                        verified = true
                    } else if let speech = event.speech, let words = event.text {
                        guard verified, speech.rate == 24000, !speech.pcm.isEmpty, chunks < 20 else {
                            throw URLError(.badServerResponse)
                        }
                        full += (full.isEmpty ? "" : " ") + words
                        let text = full
                        let piece = chunks
                        chunks += 1
                        pending += 1
                        try audio.play(
                            speech.pcm, rate: speech.rate,
                            onStart: { [weak self] start in
                                guard let self, self.current == turn else { return }
                                self.phase = .speaking
                                self.caption = text
                                #if targetEnvironment(simulator)
                                    self.record(
                                        "reply", start: start, pcm: speech.pcm, rate: speech.rate, index: piece,
                                        text: words)
                                #endif
                            },
                            onEnd: { [weak self] in
                                guard let self, self.current == turn else { return }
                                self.pending -= 1
                                self.settle()
                            })
                    } else if event.done == true && verified && chunks > 0 {
                        finished = true
                    } else {
                        throw URLError(.badServerResponse)
                    }
                    #if targetEnvironment(simulator)
                        if demo != nil {
                            if let q = event.query {
                                trace(["event": "asr", "text": q, "ms": event.elapsed ?? -1])
                            }
                            if let r = event.route {
                                trace([
                                    "event": "route", "served": r.served, "model": r.reported, "id": r.id,
                                    "ms": event.elapsed ?? -1,
                                ])
                            }
                            if event.speech != nil { trace(["event": "speech", "ms": event.elapsed ?? -1]) }
                        }
                    #endif
                }
                guard current == turn, !Task.isCancelled else { return }
                guard finished else { throw URLError(.cannotParseResponse) }
                if prepare { caption = "Connected · Tap Talk to begin" }
                complete = true
                settle()
            } catch {
                guard current == turn, !Task.isCancelled else { return }
                #if targetEnvironment(simulator)
                    if demo != nil { trace(["event": "error", "code": (error as NSError).code]) }
                #endif
                cancel()
                if prepare { phase = .offline }
                caption =
                    prepare ? "Couldn’t connect. Check the private gateway." : "No verified reply. Try again."
            }
        }
    }

    #if targetEnvironment(simulator)
        private var demo: URL?
        private var number = -1
        private var log: [[String: Any]] = []
        private var waves: [String: Data] = [:]
        private var visitorDone = false
        private func trace(_ data: [String: Any]) {
            log.append(data.merging(["turn": number, "at": Date().timeIntervalSince1970]) { $1 })
        }
        private func record(_ role: String, start: Double, pcm: Data, rate: Int, index: Int, text: String) {
            guard demo != nil else { return }
            let filename = "t\(number)-\(role)-\(index).pcm"
            waves[filename] = pcm
            trace(["event": role, "file": filename, "start": start, "rate": rate, "text": text])
        }
        func replay(_ story: String, move: @escaping (Int) -> Void) async {
            guard ["sales", "marketing"].contains(story) else { return }
            let folder = URL.documentsDirectory.appendingPathComponent("JuneQA")
            demo = folder
            defer {
                do {
                    for (file, pcm) in waves {
                        try pcm.write(to: folder.appendingPathComponent(file), options: .atomic)
                    }
                    try JSONSerialization.data(withJSONObject: log).write(
                        to: folder.appendingPathComponent("trace.json"), options: .atomic)
                    NSLog("ROOM_REPLAY_END %@", story)
                } catch { NSLog("ROOM_EXPORT_FAILED") }
                waves.removeAll()
                log.removeAll()
                demo = nil
            }
            do {
                connect()
                for _ in 0..<350 where phase == .connecting { try await Task.sleep(for: .milliseconds(100)) }
                guard phase == .idle else { throw URLError(.cannotConnectToHost) }
                trace(["event": "prepared"])
                NSLog("ROOM_REPLAY_READY %@", story)
                if CommandLine.arguments.contains("--june-wait") {
                    // Slow hosts may take several seconds to open the video sink.
                    let start = folder.appendingPathComponent("start")
                    for _ in 0..<450 where !FileManager.default.fileExists(atPath: start.path) {
                        try await Task.sleep(for: .milliseconds(100))
                    }
                    guard FileManager.default.fileExists(atPath: start.path) else { throw URLError(.timedOut) }
                    try await Task.sleep(for: .milliseconds(950))
                } else {
                    try await Task.sleep(for: .seconds(3))
                }
                let base = story == "sales" ? 0 : 2
                for i in 0...1 {
                    try Task.checkCancellation()
                    number = i
                    let visitor = try Data(contentsOf: folder.appendingPathComponent("\(base+i).pcm"))
                    question = ""
                    caption = "Listening to your recording…"
                    phase = .thinking
                    visitorDone = false
                    move(i)
                    try audio.play(
                        visitor, rate: 16000,
                        onStart: { [weak self] start in
                            self?.record("visitor", start: start, pcm: visitor, rate: 16000, index: 0, text: "")
                        }, onEnd: { [weak self] in self?.visitorDone = true })
                    for _ in 0..<1500 where !visitorDone { try await Task.sleep(for: .milliseconds(8)) }
                    guard visitorDone else { throw URLError(.timedOut) }
                    trace(["event": "send"])
                    try send(visitor)
                    for _ in 0..<650 where phase != .idle { try await Task.sleep(for: .milliseconds(60)) }
                    guard phase == .idle, complete else { throw URLError(.timedOut) }
                    trace(["event": "done"])
                    try await Task.sleep(for: .milliseconds(1100))
                }
                trace(["event": "finished"])
            } catch {
                trace(["event": "failed", "code": (error as NSError).code])
                cancel()
            }
        }
    #endif
}

struct JuneVoicePanel: View {
    @ObservedObject var voice: JuneVoice
    private var control: String {
        switch voice.phase {
        case .idle: return "Talk"
        case .listening: return "Send"
        case .connecting, .requesting: return "Cancel"
        default: return "Stop"
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 15) {
            HStack {
                Label("Talk to June", systemImage: "waveform").font(.title2)
                Spacer()
                Button {
                    voice.close()
                    voice.showSettings.toggle()
                } label: {
                    Image(systemName: voice.showSettings ? "chevron.backward" : "gearshape")
                }.accessibilityLabel("Voice gateway settings")
            }
            if voice.showSettings {
                Text(
                    "Use your private HTTPS voice gateway and its room pass. Keep Hub credentials on the server."
                )
                TextField("Gateway address", text: $voice.host).textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField("Room pass", text: $voice.access)
                Button("Connect") {
                    voice.showSettings = false
                    voice.connect()
                }
            } else {
                // The web app says the same above its message box.
                Text("You are talking to an AI, not a person. It can be wrong.").font(.callout)
                // No list of phrases is at work here, so the numbers are always in sight.
                Text(
                    "In danger? Call 911, 999 or 112. Thinking of suicide? In the US and Canada, call or text 988. Elsewhere, findahelpline.com."
                ).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if !voice.question.isEmpty { Text(voice.question).foregroundStyle(.secondary).lineLimit(4) }
                Text(voice.caption).font(.headline).lineLimit(8).fixedSize(horizontal: false, vertical: true)
                if voice.phase == .offline {
                    #if POCKET_NATIVE
                    Button("Pocket · on this device") { voice.localChat() }
                    #endif
                    Text("Voice goes to your speech gateway. Qwen4 receives the transcript.").font(.callout)
                    Button("Connect voice") {
                        if voice.host.isEmpty { voice.showSettings = true } else { voice.connect() }
                    }
                } else {
                    #if POCKET_NATIVE
                    if voice.local {
                        TextField("Ask June", text: $voice.draft).onSubmit { voice.askLocal() }
                        HStack {
                            if voice.phase == .idle {
                                Button("Ask") { voice.askLocal() }
                                    .disabled(voice.draft.isEmpty || voice.draft.utf8.count > 1024)
                            } else if voice.enabled {
                                Button("Stop") { voice.cancel() }
                            }
                            Button("Close") { voice.close() }
                            Text("Pocket · offline").font(.caption)
                        }
                    }
                    #endif
                    HStack {
                        #if POCKET_NATIVE
                        if !voice.local { gatewayControls }
                        #else
                        gatewayControls
                        #endif
                    }
                }
            }
        }.frame(width: 366, alignment: .leading).padding(24).glassBackgroundEffect()
    }

    @ViewBuilder private var gatewayControls: some View {
                        Button {
                            voice.toggleMic()
                        } label: {
                            Label(
                                control,
                                systemImage: control == "Talk"
                                    ? "mic" : control == "Send" ? "arrow.up" : "stop.fill")
                        }.tint(.mint)
                        if voice.enabled {
                            Button {
                                voice.close()
                            } label: {
                                Image(systemName: "power")
                            }.accessibilityLabel("Disconnect voice")
                            Text("Qwen4 · beta-max").font(.caption)
                        }
    }
}

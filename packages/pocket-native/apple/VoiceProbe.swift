import Foundation

@main enum VoiceProbe {
 static func main() async throws {
  guard CommandLine.arguments.count == 2 else { throw PocketRuntime.Failure.unavailable }
  setbuf(stdout,nil)
  let now = { ProcessInfo.processInfo.systemUptime }
  let start = now()
  let runtime = PocketRuntime(path:CommandLine.arguments[1])
  let token = UUID().uuidString
  _ = try await runtime.exchange("warm",session:token)
  let openTime = Int((now()-start)*1000)
  for (turn,q) in ["What was a floppy disk used for?", "What did it look like?"].enumerated() {
   let t = now()
   _ = try await runtime.exchange("begin", session:token, turn:turn, system:"You are June. Reply in ten words using these facts. A floppy disk stored programs and documents. It was square with a metal shutter.",question:q)
   var data=Data()
   var first=0
   while true {
    let r = try await runtime.exchange("next",session:token,turn:turn)
    if data.isEmpty { first=Int((now()-t)*1000) }
    data.append(r.data)
    if r.done { break }
   }
   let answer = String(decoding:data,as:UTF8.self)
   let ready=now()
   let wav=try await PocketRuntime.speech(answer, voice: turn)
   let pcm=now()
   guard let offset = wav.withUnsafeBytes({ $0.bindMemory(to: Int16.self).firstIndex(where: { abs(Int($0)) > 128 }) }) else {
    throw PocketRuntime.Failure.decode
   }
   let onset=(pcm-(turn == 0 ? start : t))*1000+Double(offset)/16
   let result:[String:Any]=["turn":turn+1,"openMs":openTime,"firstChunkMs":first,"completeTextMs":Int((ready-t)*1000),"ttsMs":Int((pcm-ready)*1000),"firstNonSilentMs":Int(onset),"samples":wav.count/2,"answer":answer]
   print(String(data:try JSONSerialization.data(withJSONObject:result, options:[.sortedKeys]),encoding:.utf8)!)
  }
  _ = try await runtime.exchange("close",session:token)
 }
}

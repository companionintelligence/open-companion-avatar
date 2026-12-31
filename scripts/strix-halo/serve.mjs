// Private single-user Strix Halo presenter. Run on the same host as the models.
import { readFileSync, lstatSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { once } from 'node:events'
import { WebSocketServer } from 'ws'
import { rendererBridge } from './bridge.mjs'
import { supervisedRenderer } from './resident.mjs'
import { attach, persona, june } from './session.mjs'
import { prepareVoice, waitForVoice } from './startup.mjs'
import { poolModel } from './pool.mjs'
import { localModel } from './qwen.mjs'
import { run } from '../live-presenter/host.mjs'
import { museumSpeech } from '../rooms/speechPool.mjs'
import { startWorker } from '../live-stories/speechWorkers.mjs'
import { timedSpeech } from '../live-stories/timedSpeech.mjs'
import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'

process.umask(0o077)
const env = process.env
const port = Number(env.HALO_PORT || 54747)
const host = '127.0.0.1:' + port
const origin = 'http://' + host
const cpu = readFileSync('/proc/cpuinfo', 'utf8').match(/^model name\s*:\s*(.+)$/m)?.[1] ?? ''
if (!/AMD RYZEN AI MAX/i.test(cpu)) throw Error('Expected a Strix Halo APU on Linux')
if (!env.AVATAR_MUSEUM_SPEECH_SOCKET && !env.AVATAR_TTS_PYTHON)
  throw Error('Configure a Kokoro worker or an owner-only speech socket')
const inference = env.HALO_HUB_SOCKET ? 'pool' : 'dedicated'
if (inference === 'pool' && (!env.HALO_LISTEN_SOCKET || env.HALO_OLLAMA_SOCKET || env.HALO_OLLAMA_PORT))
  throw Error('Hub mode requires a private listener and no dedicated Ollama settings')
const hubWarmup = env.HALO_HUB_WARMUP
if (hubWarmup && (!env.HALO_HUB_SOCKET || !['june', 'sasha'].includes(hubWarmup)))
  throw Error('Hub warmup requires a private broker and a known presenter')
const llm = env.HALO_HUB_SOCKET
  ? poolModel({ socketPath: env.HALO_HUB_SOCKET, report })
  : localModel({ socketPath: env.HALO_OLLAMA_SOCKET, port: Number(env.HALO_OLLAMA_PORT || 11434) })
const asr = startWorker('asr', () => process.exit(1), process.env, true)
const tts = env.AVATAR_MUSEUM_SPEECH_SOCKET
  ? museumSpeech()
  : startWorker('tts', () => process.exit(1), process.env, true)

async function recognize(bytes, signal) {
  const result = await asr.call({ pcm: bytes.toString('base64'), retry_silence: true }, signal)
  return result.no_speech === true ? null : result.text
}
async function synthesize(text, signal) {
  return timedSpeech(await tts.call({ text, voice: 'bf_emma' }, signal))
}
function report(metrics) {
  if (env.HALO_METRICS === '1') console.log(JSON.stringify(metrics))
}
let listener, renderer
function shutdown() {
  // Calling close unlinks the Unix socket. Existing upgraded clients exit with this process.
  listener?.close()
  renderer?.close()
  process.exit(0)
}
async function start() {
  if (env.HALO_RESIDENT === '1' && (!env.HALO_LISTEN_SOCKET || !env.HALO_RENDERER))
    throw Error('Resident mode requires an owner-only socket and renderer')
  const deadline = AbortSignal.timeout(60000)
  // Start model imports alongside the independent speech processes. Voice
  // readiness still gates every WebSocket connection, even on a cache hit.
  const resident = env.HALO_RESIDENT === '1'
  if (resident) renderer = supervisedRenderer(env.HALO_RENDERER, report)
  // One opt-in, non-personal readiness check. Overlap it with ASR and
  // Kokoro startup, and never queue a real visitor behind a model load.
  const voice = prepareVoice({
    llm, asr, tts, synthesize, urgentReply,
    warmup: hubWarmup ? () => llm.warmup(hubWarmup === 'june' ? june : persona, deadline) : undefined
  }, deadline).then((profile) => {
    if (!resident) renderer = rendererBridge()
    return profile
  })
  // The private system prompt contains no visitor history. Pre-fill just
  // that prefix while the renderer loads. Never hold the mic for this hint.
  if (resident && env.HALO_OLLAMA_SOCKET)
    void llm.prime(persona, AbortSignal.timeout(3000)).then(
      () => report({ prefix: 'ready' }),
      () => report({ prefix: 'skipped' })
    )
  const prefetch = env.HALO_PAGE_OVERLAP === '1'
  if (!prefetch) await voice
  const wss = new WebSocketServer({
    noServer: true,
    verifyClient: waitForVoice(voice),
    maxPayload: 640000,
    perMessageDeflate: false
  })
  wss.on('connection', (ws) => {
    if (wss.clients.size > 1) return ws.close(1013, 'Studio in use')
    attach(ws, { inference, recognize, synthesize, answer: llm.answer, report, renderer })
  })
  const socket = env.HALO_LISTEN_SOCKET
  if (socket) {
    const dir = lstatSync(dirname(socket))
    if (!isAbsolute(socket) || !dir.isDirectory() || dir.uid !== process.getuid() || dir.mode & 0o077)
      throw Error('Expected a private directory for the SSH socket')
  }
  const server = run({
    port,
    host,
    origin,
    wss,
    inference,
    recognition: 'private-worker',
    strixHalo: true,
    neural: Boolean(env.HALO_RENDERER),
    socket
  })
  listener = server
  const url = origin + '/?presenter=sasha&latency=' + (env.HALO_RENDERER ? 'balanced' : 'voice')
  const serving = once(server, 'listening').then(() => {
    if (prefetch) console.log('HALO_PAGE ' + url)
  })
  const [profile] = await Promise.all([voice, serving])
  report({ cpu, ...profile })
  console.log(url)
}
for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(name, shutdown)
// Optional lifetime tied to the launcher. Close only our own workers.
if (env.HALO_STDIN === '1') {
  process.stdin.on('end', shutdown)
  process.stdin.resume()
}
start().catch((error) => {
  listener?.close()
  renderer?.close()
  console.error('Check Qwen4, speech workers and presenter build.', error.message)
  process.exit(1)
})

// Private single-user Strix Halo presenter. Run on the same host as the models.
import { readFileSync, lstatSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { once } from 'node:events'
import { rendererBridge } from './bridge.mjs'
import { supervisedRenderer } from './resident.mjs'
import { prepareVoice, waitForVoice } from './startup.mjs'
import { poolModel } from './pool.mjs'
import { localModel } from './qwen.mjs'
import { museumSpeech } from '../rooms/speechPool.mjs'
import { startWorker } from '../live-stories/speechWorkers.mjs'
import { timedSpeech } from '../live-stories/timedSpeech.mjs'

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
const pocket = env.HALO_POCKET === '1' && !env.AVATAR_MUSEUM_SPEECH_SOCKET &&
  Boolean(env.AVATAR_TTS_PYTHON) && isAbsolute(env.AVATAR_JUNE_ONNX_DIR || '')
const hubWarmup = env.HALO_HUB_WARMUP
// Reject invalid configuration before launching workers or touching the broker.
// Keep the heavier session import concurrent with local speech startup.
const enabled = pocket ? ['june', 'sasha', 'mara', 'leo'] : ['june', 'sasha']
if (hubWarmup && (inference !== 'pool' || !enabled.includes(hubWarmup)))
  throw Error('Hub warmup requires a private broker and an enabled presenter')
const llm = env.HALO_HUB_SOCKET
  ? poolModel({ socketPath: env.HALO_HUB_SOCKET, report })
  : localModel({ socketPath: env.HALO_OLLAMA_SOCKET, port: Number(env.HALO_OLLAMA_PORT || 11434) })
// performance.now() is relative to Node process start, including module
// loading. Keep startup metrics separate from per-turn audio latency.
const startup = {}
function mark(stage) {
  startup[stage] = Math.round(performance.now())
}
mark('workersStartMs')
const asr = startWorker('asr', () => process.exit(1), process.env, true)
const tts = env.AVATAR_MUSEUM_SPEECH_SOCKET
  ? museumSpeech()
  : startWorker('tts', () => process.exit(1), process.env, true)

async function recognize(bytes, signal) {
  const result = await asr.call({ pcm: bytes.toString('base64'), retry_silence: true }, signal)
  return result.no_speech === true ? null : result.text
}
async function synthesize(text, signal, voice = 'bf_emma') {
  return timedSpeech(await tts.call({ text, voice }, signal))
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
  const session = import('./session.mjs')
  const safety = import('../../packages/core/src/services/llm/config/urgentReply.ts')
  const voice = prepareVoice({
    llm, asr, tts, synthesize, mark,
    overlapCatalog: inference === 'pool',
    urgentReply: async text => (await safety).urgentReply(text),
    warmup: hubWarmup ? async () => {
      const { warmupPresenter } = await session
      await warmupPresenter(llm, hubWarmup, { inference, pocket }, deadline)
    } : undefined
  }, deadline).then((profile) => {
    if (!resident) renderer = rendererBridge()
    return profile
  })
  // The private system prompt contains no visitor history. Pre-fill just
  // that prefix while the renderer loads. Never hold the mic for this hint.
  if (resident && env.HALO_OLLAMA_SOCKET)
    void session.then(({ persona }) => llm.prime(persona, AbortSignal.timeout(3000))).then(
      () => report({ prefix: 'ready' }),
      () => report({ prefix: 'skipped' })
    )
  const [profile, url] = await Promise.all([voice, listen(session, voice)])
  mark('serverReadyMs')
  report({ cpu, ...profile, startup })
  console.log(url)
}

async function listen(session, voice) {
  // Do not make a cold recognizer wait behind the web module graph.
  const [{ WebSocketServer }, { run }, { attach }] = await Promise.all([
    import('ws'), import('../live-presenter/host.mjs'), session
  ])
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
    attach(ws, { pocket, inference, recognize, synthesize, answer: llm.answer, report, renderer })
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
  await once(server, 'listening')
  mark('listeningMs')
  if (prefetch) console.log('HALO_PAGE ' + url)
  return url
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

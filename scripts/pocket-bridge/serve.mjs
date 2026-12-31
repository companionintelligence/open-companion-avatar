// Private single-operator bridge. Start it explicitly before either client.
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline'
import { readFile, stat } from 'node:fs/promises'
import { cast, start } from './host.mjs'
import { localSpeech } from './speech.mjs'
import { macSpeechWorker } from './speech-worker.mjs'
import { connectPool } from './pool.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mirror: { type: 'string' },
    character: { type: 'string', default: 'mara' },
    port: { type: 'string', default: '61773' },
    'native-library': { type: 'string' },
    'native-pack': { type: 'string' },
    'mac-speech': { type: 'string' },
    'pool-port': { type: 'string' }
  }
})
const validPort = (p) => /^\d{1,5}$/.test(p) && +p >= 1 && +p <= 65535
const pool = values['pool-port']
const library = values['native-library']
const pack = values['native-pack']
const native = library !== undefined || pack !== undefined ? { library, pack } : undefined
if (native && (pool || !library || !pack))
  throw Error('Use --native-library PATH and --native-pack DIR together for local chat only.')
const speechPath = values['mac-speech']
if (speechPath !== undefined && (!speechPath || pool || process.platform !== 'darwin'))
  throw Error('Use --mac-speech PATH only for local chat on macOS.')
if (
  !values.mirror ||
  !validPort(values.port) ||
  (pool === undefined
    ? positionals.length > 0
    : !validPort(pool) || !positionals.length || !['mara', 'leo'].includes(values.character))
)
  throw Error(
    'Use --mirror PATH/pocket-sdk [--character mara] [--port 61773] [--native-library PATH --native-pack DIR] [--mac-speech PATH | --pool-port PORT turn1.pcm ...]'
  )
for (const file of positionals) {
  const meta = await stat(file)
  if (!meta.isFile() || meta.size < 8000 || meta.size > 640000 || meta.size % 2)
    throw Error('Expected mono PCM16 at 16 kHz')
}
const voiceFor = (id) => cast.find((p) => p.id === id)?.voice
const voice = voiceFor(values.character)
if (!voice) throw Error('Unknown portrait')
const worker = speechPath ? macSpeechWorker(speechPath) : undefined
// Prime only the selected system voice while Chromium is loading. Discard
// the PCM without sending it to the speakers or the avatar.
const ready = worker?.synthesize('Ready.', voice).then(
  () => true,
  () => false
)
const studio = await start({
  mirror: values.mirror,
  native,
  port: Number(values.port),
  character: values.character,
  readonly: !!pool,
  synthesize: async (line, id, signal) => {
    if (!worker) return localSpeech(line, voiceFor(id), signal)
    if (!(await ready)) throw Error('Local speech unavailable')
    return worker.synthesize(line, voiceFor(id), signal)
  }
}).catch((err) => {
  worker?.close()
  throw err
})
if (worker && !(await ready)) {
  worker.close()
  await studio.close()
  throw Error('Cannot start local speech. Check the executable and installed macOS voices.')
}
console.log('Pocket ready on 127.0.0.1:' + values.port + ' in ' + Math.round(performance.now()) + ' ms')
let prompts, session
const close = async () => {
  prompts?.close()
  session?.close()
  worker?.close()
  await studio.close()
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void close())
if (pool) {
  try {
    prompts = createInterface({ input: process.stdin })
    console.log('Connect your viewer and press Enter for each prerecorded question. Ctrl-D ends the run.')
    let i = 0
    for await (const key of prompts) {
      if (key.trim()) continue
      session ??= await connectPool(Number(pool), values.character)
      await session.turn(await readFile(positionals[i]), studio.play)
      console.log('Completed turn ' + ++i)
      if (i === positionals.length) break
    }
  } finally {
    await close()
  }
}

// Private single-operator bridge. Start it explicitly before either client.
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline'
import { readFile, stat } from 'node:fs/promises'
import { cast, start } from './host.mjs'
import { localSpeech } from './speech.mjs'
import { connectPool } from './pool.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mirror: { type: 'string' },
    character: { type: 'string', default: 'mara' },
    port: { type: 'string', default: '61773' },
    'pool-port': { type: 'string' }
  }
})
const validPort = (p) => /^\d{1,5}$/.test(p) && +p >= 1 && +p <= 65535
const pool = values['pool-port']
if (
  !values.mirror ||
  !validPort(values.port) ||
  (pool === undefined
    ? positionals.length > 0
    : !validPort(pool) || !positionals.length || !['mara', 'leo'].includes(values.character))
)
  throw Error('Use --mirror PATH/pocket-sdk [--character mara] [--port 61773] [--pool-port PORT turn1.pcm ...]')
for (const file of positionals) {
  const meta = await stat(file)
  if (!meta.isFile() || meta.size < 8000 || meta.size > 640000 || meta.size % 2)
    throw Error('Expected mono PCM16 at 16 kHz')
}
const studio = await start({
  mirror: values.mirror,
  port: Number(values.port),
  character: values.character,
  readonly: !!pool,
  synthesize: (line, id, signal) => localSpeech(line, cast.find((p) => p.id === id).voice, signal)
})
console.log('Pocket ready on 127.0.0.1:' + values.port + ' in ' + Math.round(performance.now()) + ' ms')
let prompts, session
const close = async () => {
  prompts?.close()
  session?.close()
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

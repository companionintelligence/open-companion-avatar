import { pocketGuide } from '../../packages/core/src/services/llm/models/pocketGuide.ts'
import { createServer } from 'node:http'
import { statSync, readFileSync, realpathSync, createReadStream } from 'node:fs'
import { once } from 'node:events'
import { extname, join, sep } from 'node:path'
import { conversation } from './conversation.mjs'
import { nativeChat } from './native-chat.mjs'
import { chromium } from 'playwright'
import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'
import { listen, wav } from './protocol.mjs'

const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain'
}
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const lock = json(new URL('../pocket-assets/assets.lock.json', import.meta.url))
const allowed = new Map(Object.entries({ ...lock.bundled, ...lock.assets }))
const lookup = json(new URL('../../apps/web/public/pocket-sdk/characters.json', import.meta.url))
export const cast = Object.entries(lookup).map(([id, { name, voice }]) => ({ id, name, voice }))

// Only locked filenames from the operator's verified private mirror are served.
// This separate, ephemeral origin has no routes to the native controls.
async function assets(mirror) {
  const root = realpathSync(mirror)
  const server = createServer((req, res) => {
    function fail(n) {
      res.writeHead(n)
      res.end()
    }
    if (req.headers.host !== '127.0.0.1:' + server.address().port || !['HEAD', 'GET'].includes(req.method))
      return fail(403)
    const path = req.url.split('?')[0]
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (path === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html',
        'Permissions-Policy': 'microphone=(), camera=()',
        'Content-Security-Policy':
          "default-src 'self' blob: data:; script-src 'self' 'unsafe-eval' blob:; style-src 'unsafe-inline'; connect-src 'self' blob: data:; frame-ancestors 'none'"
      })
      return res.end(
        '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0}#host{width:512px;height:512px}</style><div id="host"></div>'
      )
    }
    if (path === '/renderer.mjs') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' })
      return res.end(readFileSync(new URL('./renderer.mjs', import.meta.url)))
    }
    if (!path.startsWith('/pocket-sdk/')) return fail(404)
    const name = path.slice('/pocket-sdk/'.length)
    if (!allowed.has(name)) return fail(404)
    let file
    try {
      file = realpathSync(join(root, name))
    } catch {
      return fail(404)
    }
    if (!file.startsWith(root + sep)) return fail(403)
    const [n] = allowed.get(name)
    let start = 0,
      end = n - 1
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
    if (range) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), end)
      if (start > end) return fail(416)
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + n)
    }
    res.writeHead(range ? 206 : 200, {
      'Accept-Ranges': 'bytes',
      'Content-Type': types[extname(name)] || 'application/octet-stream',
      'Cache-Control': 'private, max-age=300, immutable',
      'Content-Length': end - start + 1
    })
    if (!n || req.method === 'HEAD') return res.end()
    const stream = createReadStream(file, { start, end })
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

export async function start({
  mirror,
  native,
  port = 61773,
  character = 'mara',
  synthesize,
  readonly = false,
  setup,
  played,
  received,
  diagnostic
}) {
  if (!cast.some((p) => p.id === character)) throw Error('Unknown portrait')
  let server,
    web,
    browser,
    page,
    controller,
    serial = 0,
    attempt = 0,
    audio = 0,
    text = '',
    phase = 'loading',
    pending,
    sequence = 0,
    latest = {}
  const models = Object.entries(lock.assets).filter(([key]) => key.startsWith('makers/brain/'))
  if (native && readonly) throw Error('Native chat cannot be combined with a Hub session.')
  const nativeModel = native ? nativeChat(native) : undefined
  // Open the native pack and the Chromium renderer concurrently.
  const nativeReady = nativeModel?.ready().catch(() => false)
  const localChat =
    !readonly &&
    (!!nativeModel ||
      (models.length > 0 &&
        models.every(([path, [bytes]]) => statSync(join(mirror, path), { throwIfNoEntry: false })?.size === bytes)))
  const turns = conversation((question, name, history) => {
    const role = pocketGuide(name, question, history)
    if (nativeModel) return nativeModel.answer(question, history, role)
    return page.evaluate(([q, n, h, role]) => window.actor.chat(q, n, h, role), [question, name, history, role])
  })
  const tracks = new Map()
  const close = async () => {
    serial++
    turns.reset()
    nativeModel?.close()
    controller?.abort()
    tracks.clear()
    for (const service of [server, web]) {
      service?.close()
      service?.closeAllConnections()
    }
    await browser?.close()
  }
  async function select(id) {
    if (!cast.some((p) => p.id === id)) throw Error('Unknown portrait')
    text = ''
    phase = 'loading'
    turns.reset()
    tracks.clear()
    latest = {}
    await page.evaluate((id) => window.actor.select(id), id)
    character = id
    phase = 'idle'
  }
  async function play(pcm, line, ticket = serial) {
    if (pending || ticket !== serial) throw Error('Busy')
    const id = ++attempt
    const item = { id, bytes: wav(pcm), ticket }
    pending = item
    text = line
    phase = 'speaking'
    try {
      await page.evaluate(([b, i]) => window.actor.play(b, i), [pcm.toString('base64'), id])
      if (ticket === serial) phase = 'idle'
      return item.at
    } finally {
      if (pending === item) pending = undefined
    }
  }
  async function ask(jpeg, line) {
    if (nativeModel) throw Error('Native Pocket supports text only')
    const urgent = urgentReply(line)
    if (urgent) return urgent.response
    const answer = await page.evaluate(([jpeg, line]) => window.actor.ask(jpeg, line), [jpeg, line])
    return answer.slice(0, 320)
  }
  async function command(cmd, ticket) {
    if (cmd.op === 'stop' || cmd.op === 'reset') {
      if (cmd.op === 'reset') turns.reset()
      else turns.interrupt()
      nativeModel?.cancel()
      controller?.abort()
      tracks.clear()
      pending = undefined
      text = ''
      phase = 'thinking'
      await page.evaluate(() => window.actor.stop())
      if (ticket === serial) phase = 'idle'
      return
    }
    if (cmd.op === 'select') return select(cmd.id)
    phase = 'thinking'
    text = ''
    const turn = cmd.op === 'chat' ? await turns.ask(cmd.text, cast.find((p) => p.id === character).name) : undefined
    const line = cmd.op === 'ask' ? await ask(cmd.jpeg, cmd.text) : (turn?.line ?? cmd.text)
    if (ticket !== serial) return
    text = line
    controller = new AbortController()
    const pcm = await synthesize(line, character, controller.signal)
    if (ticket === serial) await play(pcm, line, ticket)
    if (ticket === serial) turn?.commit()
  }
  const studio = {
    cast,
    readonly,
    select,
    play,
    ask,
    close,
    state: () => ({
      character,
      phase,
      text,
      audio,
      sequence,
      localChat,
      ...(nativeModel ? { runtime: 'gguf', vision: false } : {})
    }),
    frame: () => ({ ...latest, sequence }),
    sound: (id) => tracks.get(id),
    accept(cmd) {
      if (readonly || (nativeModel && cmd.op === 'ask') || (cmd.op === 'chat' && !localChat)) return false
      if (
        !page ||
        phase === 'loading' ||
        (phase !== 'idle' && phase !== 'error' && cmd.op !== 'stop' && cmd.op !== 'reset')
      )
        return false
      const ticket = ++serial
      void command(cmd, ticket).catch((error) => {
        if (ticket !== serial) return
        diagnostic?.('Failed ' + cmd.op + ' during ' + phase + ': ' + error.name)
        if (phase !== 'thinking' || !text) text = 'Unable to complete the request.'
        phase = 'error'
      })
      return true
    }
  }
  try {
    if (!nativeModel) server = await listen(port, studio)
    web = await assets(mirror)
    const origin = 'http://127.0.0.1:' + web.address().port
    browser = await chromium.launch({
      channel: 'chromium',
      headless: true,
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--mute-audio',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--enable-features=WebGPU'
      ]
    })
    page = await browser.newPage({ viewport: { width: 512, height: 512 }, serviceWorkers: 'block' })
    await setup?.(page)
    if (diagnostic)
      page.on('console', (m) => {
        if (m.type() === 'error') diagnostic(m.text().slice(0, 160))
      })
    await Promise.all([
      page.exposeFunction('publish', (s, at) => {
        latest = { bytes: Buffer.from(s, 'base64'), at }
        sequence++
        received?.(sequence, at, latest.bytes)
      }),
      page.exposeFunction('onAudio', (id, at) => {
        if (!pending || pending.ticket !== serial || pending.id !== id) return
        pending.at = at
        audio = id
        tracks.set(id, pending.bytes)
        while (tracks.size > 4) tracks.delete(tracks.keys().next().value)
        played?.(id, at)
      }),
      page.goto(origin + '/')
    ])
    await page.evaluate(async () => {
      const { create } = await import('/renderer.mjs')
      window.actor = await create(document.getElementById('host'), {
        frame: window.publish,
        audio: window.onAudio,
        output: window.audioTap
      })
    })
    // Compile the same local guard used on every turn during the first portrait load.
    await Promise.all([select(character), Promise.resolve().then(() => urgentReply('Hello.'))])
    if (nativeModel && !(await nativeReady)) throw Error('Native Pocket could not verify or open the local pack.')
    if (nativeModel) server = await listen(port, studio)
    return studio
  } catch (e) {
    await close()
    throw e
  }
}

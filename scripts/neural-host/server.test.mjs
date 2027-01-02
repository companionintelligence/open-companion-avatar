import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { CATALOG } from '../../packages/neural/src/index.ts'
import { DRIVERS, start } from './drivers.mjs'
import { DESTINATION } from './hardware.mjs'
import { neuralHost, readConfig } from './server.mjs'

const origin = 'http://localhost:5173'
const fake = (dialect) => ({
  head: 'sasha',
  command: `"${process.execPath}" "${fileURLToPath(new URL('./fixtures/worker.mjs', import.meta.url))}" ${dialect}`,
})
const builds = { 'flashhead-cuda-512': fake('framed'), 'flashhead-rocm-384': fake('lines'), 'flashhead-rdna3-384': fake('lines') }
let host
afterEach(() => host?.close())

async function serve(options) {
  let launched = 0
  host = neuralHost({
    config: { origins: [origin], builds },
    hardware: async () => ({ os: 'linux' }),
    launch: (...args) => (launched++, start(...args)),
    ...options,
  })
  const port = await host.listen(0)
  return { port, launched: () => launched }
}

/** A page that keeps every message, and can wait for one. */
function open(port, build, headers = { origin }) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/neural/live?build=${build}`, { headers })
  const seen = []
  const waiting = new Set()
  let header
  const add = (message) => {
    seen.push(message)
    for (const check of waiting) check()
  }
  ws.on('message', (data, binary) => {
    if (binary) return add({ ...header, body: data.toString() })
    header = JSON.parse(data)
    if (!header.bytes) add(header)
  })
  ws.on('error', () => add({ op: 'refused' }))
  ws.on('close', () => add({ op: 'closed' }))
  const until = (op, id) =>
    new Promise((resolve) => {
      const check = () => {
        const found = seen.find((message) => message.op === op && (!id || message.id === id))
        if (found) resolve(found)
        if (found) waiting.delete(check)
      }
      waiting.add(check)
      check()
    })
  const speak = (id, samples) => {
    ws.send(JSON.stringify({ op: 'speech', id, samples }))
    ws.send(Buffer.alloc(samples * 2))
  }
  return { ws, seen, until, speak, stop: (id) => ws.send(JSON.stringify({ op: 'stop', id })) }
}

const get = (port, headers) =>
  new Promise((resolve) => request({ host: '127.0.0.1', port, path: '/neural/status', headers }, (res) => {
    let text = ''
    res.on('data', (chunk) => (text += chunk)).on('end', () => resolve([res.statusCode, text]))
  }).end())

describe.each([['flashhead-cuda-512', 512], ['flashhead-rocm-384', 384], ['flashhead-rdna3-384', 384]])('%s', (build, side) => {
  it('draws every 40 ms of speech once, in order', async () => {
    const { port } = await serve()
    const page = open(port, build)
    expect(await page.until('ready')).toMatchObject({ build, side, fps: 25, body: 'still' })
    page.speak('one', 960 * 3 + 1)
    expect(await page.until('done', 'one')).toMatchObject({ frames: 4 })
    expect(page.seen.filter(({ op }) => op === 'frame').map(({ body }) => body)).toEqual(['one:0', 'one:1', 'one:2', 'one:3'])
  })
  it('sends nothing more of a stopped line, and then speaks the next one', async () => {
    const { port } = await serve()
    const page = open(port, build)
    await page.until('ready')
    page.speak('hold', 9600)
    await page.until('frame', 'hold')
    page.stop('hold')
    page.speak('next', 960)
    await page.until('done', 'next')
    expect(page.seen.filter(({ id }) => id === 'hold')).toHaveLength(1)
  })
})

it('appends partial audio frames to one continuous ROCm picture clock', async () => {
  const { port } = await serve()
  const page = open(port, 'flashhead-rocm-384')
  expect((await page.until('ready')).appendable).toBe(true)
  for (const [op, samples, more] of [['speech', 200, true], ['append', 760, true], ['append', 960, false]]) {
    page.ws.send(JSON.stringify({ op, id: 'line', samples, more }))
    page.ws.send(Buffer.alloc(samples * 2))
  }
  expect(await page.until('done', 'line')).toMatchObject({ frames: 2 })
  expect(page.seen.filter(({ op }) => op === 'frame').map(({ body }) => body)).toEqual(['line:0', 'line:1'])
  page.ws.send(JSON.stringify({ op: 'append', id: 'line', samples: 1 }))
  expect(await page.until('failed')).toMatchObject({ code: 'protocol' })
})

it.each(['wrong turn', 'cancelled turn', 'excess duration'])('rejects append for %s', async (reason) => {
  const { port } = await serve()
  const page = open(port, 'flashhead-rocm-384')
  await page.until('ready')
  page.ws.send(JSON.stringify({ op: 'speech', id: 'line', samples: 960, more: true }))
  page.ws.send(Buffer.alloc(1920))
  if (reason === 'cancelled turn') page.stop('line')
  const id = reason === 'wrong turn' ? 'other' : 'line'
  page.ws.send(JSON.stringify({ op: 'append', id, samples: reason === 'excess duration' ? 30 * 24000 : 960 }))
  expect(await page.until('failed')).toMatchObject({ code: 'protocol' })
})

it('keeps a loaded model for the next window, and serves one window at a time', async () => {
  const { port, launched } = await serve()
  const first = open(port, 'flashhead-cuda-512')
  await first.until('ready')
  const second = open(port, 'flashhead-cuda-512')
  expect(await second.until('failed')).toMatchObject({ code: 'busy' })
  first.ws.close()
  await first.until('closed')
  await expect.poll(async () => {
    const again = open(port, 'flashhead-cuda-512')
    const answer = await Promise.race([again.until('ready'), again.until('failed')])
    return answer.op
  }).toBe('ready')
  expect(launched()).toBe(1)
})

it('ends one model before it starts another', async () => {
  const events = []
  const { port } = await serve({
    launch: (build, options) => {
      events.push('start ' + build)
      const worker = start(build, options)
      worker.once('exit', () => events.push('end ' + build))
      return worker
    },
  })
  const first = open(port, 'flashhead-cuda-512')
  await first.until('ready')
  first.ws.close()
  await first.until('closed')
  await open(port, 'flashhead-rocm-384').until('ready')
  expect(events).toEqual(['start flashhead-cuda-512', 'end flashhead-cuda-512', 'start flashhead-rocm-384'])
})

it('survives an address that isn’t one', async () => {
  const { port } = await serve()
  const socket = createConnection(port, '127.0.0.1')
  const ended = new Promise((resolve) => socket.on('close', resolve).on('error', () => {}))
  socket.write('GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
  await ended
  await open(port, 'flashhead-cuda-512').until('ready')
})

describe.skipIf(process.platform === 'win32')('on a Unix socket', () => {
  // A socket's path has to be short, so the usual temporary folder won't do.
  let folder
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  const at = () => join((folder = mkdtempSync('/tmp/ci-neural-')), 'host.sock')
  const make = () => neuralHost({ config: { origins: [], builds }, hardware: async () => ({ os: 'linux' }) })

  it('is private to its owner and needs no page name, because the proxy checks that', async () => {
    const path = at()
    host = make()
    await host.listen(path)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    const ws = new WebSocket(`ws+unix://${path}:/neural/live?build=flashhead-cuda-512`)
    await new Promise((resolve, reject) => ws.once('message', resolve).once('error', reject))
    ws.close()
  })
  it('replaces a socket nobody answers, and never a file or a running host', async () => {
    const path = at()
    writeFileSync(path, 'mine')
    host = make()
    await expect(host.listen(path)).rejects.toThrow('isn’t a socket')
    rmSync(path)
    await host.listen(path)
    await expect(make().listen(path)).rejects.toThrow('Another neural host')
  })
})

it('tells the page when a worker dies', async () => {
  const { port } = await serve()
  const page = open(port, 'flashhead-cuda-512')
  await page.until('ready')
  page.speak('crash', 960)
  expect(await page.until('failed')).toMatchObject({ code: 'worker' })
  await page.until('closed')
})

it('answers only the pages in its config', async () => {
  const { port } = await serve()
  const address = '127.0.0.1:' + port
  const [status, text] = await get(port, { host: address, origin })
  expect([status, JSON.parse(text).installed]).toEqual([200, [
    { id: 'flashhead-cuda-512', head: 'sasha' },
    { id: 'flashhead-rocm-384', head: 'sasha' },
    { id: 'flashhead-rdna3-384', head: 'sasha' },
  ]])
  // The commands can hold paths and host names, so the page never sees them.
  expect(text).not.toContain('worker.mjs')
  for (const headers of [{ host: address }, { host: address, origin: 'https://evil.example' }, { host: 'evil.example', origin }])
    expect((await get(port, headers))[0]).toBe(403)
  await open(port, 'flashhead-cuda-512', { origin: 'https://evil.example' }).until('refused')
  await open(port, 'ditto-cuda').until('refused')
})

it.each([
  ['streaming on a non-streaming driver', (page) => page.ws.send(JSON.stringify({ op: 'speech', id: 'a', samples: 2, more: true }))],
  ['speech without a length', (page) => page.ws.send(JSON.stringify({ op: 'speech', id: 'a' }))],
  ['more than thirty seconds', (page) => page.ws.send(JSON.stringify({ op: 'speech', id: 'a', samples: 24000 * 31 }))],
  ['sound it did not announce', (page) => page.ws.send(Buffer.alloc(1920))],
  ['a strange id', (page) => page.ws.send(JSON.stringify({ op: 'stop', id: '../a' }))],
])('closes a window that sends %s', async (_, send) => {
  const { port } = await serve()
  const page = open(port, 'flashhead-cuda-512')
  await page.until('ready')
  send(page)
  expect(await page.until('failed')).toMatchObject({ code: 'protocol' })
})

it('has a driver for every live portrait the catalog says a host can run', () => {
  const promised = CATALOG.filter(({ role }) => role === 'live').flatMap(({ builds }) => builds).filter(({ support }) => support === 'host')
  expect(Object.keys(DRIVERS).sort()).toEqual(promised.map(({ id }) => id).sort())
})

it('explains mistakes in the config', () => {
  const read = (config) => () => readConfig(JSON.stringify(config), DESTINATION)
  expect(read({ builds })()).toMatchObject({ origins: [origin, 'http://127.0.0.1:5173'] })
  expect(read({ origins: ['http://localhost:5173/'] })).toThrow('origins')
  expect(read({ ssh: '-oProxyCommand=x' })).toThrow('ssh')
  expect(read({ builds: { nothing: {} } })).toThrow('no driver for nothing')
  expect(read({ builds: { 'ditto-cuda': { head: 'jane' } } })).toThrow('command')
  expect(read({ builds: { 'ditto-cuda': { head: 'x', command: 'y' } } })).toThrow('head')
})

it('discards delayed ROCm pictures even if the next caller reuses the same turn name', async () => {
  const worker = start('flashhead-rdna3-384', fake('lines'))
  try {
    await new Promise((resolve) => worker.once('ready', resolve))
    const frames = []
    worker.on('frame', ({ id, jpeg }) => frames.push([id, jpeg.toString()]))
    worker.speak('shared', Buffer.alloc(1920))
    worker.stop('shared')
    worker.speak('shared', Buffer.alloc(3840))
    await new Promise((resolve) => worker.once('done', resolve))
    expect(frames).toEqual([['shared', 'shared:0'], ['shared', 'shared:1']])
  } finally {
    await worker.close()
  }
})

it('keeps speech that arrives in parts on one key, apart from a cancelled line with the same name', async () => {
  const worker = start('flashhead-rdna3-384', fake('lines'))
  try {
    await new Promise((resolve) => worker.once('ready', resolve))
    const frames = []
    worker.on('frame', ({ id, jpeg }) => frames.push([id, jpeg.toString()]))
    worker.speak('shared', Buffer.alloc(1920), true)
    worker.stop('shared')
    expect(() => worker.append('shared', Buffer.alloc(1920), false)).toThrow('inactive speech')
    worker.speak('shared', Buffer.alloc(1920), true)
    worker.append('shared', Buffer.alloc(1920), false)
    await new Promise((resolve) => worker.once('done', resolve))
    expect(frames).toEqual([['shared', 'shared:0'], ['shared', 'shared:1']])
  } finally {
    await worker.close()
  }
})

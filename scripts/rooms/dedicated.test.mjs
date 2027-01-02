import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guideModel } from './guide.mjs'
import { dedicated } from './dedicated.mjs'
import { voiceGuide } from './liveVoice.mjs'

beforeEach(() => { vi.stubEnv('AVATAR_EXPECTED_NODE', 'museum-test') })
afterEach(() => { vi.unstubAllEnvs() })

// The worker is reached through a Unix socket whose owner is checked. Node has neither these sockets nor user ids on Windows.
const unix = test.skipIf(typeof process.getuid !== 'function')
const signal = new AbortController().signal
const routes = { 'X-June-Host': 'museum-test', 'X-June-Route': 'dedicated', 'X-June-Backend': 'ollama' }
const delta = { model: guideModel, message: { content: 'Which Mac?' }, done: false }
const finish = { model: guideModel, done: true, done_reason: 'stop' }
let server, dir
async function fake(run) {
  dir = await mkdtemp(join(tmpdir(), 'j-'))
  const name = join(dir, 'slot')
  server = createServer(run)
  server.listen(name)
  await once(server, 'listening')
  await chmod(name, 0o600)
  return name
}
afterEach(async () => {
  if (server) await new Promise((done) => server.close(done))
  if (dir) await rm(dir, { recursive: true, force: true })
  server = null
  dir = null
})
const room = { id: 'test', label: 'Test', things: [], guide: { setting: 'demo', topics: [] } }
const visitor = { room: 'test', session: 'v', question: 'Could I use my laptop?' }
const line = (x) => JSON.stringify(x) + '\n'
unix('uses a verified private worker and begins a question before the terminal event', async () => {
  let body, auth, end
  const name = await fake(async (req, res) => {
    let s = ''
    for await (const part of req) s += part
    body = JSON.parse(s)
    auth = req.headers.authorization
    end = () => res.end(line(finish))
    res.writeHead(200, routes)
    res.write(line(delta))
  })
  const speak = vi.fn(async (text) => {
    end()
    return text
  })
  const run = voiceGuide([room], { ask: dedicated(name), speak })
  const result = []
  await run(visitor, (row) => result.push(row), AbortSignal.timeout(3000))
  expect(body).toMatchObject({
    model: guideModel,
    stream: true,
    think: false,
    keep_alive: -1,
    options: { num_ctx: 4096 }
  })
  expect(auth).toBeUndefined()
  expect(speak).toHaveBeenCalledWith('Which Mac?', expect.anything())
  expect(result.at(-1)).toMatchObject({ done: true, live: true, connection: 'dedicated', served: 'museum-test' })
})
unix.each([
  [{ 'X-June-Host': 'other' }, delta],
  [{ 'X-June-Backend': 'other' }, delta],
  [{ 'X-June-Route': 'pool' }, delta],
  [{}, { ...delta, model: 'wrong' }],
  [{}, { ...delta, meta: {} }],
  [{}, { ...delta, done: true, done_reason: 'length' }]
])('rejects an invalid bridge response before speaking %#', async (patch, row) => {
  const name = await fake((req, res) => {
    res.writeHead(200, { ...routes, ...patch })
    res.end(line(row))
  })
  const speak = vi.fn()
  const run = voiceGuide([room], { ask: dedicated(name), speak })
  await expect(run(visitor, vi.fn(), signal)).rejects.toThrow()
  expect(speak).not.toHaveBeenCalled()
})
unix('rejects permissive sockets before transmitting a question', async () => {
  const handle = vi.fn()
  const name = await fake(handle)
  await chmod(name, 0o660)
  const run = voiceGuide([room], { ask: dedicated(name), speak: vi.fn() })
  await expect(run(visitor, vi.fn(), signal)).rejects.toThrow('owner-only')
  expect(handle).not.toHaveBeenCalled()
})
unix('interrupted speech never enters the next turn', async () => {
  const sizes = []
  const name = await fake(async (req, res) => {
    let s = ''
    for await (const chunk of req) s += chunk
    sizes.push(JSON.parse(s).messages.length)
    res.writeHead(200, routes)
    res.end(line(delta) + (sizes.length === 1 ? '' : line(finish)))
  })
  const run = voiceGuide([room], { ask: dedicated(name), speak: async () => 1 })
  await expect(run(visitor, vi.fn(), signal)).rejects.toThrow('Interrupted')
  await run(visitor, vi.fn(), signal)
  expect(sizes).toEqual([2, 2])
})

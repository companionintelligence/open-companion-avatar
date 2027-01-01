import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { createConnection, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tunnelNeural } from '../src/routes/neural.js'
import { createApp } from '../src/server.js'

const open: Server[] = []
let folder: string | undefined
afterEach(() => {
  vi.unstubAllEnvs()
  for (const server of open.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
  if (folder) rmSync(folder, { recursive: true, force: true })
  folder = undefined
})

/** Stands in for scripts/neural-host: answers the status, and echoes what comes through a live connection. */
async function host(status = 200) {
  folder = mkdtempSync('/tmp/ci-neural-')
  const path = join(folder, 'host.sock')
  const asked: string[] = []
  const server = createServer((req, res) => res.writeHead(status).end(JSON.stringify({ url: req.url })))
  server.on('upgrade', (req, socket) => {
    asked.push(req.url + ' ' + req.headers['sec-websocket-key'])
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
    socket.pipe(socket)
  })
  open.push(server.listen(path))
  await once(server, 'listening')
  vi.stubEnv('APP_NEURAL_SOCKET', path)
  return asked
}
async function proxy() {
  const server = createServer()
  tunnelNeural(server)
  open.push(server.listen(0, '127.0.0.1'))
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}
function join101(port: number, headers: Record<string, string>, path = '/api/neural/live?build=a') {
  return new Promise<string>((resolve) => {
    const req = request({
      port,
      host: '127.0.0.1',
      path,
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'abc', ...headers }
    })
    req.on('upgrade', (_res, socket) => {
      socket.once('data', (data) => {
        resolve(data.toString())
        socket.destroy()
      })
      socket.write('pictures')
    })
    req.on('error', () => resolve('refused'))
    req.end()
  })
}

describe.skipIf(process.platform === 'win32')('a render host behind the proxy', () => {
  it('is off until a socket is set', async () => {
    vi.stubEnv('APP_NEURAL_SOCKET', undefined)
    expect((await createApp().request('/api/neural/status')).status).toBe(404)
    expect(await join101(await proxy(), { Host: 'hub.test', Origin: 'https://hub.test' })).toBe('refused')
  })
  it('passes on the status, and says when the host is away or can’t tell', async () => {
    await host()
    const found = await createApp().request('/api/neural/status')
    expect(found.headers.get('content-type')).toBe('application/json')
    expect(await found.json()).toEqual({ url: '/neural/status' })
    vi.stubEnv('APP_NEURAL_SOCKET', '/tmp/no-neural-host')
    expect((await createApp().request('/api/neural/status')).status).toBe(502)
  })
  it('reports a host that couldn’t check its hardware', async () => {
    await host(503)
    expect((await createApp().request('/api/neural/status')).status).toBe(503)
  })
  it('joins its own page to the host', async () => {
    const asked = await host()
    expect(await join101(await proxy(), { Host: 'hub.test:8443', Origin: 'https://hub.test:8443' })).toBe('pictures')
    expect(asked).toEqual(['/neural/live?build=a abc'])
  })
  it('refuses other sites and other addresses, unless a site is on the list', async () => {
    const asked = await host()
    const port = await proxy()
    for (const headers of [
      { Host: 'hub.test', Origin: 'https://evil.test' },
      { Host: 'hub.test', Origin: 'https://hub.test:444' },
      { Host: 'hub.test', Origin: 'null' },
      { Host: 'hub.test' }
    ])
      expect(await join101(port, headers)).toBe('refused')
    expect(await join101(port, { Host: 'hub.test', Origin: 'https://hub.test' }, '/api/other')).toBe('refused')
    expect(asked).toEqual([])
    vi.stubEnv('APP_ALLOWED_ORIGINS', 'https://pages.test')
    expect(await join101(port, { Host: 'hub.test', Origin: 'https://pages.test' })).toBe('pictures')
  })
  it('survives an address that isn’t one', async () => {
    await host()
    const port = await proxy()
    const socket = createConnection(port, '127.0.0.1')
    const ended = once(socket, 'close')
    socket.write('GET // HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: abc\r\n\r\n')
    await ended
    expect(await join101(port, { Host: 'hub.test', Origin: 'https://hub.test' })).toBe('pictures')
  })
})

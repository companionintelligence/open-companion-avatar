import { request, type IncomingMessage, type Server } from 'node:http'
import { createConnection } from 'node:net'
import { isAbsolute } from 'node:path'
import type { Duplex } from 'node:stream'

import { Hono } from 'hono'

import { resolveAllowedOrigin, resolveConfig } from '../config.js'

// A browser on another device can't reach a render host's loopback address. This passes the two
// routes of scripts/neural-host through a Unix socket, so the host never opens a network port.
const socketPath = () => {
  const path = process.env.APP_NEURAL_SOCKET
  return path && isAbsolute(path) ? path : undefined
}
/** Longer than a hardware check over SSH. */
const STATUS_MS = 12_000

export const neuralRoutes = new Hono()

/** GET /api/neural/status: the host's hardware and portraits, or 404 when none is set up. */
neuralRoutes.get('/neural/status', async (c) => {
  const path = socketPath()
  if (!path) return c.notFound()
  c.header('Cache-Control', 'no-store')
  try {
    const { status, body } = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ socketPath: path, path: '/neural/status', timeout: STATUS_MS }, (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (text += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 502, body: text }))
        res.on('error', reject)
      })
      req.on('timeout', () => req.destroy(new Error('The render host took too long')))
      req.on('error', reject)
      req.end()
    })
    if (status !== 200) return c.body(null, 503)
    return c.body(body, 200, { 'Content-Type': 'application/json' })
  } catch {
    return c.body(null, 502)
  }
})

/** WebSockets skip CORS, so this has to refuse other sites itself. */
function fromOwnPage({ headers: { origin, host } }: IncomingMessage) {
  if (!origin || !URL.canParse(origin)) return false
  const { allowedOrigins, appOrigins } = resolveConfig()
  return new URL(origin).host === host || resolveAllowedOrigin(origin, [...appOrigins, ...allowedOrigins]) !== null
}

/** WS /api/neural/live: joins the page to the render host and reads nothing that passes. */
export function tunnelNeural(server: Pick<Server, 'on'>) {
  server.on('upgrade', (req: IncomingMessage, page: Duplex, head: Buffer) => {
    const path = socketPath()
    // An address such as // doesn't parse, and a throw here would stop the whole proxy.
    const url = URL.parse(req.url ?? '/', 'http://proxy')
    const key = req.headers['sec-websocket-key']
    page.on('error', () => page.destroy())
    if (!path || !key || url?.pathname !== '/api/neural/live' || !fromOwnPage(req)) return page.destroy()
    const host = createConnection({ path })
    host.on('error', () => page.destroy())
    host.on('close', () => page.destroy())
    page.on('close', () => host.destroy())
    host.once('connect', () => {
      host.write(
        [
          `GET /neural/live${url.search} HTTP/1.1`,
          'Host: localhost',
          'Connection: Upgrade',
          'Upgrade: websocket',
          'Sec-WebSocket-Version: 13',
          `Sec-WebSocket-Key: ${key}`,
          '\r\n'
        ].join('\r\n')
      )
      if (head.length) host.write(head)
      host.pipe(page)
      page.pipe(host)
    })
  })
}

// Private presenter adapter. The built web app and its public deployment stay unchanged.
import { createServer } from 'node:http'
import { pipeline } from 'node:stream'
import { createGzip } from 'node:zlib'
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'

const dist = fileURLToPath(new URL('../../apps/web/dist/', import.meta.url))
const marker = '<meta name="avatar-live-presenter" content="enabled">'
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
}

function allowed(req, host, origin, upgrade = false) {
  const headers = req.headersDistinct
  return (
    headers.host?.length === 1 &&
    headers.host[0] === host &&
    ((!upgrade && !headers.origin) || (headers.origin?.length === 1 && headers.origin[0] === origin))
  )
}

function asset(root, route) {
  const file = realpathSync(join(root, route))
  if (!file.startsWith(root + sep) || !statSync(file).isFile()) throw Error('Invalid file')
  return file
}

export function run(
  { origin, host, wss, port, inference, recognition = 'local', strixHalo = false, neural = false, socket },
  directory = dist,
) {
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    host !== '127.0.0.1:' + port ||
    origin !== 'http://' + host
  )
    throw Error('Expected a loopback origin')
  if (!strixHalo && inference === undefined) inference = 'pool'
  if (inference === undefined && strixHalo) throw Error('Halo expects an explicit local inference or Hub route')
  if (inference !== 'pool' && inference !== 'dedicated') throw Error('Unexpected presenter route')
  if (recognition !== 'local' && recognition !== 'private-worker')
    throw Error('Unexpected recognition route')
  if (strixHalo && inference !== 'dedicated' && !(socket && recognition === 'private-worker'))
    throw Error('Halo expects local inference or a private Hub studio')
  const markers =
    marker +
    (strixHalo ? '<meta name="avatar-strix-halo" content="sasha">' : '') +
    (strixHalo && neural ? '<meta name="avatar-neural" content="rocm">' : '') +
    (inference === 'dedicated' ? '<meta name="avatar-inference" content="dedicated">' : '') +
    (recognition === 'private-worker' ? '<meta name="avatar-recognition" content="private-worker">' : '')
  const root = realpathSync(directory)
  const index = readFileSync(asset(root, 'index.html'), 'utf8')
  if (!/<head\b[^>]*>/i.test(index)) throw Error('Invalid web build')
  // The extra build is optional. Only ENOENT permits falling back to the SPA.
  let presenter = index
  try {
    presenter = readFileSync(asset(root, 'presenter.html'), 'utf8')
    if (!/<head\b[^>]*>/i.test(presenter)) throw Error('Invalid presenter build')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const server = createServer((req, res) => {
    const deny = (status) => {
      res.writeHead(status)
      res.end()
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (!allowed(req, host, origin)) return deny(403)
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405)
    try {
      const route = decodeURIComponent(req.url.split('?')[0])
      if (
        !route.startsWith('/') ||
        route.includes('//') ||
        route.includes('\\') ||
        Array.from(route).some((char) => char.charCodeAt(0) < 32) ||
        route.split('/').some((s) => s.startsWith('.'))
      )
        return deny(403)
      if (route === '/' || route === '/studio' || route === '/index.html') {
        // Keep the app's inline startup script without permitting arbitrary inline JS.
        const nonce = randomBytes(18).toString('base64')
        const template = new URL(req.url, origin).searchParams.get('presenter') ? presenter : index
        const html = template
          .replace(/<head\b[^>]*>/i, '$&' + markers)
          .replace(/<script\b/gi, '$& nonce="' + nonce + '"')
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval' 'nonce-" +
            nonce +
            "'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data: ws://" +
            host +
            "; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
        )
        res.writeHead(200, {
          'Content-Type': types['.html'],
          'Content-Length': Buffer.byteLength(html),
        })
        return res.end(req.method === 'HEAD' ? undefined : html)
      }
      if (route === '/session' || route === '/presenter.html' || route.endsWith('.map')) return deny(404)
      const file = asset(root, route)
      const size = statSync(file).size
      const ext = extname(file).toLowerCase()
      const headers = { 'Content-Type': types[ext] ?? 'application/octet-stream' }
      // The large, static room module traverses an SSH tunnel. Compress
      // only this build's JavaScript. Never mix live content into it.
      const compressible =
        strixHalo && ext === '.js' && route.startsWith('/assets/presenter/') && size >= 65536
      if (compressible) res.setHeader('Vary', 'Accept-Encoding')
      const gzip = compressible && req.headers['accept-encoding']?.split(',').some(
        (token) => token.trim().toLowerCase() === 'gzip',
      )
      if (gzip) res.setHeader('Content-Encoding', 'gzip')
      else res.setHeader('Content-Length', size)
      res.writeHead(200, headers)
      if (req.method === 'HEAD') return res.end()
      const stream = createReadStream(file, { highWaterMark: 512 * 1024 })
      if (gzip) return pipeline(stream, createGzip({ level: 1 }), res, () => {})
      res.once('close', () => stream.destroy())
      stream.on('error', () => res.destroy()).pipe(res)
    } catch {
      return deny(404)
    }
  })
  server.on('upgrade', (req, socket, head) => {
    if (
      req.method !== 'GET' ||
      req.url !== '/session' ||
      req.headers.upgrade?.toLowerCase() !== 'websocket' ||
      !allowed(req, host, origin, true)
    )
      return socket.destroy()
    wss.handleUpgrade(req, socket, head, (device) => wss.emit('connection', device, req))
  })
  if (socket && strixHalo) server.listen(socket)
  else server.listen(port, '127.0.0.1', () => console.log('Running', origin))
  return server
}

// Isolated rehearsal for the standalone scene. Never serve an existing output
// directory: it may also contain a visitor's replay or an active studio.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createReadStream, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { build } from 'vite'
import { assertNoDistSecrets } from '../../../scripts/check-dist-secrets.mjs'

const buildOnly = process.argv[2] === '--build-only'
if (process.argv.length !== (buildOnly ? 3 : 2)) throw Error('Expected no arguments or --build-only')
process.umask(0o077)
const dist = mkdtempSync(join(tmpdir(), 'june-home-'))
const assets = new Set([
  'day.html',
  'story-mic.js',
  'assets/animations/rocketbox/rocketbox-anims-female.glb',
  'assets/avatars/rocketbox/Female_Adult_07.hd.glb',
  'assets/environments/machine-room-02.glb',
  'assets/environments/studio_small_03_1k.hdr',
  'assets/environments/bay07/june-00.mp3',
  'assets/environments/bay07/june-05.mp3',
  'assets/voices/june/d3b40f14.mp3',
  'assets/voices/june/a8ae6c8a.mp3'
])
const chunks =
  /^assets\/day\/(?:day|live|handsFree\.worklet|manrope-latin-(?:400|700)-normal)-[\w-]+\.(?:js|css|woff2?)$/
const files = new Set()
function inspect(prefix = '') {
  for (const entry of readdirSync(join(dist, prefix), { withFileTypes: true })) {
    const name = prefix + entry.name
    if (entry.isDirectory()) inspect(name + '/')
    else if (entry.isFile() && (assets.has(name) || chunks.test(name))) files.add('/' + name)
    else throw Error('Unexpected file in private rehearsal build')
  }
}

async function check(file, arg) {
  const env = { ...process.env }
  delete env.QA_CAPTURE
  const child = spawn(process.execPath, [file, arg], { env, stdio: 'inherit', timeout: 120000 })
  const [code, signal] = await once(child, 'exit')
  if (code !== 0) throw Error(file + ' failed (' + (signal ?? code) + ')')
}

async function scripted() {
  const content = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.mp3': 'audio/mpeg',
    '.glb': 'model/gltf-binary'
  }
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + server.address().port || !files.has(req.url)) {
      res.writeHead(404)
      return res.end()
    }
    res.setHeader('Content-Type', content[extname(req.url)] || 'application/octet-stream')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    createReadStream(join(dist, req.url.slice(1)))
      .on('error', () => res.destroy())
      .pipe(res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await check('qa/day.mjs', String(server.address().port))
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

let keep = false
try {
  await build({ configFile: resolve('vite.day.config.ts'), logLevel: 'error', build: { outDir: dist } })
  inspect()
  if ([...assets].some((name) => !files.has('/' + name))) throw Error('Incomplete rehearsal build')
  assertNoDistSecrets({ dist, envDirs: [resolve('.'), resolve('../..')] })
  console.log('PASS standalone production build and asset checks (' + files.size + ' files)')
  if (buildOnly) {
    keep = true
    console.log('Standalone tour saved in ' + dist)
  } else {
    await scripted()
    await check('qa/day-live.mjs', dist)
    console.log('PASS June Comes Home rehearsal. Live inference and device tests are separate.')
  }
} finally {
  if (!keep) rmSync(dist, { recursive: true, force: true })
}

// Run with synthetic fixtures only. The browser must be the isolated Android XR guest.
// INPUT=/private/turns MODEL=/private/export/avatar.glb PORT=52988 node apps/web/qa/android-xr.mjs
// Forward that port to the emulator and open http://127.0.0.1:52988/?studio=1&qa=xr .
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'

const { INPUT, MODEL, PORT, DIST } = process.env
assert(INPUT && MODEL && PORT, 'Set INPUT, MODEL and PORT. Use only synthetic fixtures.')
const port = Number(PORT)
assert(Number.isInteger(port) && port >= 1024 && port < 65536)
const root = fileURLToPath(new URL('..', import.meta.url))
const dist = DIST ? resolve(DIST) : join(root, 'dist')
const index = await readFile(join(dist, 'index.html'), 'utf8')
const assets = new Map([
  ['/__demo/face.mp4', join(INPUT, 'face.mp4')],
  ['/__demo/body.mp4', join(INPUT, 'body.mp4')],
  ['/__demo/avatar.glb', MODEL]
])
for (const [key, path] of assets) {
  const file = await stat(path)
  assert(file.isFile() && file.size > 0 && file.size <= (key.endsWith('mp4') ? 96 : 128) * 1024 ** 2)
}
const checks = ['opened', 'studio', 'capture', 'style', 'GLB ready', 'audition Ready', 'room']
const host = '127.0.0.1:' + port
let step = 0
const server = await preview({
  configFile: false,
  root,
  build: { outDir: dist },
  preview: { port, strictPort: true, host: '127.0.0.1', cors: false },
  plugins: [
    {
      name: 'studio-xr-qa',
      configurePreviewServer(app) {
        app.middlewares.use(async (req, res, next) => {
          try {
            const { pathname, searchParams } = new URL(req.url, 'http://' + host)
            const send = (type, body, status = 200) => {
              res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
              res.end(body)
            }
            if (req.method !== 'GET' || req.headers.host !== host || req.headers['sec-fetch-site'] === 'cross-site')
              return send('text/plain', 'Local QA only', 403)
            if (pathname === '/config.json') return send('application/json', '{}')
            if (pathname === '/sw.js') return send('text/javascript', '// QA uses a fresh, uncached panel.')
            if (pathname === '/' && searchParams.get('qa') === 'xr')
              return send(
                'text/html; charset=utf-8',
                index.replace('</body>', '<script src="/__qa.js"></script></body>')
              )
            if (pathname === '/__qa.js') return send('text/javascript', '(' + exercise.toString() + ')()')
            if (assets.has(pathname))
              return send(
                pathname.endsWith('.mp4') ? 'video/mp4' : 'model/gltf-binary',
                await readFile(assets.get(pathname))
              )
            if (pathname === '/__event') {
              const event = searchParams.get('event') || ''
              const valid =
                /\bAndroid XR\b/i.test(req.headers['user-agent'] || '') &&
                searchParams.get('test') === 'xr' &&
                step < checks.length &&
                event.startsWith(checks[step]) &&
                (step !== 4 ||
                  (event.includes('16 upper-body slots') &&
                    event.includes('67 channels') &&
                    event.includes('15 direct')))
              console.log(new Date().toISOString(), valid ? checks[step] : 'Failed step ' + (step + 1))
              send('text/plain', valid ? 'ok' : 'failed')
              if (!valid || ++step === checks.length) {
                process.exitCode = valid ? 0 : 1
                clearTimeout(deadline)
                setTimeout(() => void server.httpServer.close(), 8000)
              }
              return
            }
            next()
          } catch (error) {
            next(error)
          }
        })
      }
    }
  ]
})
const deadline = setTimeout(() => {
  console.error('Timed out after ' + step + ' of ' + checks.length + ' checks')
  process.exitCode = 1
  server.httpServer.close()
}, 600000)
console.log('Android XR panel · http://' + host + '/?studio=1&qa=xr')

// The guest drives the same visible Studio controls as the desktop acceptance test.
// File inputs are injected because the system picker lives outside the WebView.
async function exercise() {
  const id = new URLSearchParams(location.search).get('qa')
  if (!id) return
  const tell = (event) =>
    fetch('/__event?test=' + encodeURIComponent(id) + '&event=' + encodeURIComponent(event)).catch(() => {})
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  function btn(t) {
    return [...document.querySelectorAll('button')].find(
      (b) => b.innerText?.replace(/^[123]\s*/, '').trim() === t && !b.disabled
    )
  }
  const q = (s) => document.querySelector(s)
  const until = async (name, func, limit = 210000) => {
    const start = Date.now()
    while (!func()) {
      if (Date.now() - start > limit)
        throw Error('Timed out ' + name + ' ' + (q('[role=alert]')?.innerText || document.body.innerText.slice(0, 130)))
      await wait(150)
    }
    return func()
  }
  const click = async (name) => {
    const el = await until(name, () => btn(name))
    el.scrollIntoView({ block: 'center' })
    await wait(350)
    el.click()
    await wait(520)
  }
  window.addEventListener('error', (event) => tell('JS ' + event.message))
  const inject = async (el, file) => {
    const blob = await (await fetch('/__demo/' + file)).blob()
    const tr = new DataTransfer()
    tr.items.add(new File([blob], file, { type: blob.type }))
    el.files = tr.files
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  try {
    await tell('opened ' + innerWidth + 'x' + innerHeight)
    await until(
      'intro',
      () =>
        btn('Create yourself') ||
        [...document.querySelectorAll('button')].find((b) => b.innerText?.startsWith('Continue'))
    )
    if (!btn('Create yourself'))
      [...document.querySelectorAll('button')].find((b) => b.innerText?.startsWith('Continue'))?.click()
    await until('guide', () => btn('Create yourself'))
    await tell('studio')
    await wait(3200)
    await click('Create yourself')
    await until('capture', () => q('.tt-workflow'))
    await tell('capture')
    await wait(1500)
    const checkbox = q('.tt-workflow input[type=checkbox]')
    if (!checkbox || !q('.tt-workflow input[type=file]').disabled) throw Error('consent')
    checkbox.click()
    await wait(500)
    for (const part of ['Face', 'Full body']) {
      await inject(q('[aria-label="' + part + ' video"]'), part === 'Face' ? 'face.mp4' : 'body.mp4')
      await wait(900)
    }
    if (btn('Height and appearance')) {
      await click('Height and appearance')
      await until('style', () => btn('Save private ZIP'))
      await tell('style')
      await wait(2300)
    } else await tell('source video preview unavailable')
    await click('Preview')
    await wait(1100)
    await inject(q('.tt-workflow input[type=file]'), 'avatar.glb')
    await until('import', () => q('.as-review')?.innerText.includes('67 channels'))
    await tell('GLB ready ' + q('.as-review').innerText.slice(0, 220))
    await wait(2800)
    await click('Face')
    await click('Smile')
    await wait(2100)
    await click('Full body')
    await click('Wave')
    await wait(3600)
    await tell('audition ' + (q('.as-status')?.innerText || ''))
    await click('Use model')
    await until('exit', () => !q('.as-editor'))
    await wait(2000)
    if (q('[role=alert]')) throw Error(q('[role=alert]').innerText)
    await tell('room')
  } catch (e) {
    await tell('ERROR ' + e.message)
  }
}

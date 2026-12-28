// Offline browser test. The only replies here are synthetic fixtures with
// silent PCM. No private media, inference session, external service or real mic.
import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'

const directory = realpathSync(process.argv[2] || 'dist')
// Chromium AudioWorklet module requests bypass Playwright interception.
// Serve only the public processor, bound to a private ephemeral port.
const processor = readFileSync(join(directory, 'story-mic.js'))
const server = createServer((req, res) => {
  if (req.url !== '/story-mic.js' || req.headers.host !== '127.0.0.1:' + server.address().port) {
    res.writeHead(404)
    return res.end()
  }
  res.setHeader('Content-Type', 'application/javascript')
  res.end(processor)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
server.unref()
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  args: [
    '--enable-gpu',
    '--use-fake-device-for-media-stream',
    '--mute-audio',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])
  ]
})
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 820 }, permissions: ['microphone'] })
  page.setDefaultTimeout(20000)
  const errors = [],
    sent = []
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        window.capture ??= new AudioContext()
        await window.capture.resume()
        return window.capture.createMediaStreamDestination().stream
      }
    })
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('**/*', async (route) => {
    const { pathname, origin: host } = new URL(route.request().url())
    if (host !== origin || pathname.includes('..')) return route.abort()
    const file = realpathSync(join(directory, pathname === '/' ? 'day.html' : pathname))
    if (!file.startsWith(directory + sep)) return route.abort()
    if (pathname === '/') {
      const html = readFileSync(file, 'utf8').replace(
        '<head>',
        '<head><meta name="avatar-live-presenter" content="enabled"><meta name="avatar-recognition" content="private-worker">'
      )
      return route.fulfill({ body: html, contentType: 'text/html' })
    }
    return route.fulfill({ path: file })
  })
  let id = 1
  await page.routeWebSocket('**/session', (ws) => {
    const push = (data) => ws.send(JSON.stringify(data))
    const ready = () => push({ event: 'ready', id: 'qa-' + id, renderer: 'gaussian' })
    ws.onMessage((raw) => {
      if (typeof raw === 'string') {
        const msg = JSON.parse(raw)
        if (msg.op === 'boot') {
          sent.push(msg.name)
          push({ event: 'intro', via: 'pool', canInterrupt: true })
          ready()
        }
        if (msg.op === 'interrupt') {
          sent.push(msg.op)
          push({ event: 'interrupted', id: msg.id })
        }
        if (msg.op === 'next') {
          id++
          ready()
        }
      } else {
        assert.ok(raw.length > 8000)
        sent.push('mic')
        push({ event: 'heard', text: id === 3 ? 'Pause the tape drive.' : 'Can you help?' })
        const repeat = id === 1 ? 54 : 16
        push({
          event: 'speech',
          seq: 0,
          offset: 0,
          rate: 24000,
          text: 'Synthetic answer ' + id + '.',
          pcm: Buffer.alloc(2400 * repeat).toString('base64'),
          timings: { visemes: ['PP', 'aa', 'sil'], vtimes: [0, 100, 300], vdurations: [100, 200, 100] }
        })
        push({ event: 'spoken' })
      }
    })
  })
  const phase = async (value) => {
    await page.waitForSelector('main[data-phase="' + value + '"]', { timeout: 8000 }).catch(async (e) => {
      console.error('State', await page.getAttribute('main', 'data-phase'), await page.innerText('#speech'))
      throw e
    })
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const chapter = () => page.getAttribute('main', 'data-chapter')
  const snap = async (name) => {
    if (process.env.QA_CAPTURE) await page.screenshot({ path: join(process.env.QA_CAPTURE, name + '.jpg') })
  }
  await page.goto(origin + '/day.html?live=home')
  await phase('Offline')
  assert.deepEqual(sent, [])
  await page.goto(origin + '/?live=home')
  await phase('Ready')
  await page.waitForSelector('main[data-stage=ready]')
  await snap('live-title')
  await click('Ask a question')
  await phase('Listening')
  await click('Discard')
  await phase('Ready')
  assert.deepEqual(sent, ['jane'])
  const ask = async () => {
    await click('Ask a question')
    await phase('Listening')
    await page.waitForTimeout(530)
    await click('Send question')
    await phase('Speaking')
  }
  await ask()
  await click('Pause')
  await page.waitForSelector('main[data-paused=true]')
  await snap('live-pause')
  await click('Resume')
  await click('Interrupt')
  await phase('Ready')
  assert.equal(await chapter(), '0')
  await ask()
  await phase('Ready')
  await click('Bay 07')
  await ask()
  assert.equal(await chapter(), '2')
  assert.equal(await page.getAttribute('main', 'data-drive'), 'stopped')
  await click('Start tape drive')
  assert.equal(await page.getAttribute('main', 'data-drive'), 'running')
  await phase('Ready')
  await page.setViewportSize({ width: 390, height: 844 })
  await ask()
  assert.equal(await chapter(), '3')
  assert.match(await page.innerText('#recap'), /Synthetic answer 3/)
  await snap('live-phone')
  await phase('Ready')
  assert.equal(await page.evaluate(() => localStorage.length), 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(sent, ['jane', 'mic', 'interrupt', 'mic', 'mic', 'mic'])
  console.log(
    'PASS private host guard, discard, pause/resume, interruption, local scene action, transient recall and portrait UI'
  )
} finally {
  server.close()
  await browser.close()
}

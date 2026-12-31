// Run against an already served, self-hosted production build on loopback.
// Synthetic video only. Every off-origin request fails the run.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const epoch = Date.now()
const log = (...a) => console.log(((Date.now() - epoch) / 1000).toFixed(1), ...a)
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port > 0 && port < 65536, 'Supply the loopback port as the only argument')
const origin = 'http://127.0.0.1:' + port
const dir = 'output/playwright/pocket'
fs.mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--mute-audio', '--disable-background-networking', '--enable-features=WebGPU']
})
const external = [],
  errors = []
try {
  const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1360, height: 990 } })
  await c.route('**/*', (r) => {
    const u = new URL(r.request().url())
    if (u.origin !== origin) {
      external.push(u.hostname)
      return r.abort()
    }
    return r.continue()
  })
  const p = await c.newPage()
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('page error', e.message.slice(0, 180))
  })

  p.on('response', (r) => {
    if (r.status() >= 400) console.log('http', r.status(), r.url().slice(0, 120))
  })
  await p.addInitScript(() => {
    window.calls = []
    window.streams = []
    navigator.mediaDevices.getUserMedia = async (opts) => {
      window.calls.push(opts)
      if (window.deny) throw Error('not allowed')
      if (opts.audio) throw Error('Unexpected request')
      if (window.pending) await new Promise((r) => (window.release = r))
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 512
      const ctx = canvas.getContext('2d')
      const id = setInterval(() => {
        ctx.fillStyle = '#ed1424'
        ctx.fillRect(0, 0, 512, 512)
      }, 33)
      const stream = canvas.captureStream(30)
      window.streams.push(stream)
      const track = stream.getVideoTracks()[0],
        close = track.stop.bind(track)
      track.stop = () => {
        clearInterval(id)
        close()
      }
      return stream
    }
  })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const press = async (name) => btn(name).click({ timeout: 30000 })
  const shot = async (name) => p.screenshot({ path: dir + '/' + name + '.jpg', quality: 88, fullPage: true })
  const clear = async () => assert.ok(await p.evaluate(() => window.streams.every((s) => !s.active)))
  const wait = async (name) => btn(name).waitFor({ state: 'visible', timeout: 170000 })
  try {
    await p.goto(origin + '/pocket.html')
    await wait('Load Mara')
    assert.equal(await p.locator('.strip button').count(), 38)
    assert.equal(await p.evaluate(() => window.calls.length), 0)
    await p.waitForFunction(() => [...document.querySelectorAll('img')].every((i) => i.naturalWidth))
    await shot('studio')
    await p.setViewportSize({ width: 390, height: 844 })
    await shot('mobile')
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.getByRole('searchbox').fill('leo')
    await press('Leo')
    await wait('Load Leo')
    await p.getByRole('searchbox').fill('')
    await press('Mara')
    await p.setViewportSize({ width: 1360, height: 990 })
    await p.evaluate(() => (window.deny = true))
    await press('Camera on')
    await p.getByRole('alert').waitFor()
    await p.evaluate(() => {
      window.deny = false
      window.pending = true
    })
    await press('Camera on')
    await press('Cancel camera')
    await p.evaluate(() => {
      window.pending = false
      window.release()
    })
    await p.waitForTimeout(250)
    await clear()
    await press('Camera on')
    await wait('Switch camera')
    await press('Switch camera')
    await wait('Camera off')
    assert.equal(await p.evaluate(() => window.streams.filter((s) => s.active).length), 1)
    await p.locator('summary').click()
    assert.ok(await btn('Capture & load portrait').isDisabled())
    await press('Camera off')
    await clear()
    log('pass gallery mobile cancel denial camera switch consent')
    await press('Load Mara')
    await wait('Preview voice')
    log('created')
    await press('Preview voice')
    await wait('Stop')
    await btn('Stop').waitFor({ state: 'detached', timeout: 75000 })
    await shot('actor')
    log('voice preview', await p.getByRole('alert').allTextContents())
    await press('Enable local chat & vision')
    await wait('Camera on')
    await wait('Send text only')
    log('local chat ready')
    await press('Camera on')
    await wait('Ask with frame')
    await p.getByRole('textbox', { name: 'Message' }).fill('What color is this? Answer in one word.')
    await press('Ask with frame')
    await btn('Stop').waitFor({ state: 'detached', timeout: 170000 })
    log('history', await p.locator('.history').innerText())
    await shot('vision')
    assert.match(await p.locator('.history').innerText(), /red/i)
    await p.getByRole('textbox', { name: 'Message' }).fill('What is a floppy disk?')
    await press('Send text only')
    await btn('Stop').waitFor({ state: 'detached', timeout: 170000 })
    assert.equal((await p.locator('.history').innerText()).split('+ frame').length, 2)
    log('history', await p.locator('.history').innerText())
    await p.getByRole('textbox', { name: 'Message' }).fill('How does a tape drive work?')
    await press('Send text only')
    await press('Stop')
    await wait('Ask with frame')
    await press('Leo')
    await p.getByRole('heading', { name: 'Leo' }).waitFor()
    await btn('Send text only').waitFor()
    await p.waitForFunction(() => !document.querySelector('button[aria-pressed=true]').disabled)
    assert.equal(await p.locator('.history div').count(), 0)
    await press('Reset session')
    await clear()
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    assert.equal(await p.getByRole('alert').count(), 0)
    log('PASS end to end')
  } finally {
    console.log(
      'status',
      await p.getByRole('status').allTextContents(),
      await p.getByRole('alert').allTextContents(),
      external.slice(0, 4)
    )
    await shot('last')
  }
} finally {
  await browser.close()
}

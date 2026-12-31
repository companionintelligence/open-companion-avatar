// Test an already served VITE_POCKET_TEXT_PACKED build on loopback.
// No remote inference, speech worker, animation or device capture.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port > 0 && port < 65536, 'Supply the loopback port')
const origin = 'http://127.0.0.1:' + port
const dir = 'output/playwright/pocket-text'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--disable-background-networking', '--mute-audio', '--enable-features=WebGPU']
})
try {
  const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } })
  const errors = [],
    blocked = [],
    weights = new Set()
  await c.route('**/*', (r) => {
    const request = r.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (
      url.origin !== origin ||
      !['GET', 'HEAD'].includes(request.method()) ||
      !/^\/(pocket\.html|assets\/|pocket-sdk\/(pocket-avatar\.js|characters\.json|people\/[^/]+\.jpg$|assets\/|makers\/brain\/|photo\/run\/ort-wasm-simd-threaded\.(?:asyncify|jspi)\.wasm$))/.test(
        path
      )
    ) {
      blocked.push(path)
      return r.abort()
    }
    if (path.includes('makers/brain/')) weights.add(path)
    return r.continue()
  })
  const p = await c.newPage()
  p.setDefaultTimeout(90000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.addInitScript(() => {
    window.captures = 0
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async () => {
        window.captures++
        throw Error('No capture allowed')
      }
  })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const message = p.getByRole('textbox', { name: 'Message' })
  const entries = p.getByRole('log').locator('div')
  const ready = () => btn('Stop').waitFor({ state: 'detached', timeout: 240000 })
  const shot = (name) => p.screenshot({ path: dir + '/' + name + '.jpg', quality: 85, fullPage: true })
  async function ask(question) {
    const before = await entries.count()
    await message.fill(question)
    await btn('Send text only').click()
    await entries.nth(before).waitFor()
    await ready()
    assert.equal(await entries.count(), before + 1)
    const line = (await entries.last().locator('p').last().innerText()).trim()
    assert.match(line, /^Mara .+/)
    assert.doesNotMatch(line, /Stopped|…$/)
    console.log('Reply', line)
  }
  try {
    await p.goto(origin + '/pocket.html')
    await btn('Mara').waitFor()
    assert.equal(await p.locator('.strip button').count(), 38)
    assert.equal(await btn('Camera on').count(), 0)
    assert.equal(await btn('Load Mara').count(), 0)
    assert.equal(weights.size, 0)
    await btn('Start text chat').click()
    await message.or(p.getByRole('alert')).waitFor({ timeout: 240000 })
    await ready()
    assert.equal(await p.getByRole('alert').count(), 0)
    assert.ok(weights.size > 0)
    assert.equal(await btn('Load dictation · 44 MB').count(), 0)
    await ask('What was a floppy disk used for?')
    await ask('What shape was it?')
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await shot('chat')
    await p.setViewportSize({ width: 1280, height: 850 })
    await shot('desktop')
    await btn('Clear chat').click()
    assert.equal(await entries.count(), 0)
    await btn('Leo').click()
    await p.getByRole('heading', { name: 'Leo' }).waitFor()
    await ready()
    await btn('Reset session').click()
    await btn('Start text chat').waitFor()
    assert.equal(await p.evaluate(() => window.captures), 0)
    assert.deepEqual(errors, [])
    assert.deepEqual(blocked, [])
    console.log('PASS', weights.size, 'local model files, no capture, no off-origin requests')
  } finally {
    console.log(
      'status',
      await p.getByRole('status').allTextContents(),
      await p.getByRole('alert').allTextContents(),
      blocked.slice(0, 6),
      errors.slice(0, 3)
    )
    if (errors.length || blocked.length || (await p.getByRole('alert').count())) await shot('last').catch(() => {})
  }
} finally {
  await browser.close()
}

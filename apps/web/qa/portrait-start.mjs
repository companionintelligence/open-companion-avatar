// Against a production build served on a *loopback* port. Cold client only.
// No microphone, conversation, room upload, tracking or external destinations.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const port = Number(process.env.PORT)
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Set PORT to the local Avatar port')
const origin = 'http://127.0.0.1:' + port
const budget = Number(process.env.PORTRAIT_BUDGET_MS || 2000)
let misses = 0

for (const id of ['jane', 'john', 'sasha', 'jack']) {
  const files = ['gaussian-01/' + id + '.splat', 'gaussian-02/' + id + '.face']
  const hashes = new Map()
  for (const name of files) {
    const path = '/assets/avatars/drawn/' + name
    const bytes = await readFile(new URL('../../..' + path, import.meta.url))
    hashes.set(path, createHash('sha256').update(bytes).digest('hex'))
  }
  const start = performance.now()
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage']
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 820 }, permissions: [], serviceWorkers: 'block'
    })
    const errors = [], assets = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.route('**/*', (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.protocol.startsWith('http') && (url.origin !== origin || req.method() !== 'GET')) {
        errors.push('outbound request or write')
        return route.abort()
      }
      return route.continue()
    })
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname
      if (hashes.has(path)) {
        assets.push(response.body().then((bytes) => [path, createHash('sha256').update(bytes).digest('hex')]))
      }
    })
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype
      const draw = gl.drawElementsInstanced
      gl.drawElementsInstanced = function (...args) {
        const result = draw.apply(this, args)
        if (args[4] > 11000 && !window.firstPortraitDraw) {
          window.firstPortraitDraw = performance.now()
          requestAnimationFrame(() => { window.afterPortrait = performance.now() })
        }
        return result
      }
    })
    const prepared = performance.now() - start
    await page.goto(origin + '/?portrait=' + id, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.waitForFunction(() => window.afterPortrait)
    await page.waitForFunction(() => performance.getEntriesByType('resource')
      .some((entry) => entry.name.includes('machine-room-02') && entry.responseEnd > 0))
    const frame = Math.ceil(await page.evaluate(() => window.afterPortrait))
    assert.deepEqual(new Map(await Promise.all(assets)), hashes)
    assert.deepEqual(errors, [])
    const withBrowser = Math.ceil(frame + prepared)
    console.log(JSON.stringify({ id, navigationToFrameMs: frame, includingBrowserMs: withBrowser }))
    if (withBrowser >= budget) misses++
  } finally {
    await browser.close()
  }
}
assert.equal(misses, 0, 'Cold client exceeded the portrait budget')

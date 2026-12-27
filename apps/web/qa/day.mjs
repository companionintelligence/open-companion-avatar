// Point at a loopback server with a standalone production build of day.html.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const port = Number(process.argv[2])
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Pass the loopback port')
const origin = 'http://127.0.0.1:' + port
const browser = await chromium.launch({
  args: ['--mute-audio', '--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])]
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(16000)
  const external = [],
    errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (r) => {
    if (new URL(r.url()).origin !== origin || r.url().includes('/replay/')) external.push(r.url())
  })
  await page.addInitScript(() => {
    // Count actual Web Audio transport calls, without retaining audio.
    window.starts = []
    window.stops = 0
    const play = AudioBufferSourceNode.prototype.start
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.start = function (when, offset) {
      window.starts.push(offset)
      return play.call(this, when, offset)
    }
    AudioBufferSourceNode.prototype.stop = function () {
      window.stops++
      return stop.call(this)
    }
  })
  const ready = () => page.waitForSelector('main[data-phase=ready]')
  await page.goto(origin + '/day.html')
  await ready()
  await page.click('#start')
  await page.waitForFunction(() => document.querySelector('#speaker').textContent === 'June')
  await page.waitForTimeout(300)
  await page.click('#toggle')
  assert.equal(await page.getAttribute('main', 'data-phase'), 'paused')
  assert.equal(await page.evaluate(() => window.stops), 1)
  await page.click('#toggle')
  assert((await page.evaluate(() => window.starts.at(-1))) > 0.2)
  await page.click('#stop')
  assert.equal(await page.evaluate(() => window.stops), 2)
  await page.waitForSelector('#speech.visible', { state: 'detached' })
  await page.click('#toggle')
  assert.equal(await page.evaluate(() => window.starts.at(-1)), 0)
  await page.click('#next')
  assert.equal(await page.getAttribute('main', 'data-chapter'), '1')
  assert.equal(await page.evaluate(() => localStorage.length), 0)
  await page.click('#memory')
  await page.click('#save')
  await page.click('#memory')
  await page.reload()
  await ready()
  assert.match(await page.textContent('#start'), /Resume Walk/)
  await page.click('#start')
  await page.click('#next')
  await page.waitForSelector('main[data-chapter="3"]', { timeout: 16000 })
  assert.match(await page.innerText('#recap'), /magnetic tape/)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.click('#memory')
  await page.click('#clear')
  assert.equal(await page.evaluate(() => localStorage.length), 0)
  await page.click('#memory')
  await page.waitForSelector('main[data-phase="ended"]')
  await page.click('#start')
  assert.equal(await page.getAttribute('main', 'data-chapter'), '0')
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  console.log(
    'PASS desktop and portrait tour, Web Audio pause, resume, interrupt, rewind, opt-in bookmark, recall, clear and replay'
  )
} finally {
  await browser.close()
}

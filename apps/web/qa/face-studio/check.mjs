// Run on a freshly generated preview. No network or live account needed.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 }, acceptDownloads: true })
  page.setDefaultTimeout(15000)
  const errors = [],
    requests = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('request', (req) => {
    if (/^https?:/i.test(req.url())) requests.push(req.url())
  })
  await page.goto(pathToFileURL(resolve(process.argv[2])).href)
  const channel = (name) => page.locator('input[aria-label="' + name + '"]')
  await page.waitForSelector('#channels label')
  assert.equal(await page.locator('#channels label').count(), 52)
  await page.locator('button[data-preset="question"]').click()
  assert.ok(Number(await channel('browInnerUp').inputValue()) > 25)
  await page.locator('#reset').click()
  await page.locator('#filter').fill('blink')
  assert.equal(await page.locator('#channels label:visible').count(), 2)
  await channel('eyeBlinkLeft').fill('77')
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  const source = await readFile(await (await download).path(), 'utf8')
  const frames = source.trim().split('\n').map(JSON.parse)
  assert.deepEqual(frames[0].weights, { eyeBlinkLeft: 0.77 })
  assert.equal(frames.at(-1).state, 'stop')
  const open = (text) =>
    page
      .locator('#upload')
      .setInputFiles({ name: 'clip.jsonl', mimeType: 'text/plain', buffer: Buffer.from(text) })
  await open('[]')
  await page.waitForFunction(() => document.querySelector('#state').textContent.includes('valid'))
  assert.equal(await channel('eyeBlinkLeft').inputValue(), '77')
  await page.locator('#reset').click()
  await open(source + source.replaceAll('"generation":1', '"generation":2'))
  await page.locator('#phrase').selectOption('2')
  assert.equal(await channel('eyeBlinkLeft').inputValue(), '77')
  await page.locator('#progress').fill('42000')
  await page.locator('#play').click()
  await page.waitForFunction(() => document.querySelector('#play').innerText === 'Play')
  assert.equal(await channel('eyeBlinkLeft').inputValue(), '0')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('button[data-preset="welcome"]').click()
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false)
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log('Offline controls, validation, export, import, playback and release passed.')
} finally {
  await browser.close()
}

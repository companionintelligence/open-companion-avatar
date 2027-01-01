// Opt-in acceptance against the owner's private host. All inputs are bundled.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const [origin, ...modes] = process.argv.slice(2)
const url = new URL(origin)
assert.equal(url.origin, origin)
assert(
  (url.hostname === '127.0.0.1' && url.protocol === 'http:') ||
    (url.hostname.endsWith('.ts.net') && url.protocol === 'https:')
)
const browser = await chromium.launch({
  args: ['--disable-webgl', '--disable-features=WebGPU', '--autoplay-policy=no-user-gesture-required'],
})
const button = (p, name) => p.getByRole('button', { name, exact: true })
const wait = (p, phase) => p.locator('.phone-call[data-phase="' + phase + '"]').waitFor({ timeout: 35000 })

async function run(mode) {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  })
  const errors = []
  const frames = []
  const pictures = new Set()
  let meta,
    speech = 0,
    count = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname)
  })
  await page.route('**/*', (route) => {
    const { origin: target, pathname } = new URL(route.request().url())
    if (
      target === origin &&
      route.request().method() === 'GET' &&
      !/^\/pocket|\.(bin|onnx|wasm|face)$/.test(pathname)
    )
      return route.continue()
    errors.push('Unexpected phone fetch')
    return route.abort()
  })
  page.on('websocket', (ws) => {
    assert.equal(ws.url(), origin.replace(/^http/, 'ws') + '/session')
    ws.on('framesent', ({ payload }) => {
      if (typeof payload === 'string' && JSON.parse(payload).op === 'boot') {
        count++
        meta = JSON.parse(payload).profile
      }
    })
    ws.on('framereceived', ({ payload }) => {
      if (Buffer.isBuffer(payload)) {
        const header = JSON.parse(payload.subarray(0, payload.indexOf(10)))
        if (header.id) {
          frames.push(header)
          pictures.add(payload.length)
        }
      } else if (JSON.parse(payload).event === 'speech') speech++
    })
  })
  const snapshot = (tag) =>
    process.env.CALL_PROOF && page.screenshot({ path: process.env.CALL_PROOF + '/' + tag + '.png' })
  try {
    await page.goto(origin + '/call?presenter=' + (mode === 'flash' ? 'mara' : 'jane'))
    await wait(page, 'Ready')
    await button(page, 'All avatars and settings').click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    if (mode === 'flash') await button(dialog, 'FlashHead').click()
    else if (mode === 'body') await button(dialog, 'Full body').click()
    else if (mode === 'photo') {
      await dialog
        .locator('input[type=file]')
        .setInputFiles(fileURLToPath(new URL('../apps/web/src/presenter/cast/ari.jpg', import.meta.url)))
      const consent = dialog.getByRole('checkbox').first()
      await dialog.locator('.pc-profile img[src^="data:"]').waitFor()
      assert(await button(dialog, 'Start call').isDisabled())
      await consent.check()
      await dialog.locator('input[type=text]').fill('Remy')
      await dialog.locator('textarea').fill('I like cooking.')
      await dialog.locator('select').first().selectOption('john')
    } else {
      await dialog.locator('.pc-gallery summary').click()
      await dialog.locator('.pc-gallery img').first().waitFor()
      assert((await dialog.locator('.pc-gallery button').count()) >= 15)
      await page.waitForTimeout(400)
      await snapshot('Picker')
      await button(dialog, mode).click()
      await dialog.locator('.pc-profile img[src^="data:"]').waitFor()
    }
    await button(dialog, 'Start call').click()
    await dialog.waitFor({ state: 'detached' })
    await wait(page, 'Ready')
    assert.equal(count, 2)
    if (mode === 'flash' || mode === 'body') assert(meta[mode])
    else assert(meta.photo && meta.displayName === (mode === 'photo' ? 'Remy' : mode))
    if (mode === 'photo') assert(meta.voice === 'john' && meta.memory === 'I like cooking.')
    assert(!page.url().includes('Remy'))
    await page.getByRole('textbox').fill('Wave and say hello in one sentence.')
    await button(page, 'Send message').click()
    await wait(page, 'Speaking')
    await page.waitForTimeout(700)
    await snapshot(mode)
    await wait(page, 'Ready')
    await button(page, 'End call').click()
    const flash = frames.filter((f) => f.source === 'flash').length
    console.log({ mode, speech, frames: frames.length, flash, errors })
    assert.deepEqual(errors, [])
    assert(speech > 0 && pictures.size > 2)
    assert(frames.every((f, i) => !i || f.sample > frames[i - 1].sample))
    if (mode === 'flash') assert(flash > 2)
  } catch (error) {
    console.error(mode, errors, (await page.locator('body').innerText()).slice(-340))
    throw error
  } finally {
    await page.close()
  }
}
try {
  for (const mode of modes.length ? modes : ['flash', 'body', 'photo', 'Nia']) await run(mode)
} finally {
  await browser.close()
}

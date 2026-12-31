// PORT=... INPUT=/private/test-captures OUTPUT=/private/results MODEL=/path/avatar.glb node apps/web/qa/turntable.mjs
// Only synthetic or consenting-adult fixtures. Localhost only. No camera or cloud requests.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { installIwer, stubController } from '../../../scripts/check-june-xr.mjs'
const { PORT, INPUT, OUTPUT, MODEL, XR, MOBILE, CAMERA } = process.env
assert(PORT && INPUT && OUTPUT && MODEL, 'Set PORT INPUT OUTPUT MODEL')
const origin = 'http://127.0.0.1:' + Number(PORT)
const size = MOBILE ? { width: 412, height: 866 } : { width: 1440, height: 900 }
await mkdir(OUTPUT, { recursive: true, mode: 0o700 })
const browser = await chromium.launch({
  args: [
    '--disable-renderer-backgrounding',
    '--mute-audio',
    ...(process.platform === 'darwin'
      ? ['--enable-gpu', '--use-angle=metal']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
  ]
})
const log = []
const t = Date.now()
function mark(action) {
  log.push({ at: (Date.now() - t) / 1000, action })
  console.log(log.at(-1))
}
const ctx = await browser.newContext({
  viewport: size,
  permissions: [],
  serviceWorkers: 'block',
  recordVideo: { dir: OUTPUT, size }
})
const page = await ctx.newPage()
const video = page.video()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text().slice(0, 160))
})
page.setDefaultTimeout(40000)
const wait = (ms) => page.waitForTimeout(ms)
const button = (name) => page.getByRole('button', { name, exact: true })
const shot = (name) => page.screenshot({ path: join(OUTPUT, name + '.png') })
const click = async (name) => {
  await button(name).click()
  await wait(670)
}
try {
  if (XR) await installIwer(page)
  if (CAMERA) {
    // Exercise the actual MediaRecorder without connecting to a physical camera.
    await page.addInitScript(() => {
      window.captureTest = { tracks: [], requests: [] }
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        window.captureTest.requests.push(constraints)
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        const stream = canvas.captureStream(15)
        const [track] = stream.getVideoTracks()
        window.captureTest.tracks.push(track)
        const timer = setInterval(() => {
          if (track.readyState === 'ended') return clearInterval(timer)
          ctx.fillStyle = '#12464a'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.fillStyle = 'white'
          ctx.fillText('Synthetic test   ' + Math.round(performance.now()), 20, 75)
        }, 66)
        return stream
      }
    })
  }
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url())
    if (XR && u.hostname === 'cdn.jsdelivr.net') return stubController(r, u.pathname)
    if (u.origin !== origin || r.request().method() !== 'GET') {
      errors.push('Unexpected network request ' + u.origin)
      return r.abort()
    }
    if (u.pathname === '/config.json') return r.fulfill({ json: {} })
    return r.continue()
  })
  await page.goto(origin + '/?studio=1', { waitUntil: 'domcontentloaded' })
  const intro = page.getByRole('button', { name: /^Continue/ }).first()
  await intro.or(page.locator('#studio-name')).first().waitFor()
  if (await intro.isVisible()) await intro.click()
  await page.locator('#studio-name').waitFor()
  await page.locator('[data-body=june]').click()
  await wait(2400)
  mark('Guide')
  await click('Create yourself')
  const tt = page.locator('.tt-workflow')
  const files = tt.locator('input[type=file]')
  assert(await files.first().isDisabled())
  if (CAMERA) assert(await button('Record Face video').isDisabled())
  await tt.locator('[type=checkbox]').check()
  await wait(650)
  if (CAMERA) {
    assert.equal(await page.evaluate(() => window.captureTest.requests.length), 0)
    await click('Record Face video')
    await click('Record 12 s')
    await page.waitForFunction(() => document.querySelector('.tt-part video')?.readyState >= 1)
    await click('Record Full body video')
    await click('Record 12 s')
    await tt.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForFunction(() => window.captureTest.tracks.every((t) => t.readyState === 'ended'))
    const requests = await page.evaluate(() => window.captureTest.requests)
    assert(requests.length >= 2 && requests.every((r) => r.video && r.audio === false))
    assert.equal(await tt.locator('video').count(), 1)
    await click('Remove Face video')
    mark('Silent capture, playback metadata, cancellation and camera release')
  }
  for (const [i, n] of ['face', 'body'].entries()) {
    await files.nth(i).setInputFiles(join(INPUT, n + '.mp4'))
    await tt.locator('video').nth(i).waitFor()
    await wait(820)
  }
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tt-part video')].filter((v) => v.readyState >= 1).length === 2
  )
  await tt.locator('video').evaluateAll((nodes) => nodes.forEach((n) => n.play().catch(() => {})))
  mark('Two turns')
  await shot('capture')
  await wait(2950)
  await click('Height and appearance')
  await tt.locator('[type=checkbox]').check()
  const colors = tt.locator('input[type=color]')
  await colors.nth(0).fill('#452a1d')
  await colors.nth(1).fill('#265776')
  mark('Appearance')
  await shot('style')
  await wait(1200)
  const [download] = await Promise.all([page.waitForEvent('download'), click('Save private ZIP')])
  assert.equal(download.suggestedFilename(), 'turntable-job.zip')
  await download.saveAs(join(OUTPUT, 'turntable-job.zip'))
  mark('Offline archive')
  await wait(1500)
  await shot('export')

  await tt.locator('input[type=file]').setInputFiles(MODEL)
  await page.getByText('Use model', { exact: true }).waitFor()
  await page.locator('.as-review').filter({ hasText: '67 channels' }).waitFor()
  assert(await page.locator('#studio-save').isDisabled())
  assert(!(await page.getByText(/stand-in/).count()))
  mark('Local model')
  await wait(1250)
  await shot('local')
  await click('Face')
  await click('Smile')
  await wait(1100)
  await shot('smile')
  await wait(900)
  await click('Full body')
  mark('Wave')
  await click('Wave')
  await wait(1900)
  await shot('wave')
  await wait(1800)
  await click('Walk')
  mark('Walk')
  await wait(3600)
  await shot('walk')
  await click('Look at me')
  await page.locator('.as-review').scrollIntoViewIfNeeded()
  await wait(1700)
  await shot('rig')
  await click('Use model')
  await page.locator('.as-editor').waitFor({ state: 'detached' })
  await wait(2550)
  mark('Room')
  await shot('room')
  assert(!(await page.evaluate(() => Object.values(localStorage).some((x) => String(x).includes('blob:')))))
  if (XR) {
    if (await button('Show Controls').isVisible()) await click('Show Controls')
    await page.waitForFunction(() => window.visitor.ready())
    for (const mode of ['VR', 'AR']) {
      if (!(await button('Enter ' + mode).isVisible()) && (await button('Show Controls').isVisible()))
        await click('Show Controls')
      await click('Enter ' + mode)
      await page.waitForFunction(() => window.visitor.label('hide'))
      if (mode === 'AR') {
        await page.waitForFunction(() => window.visitor.state().ring)
        await page.evaluate(async () => {
          await window.visitor.aim([0.1, 0, -1.6])
          await window.visitor.press()
        })
      }
      mark('Quest 3 ' + mode)
      await wait(2100)
      const style = await page.addStyleTag({
        content: '#root *:not(:has(canvas)):not(canvas) {visibility:hidden!important}'
      })
      await shot(mode)
      await page.evaluate(() => window.visitor.walk([0.17, -0.26], 1700))
      await wait(1200)
      console.log(mode, await page.evaluate(() => window.visitor.state()))
      assert.equal(await page.evaluate(() => window.visitor.mics()), 0)
      await style.evaluate((el) => el.remove())
      // Stand close to the panel after walking. A long oblique ray can hit
      // the room before the button when the visitor changes position.
      await page.evaluate(() => window.visitor.push('leave', 0.14))
      await page.waitForFunction(() => window.visitor.visits().at(-1).ended, undefined, { polling: 100, timeout: 8000 })
      mark(mode + ' ended')
      await wait(600)
    }
  }
  assert.deepEqual(errors, [])
  mark('Done')
} catch (e) {
  console.log(e.message)
  console.log('UI', (await page.locator('body').innerText()).slice(-430), errors)
  await shot('failure').catch(() => {})
  throw e
} finally {
  await ctx.close()
  await writeFile(join(OUTPUT, 'actions.json'), JSON.stringify(log, null, 2))
  await video.saveAs(join(OUTPUT, 'take.webm'))
  await video.delete()
  await browser.close()
}

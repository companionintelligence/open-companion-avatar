// Private, cold-process browser benchmark. No Android boot or hardware claims.
// Use a local production build, a prepared head and an ephemeral Chromium profile.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'

const { PORT, HEAD_GLB, CHROME, TRIALS = '5', LIMIT_MS = '2000' } = process.env
const runs = Number(TRIALS)
const limit = Number(LIMIT_MS)
assert(Number.isInteger(runs) && runs > 0 && runs <= 50)
assert(Number.isFinite(limit) && limit > 0)
assert(Number.isInteger(Number(PORT)) && Number(PORT) >= 1 && Number(PORT) <= 65535)
assert(HEAD_GLB && /\.glb$/i.test(HEAD_GLB) && existsSync(HEAD_GLB), 'Set HEAD_GLB to an approved XR pack')
const files = [
  HEAD_GLB,
  HEAD_GLB.replace(/\.glb$/i, '_hair.glb'),
  join(dirname(HEAD_GLB), 'skin_gain.txt'),
  join(dirname(HEAD_GLB), 'skin_orm.png')
].filter(existsSync)
const origin = 'http://127.0.0.1:' + Number(PORT)
const profile = await mkdtemp(join(tmpdir(), 'portrait-timing-'))
const results = []
try {
  for (let i = 0; i <= runs; i++) {
    const start = Date.now()
    const context = await chromium.launchPersistentContext(profile, {
      executablePath: CHROME || undefined,
      headless: true,
      serviceWorkers: 'block',
      permissions: [],
      hasTouch: true,
      viewport: { width: 1024, height: 640 },
      isMobile: true,
      deviceScaleFactor: 2,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Android XR SDK built for arm64; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36',
      args: [
        '--mute-audio',
        ...(process.platform === 'darwin'
          ? ['--enable-gpu', '--use-angle=metal']
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
      ]
    })
    try {
      const page = context.pages()[0] || await context.newPage()
      const errors = []
      page.on('pageerror', () => errors.push('page exception'))
      page.on('response', (res) => {
        if (res.status() >= 400 && new URL(res.url()).pathname !== '/config.json') errors.push(res.status())
      })
      // Interception also disables the HTTP cache. Do not send data off the test host.
      await page.route('**/*', (r) =>
        r.request().method() === 'GET' && new URL(r.request().url()).origin === origin
          ? r.continue()
          : r.abort()
      )
      await page.goto(origin + '/?studio=1&portrait=1', { waitUntil: 'domcontentloaded' })
      const find = (selector) => page.locator(selector)
      if (!i) {
        const intro = page.getByRole('button', { name: /^Continue/ }).first()
        await intro.or(find('#studio-name')).first().waitFor()
        if (await intro.isVisible()) await intro.click()
        await find('[data-foundry-open]').click()
        await find('[data-portrait-rights]').check()
        await find('[data-portrait-input]').setInputFiles(files)
      }
      await page.waitForFunction(() => performance.getEntriesByName('studio:portrait-drawn').length > 0)
      const received = Date.now() - start
      const timing = await page.evaluate((start) => {
        const mark = performance.getEntriesByName('studio:portrait-drawn')[0]
        const launch = performance.timeOrigin - start
        return {
          processToNavigationMs: Math.round(launch),
          navigationToPortraitMs: Math.round(mark.startTime),
          processToPortraitMs: Math.round(launch + mark.startTime)
        }
      }, start)
      await find('[data-portrait-status]').filter({ hasText: 'Attached' }).waitFor()
      if (!i) await find('[data-portrait-pin]').click()
      await find('[data-portrait-pinned]').waitFor()
      assert.deepEqual(errors, [])
      assert(timing.processToNavigationMs >= 0 && timing.processToPortraitMs <= received + 2)
      console.log(JSON.stringify({ trial: i || 'initial import', ...timing, acknowledgementMs: received }))
      if (i) results.push(timing.processToPortraitMs)
    } finally {
      await context.close()
    }
  }
} finally {
  await rm(profile, { recursive: true, force: true })
}
const passed = results.filter(ms => ms < limit).length
console.log(JSON.stringify({ browser: 'Chromium, Android XR viewport simulation', limit, passed, runs, worstMs: Math.max(...results) }))
if (passed !== runs) process.exitCode = 1

// Run from the repository root against a local Vite dev server. Only synthetic
// or consenting subjects. No media, filenames, coordinates or gains are saved.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const files = process.argv.slice(2)
assert(files.length === 1 || (files.length >= 8 && files.length <= 24), 'Supply one turn video or 8–24 ordered photos')
const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 5173)
const distance = Number(process.env.DISTANCE || 3.5)
assert(Number.isFinite(distance) && distance >= 1 && distance <= 12, 'Expected camera distance in metres')
const base = '/@fs/' + resolve('packages/core/src/components/studio').replaceAll('\\', '/') + '/'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] })
try {
  const page = await browser.newPage({ serviceWorkers: 'block', permissions: [] })
  await page.route('**/*', (route) => {
    const request = route.request()
    return new URL(request.url()).origin === origin && request.method() === 'GET' ? route.continue() : route.abort()
  })
  await page.goto(origin + '/assets/studio-v1/NOTICE-vision.txt')
  await page.setContent('<input type="file" multiple>')
  await page.locator('input').setInputFiles(files)
  const result = await page.evaluate(
    async ({ base, distance }) => {
      const { scanViews } = await import(base + 'scanCapture.ts')
      const { calibrate, carve } = await import(base + 'scanSurface.ts')
      const { matte } = await import(base + 'scanStereo.ts')
      const { projectCameras } = await import(base + 'scanTexture.ts')
      const { exposureGains, correctExposure } = await import(base + 'scanExposure.ts')
      const frames = await scanViews([...document.querySelector('input').files], () => {}, new AbortController().signal)
      frames.forEach(matte)
      const { cameras } = calibrate(frames, distance)
      const mesh = carve(cameras)
      const { projections } = projectCameras(mesh, cameras, 768, 1024)
      // Withhold alternating 4 cm horizontal bands before matching exposure.
      // Neighbouring vertices in the same band are never used to fit and score.
      const withheld = (i) => Math.floor(mesh.positions[3 * i + 1] * 25) % 2 !== 0
      const training = projections.map((p) => ({
        ...p,
        samples: p.samples.slice(),
        score: p.score.map((w, i) => (withheld(i) ? 0 : w))
      }))
      const gains = exposureGains(training)
      correctExposure(training)
      let before = 0,
        global = 0,
        after = 0,
        pairs = 0
      // Retain every adjoining pair including the wrap-around. A good
      // whole-orbit mean can hide a poor join in profile or at the back.
      const adjacentViews = projections.map((view, i) => {
        const n = (i + 1) % projections.length,
          next = projections[n]
        const start = { before, global, after }
        let used = 0
        for (let k = 0; k < view.score.length; k++) {
          if (!withheld(k) || Math.min(view.score[k], next.score[k]) < 0.09) continue
          const j = k * 3
          if (view.samples[j] < 0 || next.samples[j] < 0) continue
          for (let c = 0; c < 3; c++) {
            const a = view.samples[j + c],
              b = next.samples[j + c]
            before += Math.abs(a - b)
            after += Math.abs(training[i].samples[j + c] - training[n].samples[j + c])
            global += Math.abs(Math.min(255, a * gains[i][c]) - Math.min(255, b * gains[n][c]))
          }
          used++
          pairs++
        }
        if (!used) throw Error('The capture did not have measurable overlap all the way around.')
        return {
          from: i,
          to: n,
          pairs: used,
          before: (before - start.before) / (used * 3),
          global: (global - start.global) / (used * 3),
          after: (after - start.after) / (used * 3)
        }
      })
      return {
        views: cameras.length,
        pairs,
        meanAbsoluteChannelDifference: {
          before: before / (pairs * 3),
          global: global / (pairs * 3),
          after: after / (pairs * 3)
        },
        adjacentViews
      }
    },
    { base, distance }
  )
  console.log(JSON.stringify(result, null, 2))
} finally {
  await browser.close()
}

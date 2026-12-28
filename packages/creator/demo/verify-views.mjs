/**
 * Measure held-out silhouette IoU in offline Playwright Chromium.
 * From the creator directory with dependencies and Chromium installed, run
 *   node demo/verify-views.mjs /path/to/views --height 1.75 --distance 1.3 > scores.json
 *   node demo/verify-views.mjs /path/to/turn.webm --reverse
 *
 * Use 8–24 images (even count) in numeric order or one complete video turn.
 * Begin at the front, with equal steps and no duplicate end frame. The nose
 * should move to screen left unless --reverse is set. Heights and camera
 * distances are in metres. Use --plain for cutouts or a uniform backdrop.
 * Scores compare the reconstructed hull with foreground masks. This measures
 * projected shape agreement, without assessing textures, identity or clothing.
 */
import { readdir, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { visionFiles } from './vision.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    height: { type: 'string', default: '1.75' },
    distance: { type: 'string', default: '3.5' },
    reverse: { type: 'boolean', default: false },
    plain: { type: 'boolean', default: false }
  }
})
if (positionals.length !== 1) throw Error('Pass an image directory or a local turn video.')
const height = Number(values.height),
  distance = Number(values.distance)
if (!(height >= 0.75 && height <= 2.6 && distance >= 0.9 && distance <= 12))
  throw Error('Use --height 0.75–2.6 and --distance 0.9–12 in metres.')

const path = resolve(positionals[0])
const info = await stat(path)
const video = info.isFile() && /\.(webm|mp4|mov)$/i.test(path)
if (!video && !info.isDirectory()) throw Error('Choose a photo directory or a WebM, MP4 or MOV video.')
const files = video
  ? [path]
  : (await readdir(path, { withFileTypes: true }))
      .filter((f) => f.isFile() && /\.(jpe?g|png|webp)$/i.test(f.name))
      .map((f) => resolve(path, f.name))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
if (!video && (files.length < 8 || files.length > 24 || files.length % 2))
  throw Error('Use an even count of 8–24 numbered JPEG, PNG or WebP views.')

const vision = values.plain ? '' : await visionFiles()
if (!values.plain && !vision) throw Error('Install the local vision files or use --plain with cutouts.')
const client = await build({
  stdin: {
    contents: `
      import { photos } from './demo/photographs'
      import { prepare } from './src/humanMask'
      import { hull } from './src/humanHull'
      import { measureCoverage } from './src/humanCoverage'
      window.workshopAudit={photos,prepare,hull,measureCoverage}
    `,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts'
  },
  bundle: true,
  format: 'iife',
  write: false
})
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] })
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  await page.route(/^https?:/, (route) => route.abort())
  await page.setContent('<input type="file" multiple>' + vision)
  await page.addScriptTag({ content: client.outputFiles[0].text })
  await page.locator('input').setInputFiles(files)
  const report = await page.evaluate(
    async ({ height, distance, reverse, mode }) => {
      const { photos, prepare, hull, measureCoverage } = window.workshopAudit
      const frames = await photos([...document.querySelector('input').files], mode, () => {})
      const n = frames.length
      // Fit and normalize the two sets independently. The training camera
      // model never sees the test masks, including their bounds and scale.
      const fit = prepare(
        frames.filter((_, i) => i % 2 === 0),
        reverse,
        height / distance
      )
      const surface = hull(fit)
      try {
        const withheld = prepare(
          frames.filter((_, i) => i % 2 === 1),
          reverse,
          height / distance
        )
        const step = ((reverse ? -1 : 1) * 2 * Math.PI) / n
        for (const [i, v] of withheld.entries()) {
          const yaw = (2 * i + 1) * step
          v.c = Math.cos(yaw)
          v.s = Math.sin(yaw)
        }
        const scores = measureCoverage(surface, withheld)
        if (scores.length !== n / 2 || scores.some((v) => !(v >= 0 && v <= 1)))
          throw Error('Invalid held-out measurements.')
        const round = (x) => Number(x.toFixed(6))
        const angles = scores.map((iou, i) => ({
          index: i * 2 + 1,
          yawDegrees: round(((i * 2 + 1) * step * 180) / Math.PI),
          iou: round(iou)
        }))
        return {
          frames: n,
          fitViews: fit.length,
          heldOutViews: withheld.length,
          meanIoU: round(scores.reduce((a, b) => a + b, 0) / scores.length),
          minIoU: round(Math.min(...scores)),
          angles
        }
      } finally {
        surface.dispose()
      }
    },
    { height, distance, reverse: values.reverse, mode: values.plain ? 'plain' : 'auto' }
  )
  process.stdout.write(
    JSON.stringify(
      {
        metric: 'held-out silhouette IoU',
        input: video ? 'video' : 'images',
        heightMetres: height,
        cameraMetres: distance,
        reverse: values.reverse,
        mask: values.plain ? 'plain' : 'auto',
        ...report
      },
      null,
      2
    ) + '\n'
  )
} finally {
  await browser.close()
}

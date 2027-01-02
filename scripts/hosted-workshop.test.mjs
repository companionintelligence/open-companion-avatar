import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// esbuild does not run in every test environment, so the page is made in a process of its own, as the build makes it.
const page = (options) =>
  execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import { offlineEditor } from './packages/creator/demo/bundle.mjs'; process.stdout.write(await offlineEditor(${options}))`],
    { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', maxBuffer: 2 ** 28 }
  )

it('makes a Workshop page for phones that borrows what the app already has', () => {
  const hosted = page('{ hosted: true }')
  expect(hosted.length).toBeLessThan(6_000_000)
  expect(hosted).toMatch(/from ?["']\/assets\/creator-data\.js["']/)
  for (const file of ['motion-0.bin', 'motion-1.bin', 'pose_landmarker_lite.task', 'face_landmarker.task'])
    expect(hosted).toContain(file)
  expect(hosted).toContain("script-src 'self' 'unsafe-inline'")
}, 60_000)

it('keeps the editor that people download whole, with no file beside it', () => {
  const own = page('')
  expect(own.length).toBeGreaterThan(60_000_000)
  expect(own).not.toContain('/assets/creator-data.js')
  expect(own).not.toContain("script-src 'self'")
}, 60_000)

import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('../e2e/capture/gallery-md.mjs', import.meta.url))
const manifest = {
  fps: 12,
  clips: [{ ok: true, page: 'animations', avatar: 'Greg', group: 'gesture', name: 'greg-waving', file: 'greg-waving.webp' }]
}

it('writes the gallery pages when the script is run by hand', { timeout: 60_000 }, () => {
  // A copy: the script writes into docs/visual-tests of the checkout it lies in.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'a gallery ')))
  try {
    const capture = join(dir, 'e2e', 'capture')
    const pages = join(dir, 'docs', 'visual-tests')
    for (const folder of [capture, pages]) mkdirSync(folder, { recursive: true })
    copyFileSync(SCRIPT, join(capture, 'gallery-md.mjs'))
    writeFileSync(join(pages, 'manifest.json'), JSON.stringify(manifest))
    const run = spawnSync(process.execPath, [join(capture, 'gallery-md.mjs')], { encoding: 'utf8' })
    expect(run.stderr).toBe('')
    expect(run.stdout).toBe('wrote gallery sub-pages (1 clips)\n')
    expect(readFileSync(join(pages, 'README.md'), 'utf8')).toContain('[**Body Animations**](animations.md)')
    expect(readFileSync(join(pages, 'animations.md'), 'utf8')).toContain('<img src="greg-waving.webp"')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

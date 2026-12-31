import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('keeps the complete offline Workshop on Pages in immutable integrity-checked files below the limit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-pages-'))
  try {
    const assets = join(dir, 'assets/studio-v1')
    mkdirSync(assets, { recursive: true })
    const html = join(dir, 'index.html')
    const path = join(assets, 'avatar-workshop.html')
    const size = 26 * 1024 ** 2
    const original = Buffer.alloc(size, 65)
    original.write('Test the last bytes', size - 19)
    const script = fileURLToPath(new URL('./pages-poststrip.mjs', import.meta.url))
    writeFileSync(html, '<!doctype html><head><meta charset="utf-8"></head><body></body>')
    writeFileSync(path, original)
    const build = (pages) =>
      execFileSync(process.execPath, [script, dir], {
        env: { ...process.env, CF_PAGES: pages },
        stdio: 'pipe',
      })
    build('')
    expect(existsSync(path)).toBe(true)
    expect(readFileSync(html, 'utf8')).not.toContain('workshop-parts')
    build('1')
    expect(existsSync(path)).toBe(false)
    const manifest = readFileSync(html, 'utf8').match(
      /name="workshop-parts" content="([^"]+)"/,
    )?.[1]
    expect(manifest).toBeTruthy()
    const chunks = manifest.split(' ').map((token) => {
      const key = Buffer.from(token, 'base64').toString('base64url')
      const bytes = readFileSync(join(assets, 'workshop-' + key + '.bin'))
      expect(bytes.length).toBeLessThan(25 * 1024 ** 2)
      expect(createHash('sha256').update(bytes).digest('base64')).toBe(token)
      return bytes
    })
    expect(Buffer.concat(chunks).equals(original)).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

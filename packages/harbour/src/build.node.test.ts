import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const harbour = fileURLToPath(new URL('..', import.meta.url))

// The real build.mjs on an entry of one line, which TypeScript checks in seconds.
it('writes the bundle and the declarations that package.json names', { timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'harbour-build-'))
  try {
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'src', 'index.ts'), 'export const residents = 3\n')
    copyFileSync(join(harbour, 'build.mjs'), join(dir, 'build.mjs'))
    symlinkSync(join(harbour, 'node_modules'), join(dir, 'node_modules'), 'junction')
    const run = spawnSync(process.execPath, ['build.mjs'], { cwd: dir, encoding: 'utf8' })
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
    expect(readdirSync(join(dir, 'dist')).sort()).toEqual(['index.d.ts', 'index.js'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

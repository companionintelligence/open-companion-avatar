import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// On Windows cmd.exe looks for pnpm. When there is none it says so, and ends as if a check had failed.
it('names pnpm when it is missing, and does not say that the stories have type errors', { timeout: 60_000 }, () => {
  const { status, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, 'check-stories.mjs')], {
    env: { ...process.env, PATH: join(import.meta.dirname, 'no such folder') },
    encoding: 'utf8'
  })
  expect(stderr).toContain('pnpm')
  expect(stderr).not.toContain('do not typecheck')
  expect(status).toBe(1)
})

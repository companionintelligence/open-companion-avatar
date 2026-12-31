// Node 20 cannot expand test globs, and shell expansion differs across platforms.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))
const files = readdirSync(root, { recursive: true })
  .filter(name => name.endsWith('.test.mjs'))
  .sort()
  .map(name => join(root, name))

if (!files.length) throw new Error('No presenter tests found')
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1

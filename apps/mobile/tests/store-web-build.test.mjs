// The web build of the store apps, started the way the documents say, with a stand-in for pnpm.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const script = join(root, 'apps/mobile/scripts/build-store-web.mjs')
const documents = ['README.md', 'apps/mobile/README.md', 'apps/mobile/tests/ios-tour/README.md', 'docs/PUBLISHING.md', 'docs/RELEASE-JUNE.md']

// Runs the script behind build:web:store, as pnpm would, and writes down what the web build then gets.
const STAND_IN = `
const args = process.argv.slice(2)
if (args.includes('build:web:store')) {
  process.exit(require('node:child_process').spawnSync(process.execPath, [${JSON.stringify(script)}], { stdio: 'inherit' }).status)
}
const { VITE_MOBILE_STORE_BUILD: store, VITE_XR_PACKAGE: name } = process.env
require('node:fs').appendFileSync(process.env.PNPM_CALLS, JSON.stringify({ args, store, name }) + '\\n')
`

/** What reaches the web build when a shell runs this command. */
function build(t, command, { shell = true, name } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'store-web-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'pnpm.cjs'), STAND_IN)
  if (process.platform === 'win32') writeFileSync(join(dir, 'pnpm.cmd'), `@"${process.execPath}" "%~dp0pnpm.cjs" %*\r\n`)
  else writeFileSync(join(dir, 'pnpm'), `#!/bin/sh\nexec "${process.execPath}" "${dir}/pnpm.cjs" "$@"\n`, { mode: 0o755 })
  const calls = join(dir, 'calls.txt')
  const env = { ...process.env, PATH: dir + delimiter + process.env.PATH, PNPM_CALLS: calls }
  delete env.VITE_XR_PACKAGE
  if (name) env.VITE_XR_PACKAGE = name
  const result = spawnSync(command, { cwd: root, env, shell, encoding: 'utf8' })
  assert.equal(result.stderr, '')
  assert.equal(result.status, 0)
  return existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []
}

test('the command in the documents runs in every shell of this computer, and builds the package named mobile', t => {
  const commands = new Set()
  for (const file of documents) {
    const found = readFileSync(join(root, file), 'utf8').match(/(?:\w+=\S+ )*pnpm --filter @ci-avatar\/mobile build:web:store/g)
    assert.ok(found, file)
    for (const command of found) commands.add(command)
  }
  for (const shell of process.platform === 'win32' ? ['cmd.exe', 'powershell.exe'] : ['/bin/sh']) {
    for (const command of commands) {
      assert.deepEqual(build(t, command, { shell }), [
        { args: ['--filter', '@ci-avatar/web', 'build'], store: 'true', name: 'mobile' },
        { args: ['--filter', '@ci-avatar/mobile', 'exec', 'node', 'scripts/trim-phone.mjs'], store: 'true', name: 'mobile' }
      ])
    }
  }
})

test('it is named mobile in a terminal that still has the name of a desktop build, too', t => {
  // README.md has people export that name for the desktop app, a few lines above the phone apps.
  const [{ name }] = build(t, 'pnpm --filter @ci-avatar/mobile build:web:store', { name: 'desktop' })
  assert.equal(name, 'mobile')
})

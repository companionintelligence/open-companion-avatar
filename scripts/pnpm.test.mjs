// The scripts that start pnpm, run with a stand-in that writes down what reaches it. On Windows the stand-in is a .cmd
// file, as pnpm itself is there. Its folder has spaces in its name, as the temp folder of a person's account can have.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runPnpm } from './pnpm.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
// A test starts up to seven processes, each of which can take seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

// The witness of check-stories.mjs has to fail on both rules, and the stories have to pass.
const STAND_IN = `
const { appendFileSync, existsSync, readFileSync } = require('node:fs')
const args = process.argv.slice(2)
const config = args[args.indexOf('--config') + 1]
appendFileSync(process.env.PNPM_CALLS, JSON.stringify({
  args,
  storeBuild: process.env.VITE_MOBILE_STORE_BUILD,
  config: existsSync(config) ? readFileSync(config, 'utf8') : ''
}) + '\\n')
const witness = args.includes('vitest.witness.config.ts')
console.log(witness ? 'Tests  1 failed (1) /button-name?application=axeAPI /image-alt?application=axeAPI' : 'Tests  2 passed (2)')
process.exit(witness ? 1 : 0)
`

let dir, env
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'a pnpm of ours '))
  const script = join(dir, 'pnpm.cjs')
  writeFileSync(script, STAND_IN)
  if (process.platform === 'win32') writeFileSync(join(dir, 'pnpm.cmd'), `@"${process.execPath}" "${script}" %*\r\n`)
  else writeFileSync(join(dir, 'pnpm'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 })
  env = {
    ...process.env,
    PATH: dir + delimiter + process.env.PATH,
    PNPM_CALLS: join(dir, 'calls.txt'),
    VITE_MOBILE_STORE_BUILD: '',
    TEMP: dir,
    TMP: dir,
    TMPDIR: dir
  }
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const run = (script, args = [], more = {}) =>
  spawnSync(process.execPath, [join(repo, script), ...args], { env: { ...env, ...more }, encoding: 'utf8' })
const calls = () => {
  if (!existsSync(env.PNPM_CALLS)) return []
  return readFileSync(env.PNPM_CALLS, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
}

it('hands pnpm every argument whole', () => {
  const args = ['exec', 'a b', 'say "yes"', 'x & y | z > w < v ^ u', 'C:\\some folder\\', '\\"', '100%', '(1)', '', '--flag=a b']
  expect(runPnpm(args, { env }).status).toBe(0)
  expect(calls()[0].args).toEqual(args)
})

it('starts the web build of the store apps', () => {
  const result = run('apps/mobile/scripts/build-store-web.mjs')
  expect(result.stderr).toBe('')
  expect(calls()).toEqual([
    { args: ['--filter', '@ci-avatar/web', 'build'], storeBuild: 'true', config: '' },
    { args: ['--filter', '@ci-avatar/mobile', 'exec', 'node', 'scripts/trim-phone.mjs'], storeBuild: 'true', config: '' }
  ])
  expect(result.status).toBe(0)
})

it('runs the three parts of check:stories, and gives the story run its filter', () => {
  const result = run('scripts/check-stories.mjs', ['ChatPanel', '-t', 'opens & closes "it"'])
  expect(result.stderr).toBe('')
  expect(calls().map((call) => call.args)).toEqual([
    ['exec', 'tsc', '-p', 'tsconfig.stories.json'],
    ['exec', 'vitest', 'run', '-c', 'vitest.witness.config.ts'],
    ['exec', 'vitest', 'run', 'ChatPanel', '-t', 'opens & closes "it"']
  ])
  expect(result.status).toBe(0)
})

it('gives the Windows installer build its signing settings from a temp folder with spaces in its name', () => {
  const thumbprint = '0123456789abcdef0123456789ABCDEF01234567'
  const result = run('apps/desktop/scripts/desktop-build-windows.mjs', [], { WINDOWS_CERTIFICATE_THUMBPRINT: thumbprint })
  expect(calls()).toHaveLength(1)
  const { args, config } = calls()[0]
  expect(args.slice(0, -1)).toEqual(['exec', 'tauri', 'build', '--bundles', 'nsis,msi', '--config'])
  expect(JSON.parse(config)).toEqual({ bundle: { windows: { certificateThumbprint: thumbprint } } })
  expect(existsSync(args.at(-1))).toBe(false)
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
})

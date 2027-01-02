// pnpm ollama:serve and pnpm ollama:tunnel in the shell that pnpm uses on this computer. Stand-ins for Ollama and
// cloudflared say what they were given. Neither real program may start here: the second opens a public address.
import { spawnSync } from 'node:child_process'
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'

const repo = fileURLToPath(new URL('..', import.meta.url))
const { scripts } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))

// Node reads this before anything else. It takes the first word after a program's name for a file.
const STAND_IN = `
const { basename } = require('node:path')
const program = process.env.STAND_IN_FOR || basename(process.execPath, '.exe')
if (program === 'ollama' || program === 'cloudflared') {
  const [, command, ...options] = process.argv
  const said = { call: [program, basename(command), ...options].join(' '), origins: process.env.OLLAMA_ORIGINS }
  require('node:fs').writeSync(1, JSON.stringify(said))
  process.exit(7)
}
`

let dir
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'stand-ins for ollama '))
  mkdirSync(join(dir, 'empty'))
  writeFileSync(join(dir, 'stand-in.cjs'), STAND_IN)
  for (const program of ['ollama', 'cloudflared']) {
    const file = join(dir, program)
    if (process.platform !== 'win32') {
      writeFileSync(file, `#!/bin/sh\nSTAND_IN_FOR=${program} exec "${process.execPath}" "$@"\n`, { mode: 0o755 })
      continue
    }
    // Both are installed as .exe files on Windows, so the stand-in is Node itself under their name.
    try {
      linkSync(process.execPath, `${file}.exe`)
    } catch {
      copyFileSync(process.execPath, `${file}.exe`)
    }
  }
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Only the stand-ins and Node are on the PATH, so there is no `sh` on Windows, as in an ordinary PowerShell. */
const start = (command, { set, path = [dir, dirname(process.execPath)] } = {}) =>
  spawnSync(command, {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      OLLAMA_ORIGINS: '',
      OLLAMA_HOST_URL: '',
      NODE_OPTIONS: `--require "${join(dir, 'stand-in.cjs').replaceAll('\\', '/')}"`,
      ...set,
      PATH: path.join(delimiter)
    },
    shell: true,
    timeout: 30_000
  })

const said = (name, set) => {
  const { status, stderr, stdout } = start(scripts[name], { set })
  expect(stderr).toBe('')
  expect(status).toBe(7)
  return JSON.parse(stdout)
}

it('starts Ollama for the pages of the hosted app, or for the ones it is told', () => {
  expect(said('ollama:serve')).toEqual({ call: 'ollama serve', origins: 'https://opencompanion.org,https://avatar.ci.computer' })
  const origins = 'https://opencompanion.org,https://a-b.trycloudflare.com'
  expect(said('ollama:serve', { OLLAMA_ORIGINS: origins })).toEqual({ call: 'ollama serve', origins })
}, 60_000)

it('opens the tunnel to Ollama on this computer, or to the address it is told', () => {
  const rest = '--http-host-header=localhost:11434'
  expect(said('ollama:tunnel').call).toBe(`cloudflared tunnel --url http://localhost:11434 ${rest}`)
  expect(said('ollama:tunnel', { OLLAMA_HOST_URL: 'http://192.0.2.7:11434' }).call).toBe(`cloudflared tunnel --url http://192.0.2.7:11434 ${rest}`)
}, 60_000)

it('says which program is missing', () => {
  const { status, stderr } = start(`"${process.execPath}" scripts/ollama.mjs serve`, { path: [join(dir, 'empty')] })
  expect(stderr.trim()).toBe('ollama is not installed, or not on the PATH.')
  expect(status).toBe(1)
}, 60_000)

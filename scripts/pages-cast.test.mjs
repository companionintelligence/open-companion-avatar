import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('pages-cast.mjs', import.meta.url))
const voices = readFileSync(new URL('../apps/web/src/ensemble/voices.ts', import.meta.url), 'utf8')
/** Where the page looks for the model and for what runs it. */
const [model, runtime] = [...voices.matchAll(/'\/(assets\/[^'/]+)\//g)].map((match) => match[1])

let web
const put = (file) => {
  mkdirSync(join(web, file, '..'), { recursive: true })
  writeFileSync(join(web, file), '{ "version": "0.10.2" }')
}
/** What `postbuild` leaves in dist after Vite has copied the model into it. */
const build = (env) => {
  const { SystemRoot } = process.env // without it Node does not start on Windows
  const { status, stderr } = spawnSync(process.execPath, [script], { cwd: web, encoding: 'utf8', env: { SystemRoot, ...env } })
  expect(stderr).toBe('')
  expect(status).toBe(0)
  return [model, runtime].map((folder) => existsSync(join(web, 'dist', folder)))
}

beforeEach(() => {
  web = mkdtempSync(join(tmpdir(), 'cast-voices-'))
  for (const file of ['package.json', 'index.js', 'wasm/phonon_tts.js']) put(join('node_modules/phonon-tts', file))
  put(join('dist', model, 'model.q8.gguf.1'))
})
afterEach(() => rmSync(web, { recursive: true, force: true }))

describe('the voices of the live cast', () => {
  it('are on the website, where the page looks for them', () => {
    expect(build({})).toEqual([true, true])
  })

  it.each([
    ['the phone apps', { VITE_XR_PACKAGE: 'mobile', VITE_MOBILE_STORE_BUILD: 'true' }],
    ['the phone apps, built by hand', { VITE_MOBILE_STORE_BUILD: 'true' }],
    ['the desktop apps', { VITE_XR_PACKAGE: 'desktop' }],
    ['the desktop apps, built by hand', { TAURI_ENV_PLATFORM: 'windows' }]
  ])('are not in %s, which never play them', (_which, env) => {
    expect(build(env)).toEqual([false, false])
  })
})

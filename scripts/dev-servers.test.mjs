import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// GHSA-p4f5-76q4-ffq7: on a development server that the network can reach, an older Vite runs code that anyone sends.
describe.each([
  ['apps/web/vite.config.ts', '6.4.6'],
  ['apps/vision-pro/vite.config.ts', '7.3.8'],
  ['apps/vanilla-client/vite.config.js', '7.3.8']
])('%s', (file, fixed) => {
  const config = path.join(root, file)
  const vite = createRequire(config)('vite')

  it('answers this computer only, unless it is started with --host', async () => {
    const loaded = await vite.loadConfigFromFile({ command: 'serve', mode: 'development' }, config)
    expect(loaded.config.server.host).toBe('127.0.0.1')
  }, 60_000)

  it(`has Vite ${fixed} or later`, () => {
    expect(vite.version.localeCompare(fixed, 'en', { numeric: true }), vite.version).toBeGreaterThanOrEqual(0)
  })
})

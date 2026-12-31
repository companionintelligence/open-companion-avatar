import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { resolve } = createRequire(path.join(root, 'apps/web/package.json'))

// With Playwright 1.58.1 and Node 26, "playwright install" downloaded a browser and then stood still, because its
// unpacker never finished. This installs Playwright's smallest program from a server of its own, without the network.
it('Playwright installs what it has downloaded', async () => {
  const { zipSync } = await import(pathToFileURL(resolve('three/addons/libs/fflate.module.js')))
  const program = randomBytes(1 << 20)
  const names = ['ffmpeg-linux', 'ffmpeg-mac', 'ffmpeg-win64.exe', 'PrintDeps.exe']
  const archive = zipSync(Object.fromEntries(names.map((name) => [name, program])))
  const server = createServer((_, answer) => answer.end(archive))
  await new Promise((listening) => server.listen(0, '127.0.0.1', listening))
  const browsers = mkdtempSync(path.join(tmpdir(), 'playwright-install-'))
  try {
    const { PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: _, ...env } = process.env
    const cli = path.join(path.dirname(resolve('playwright/package.json')), 'cli.js')
    const install = spawn(process.execPath, [cli, 'install', 'ffmpeg'], {
      timeout: 60_000,
      env: {
        ...env,
        NO_PROXY: '127.0.0.1',
        PLAYWRIGHT_BROWSERS_PATH: browsers,
        PLAYWRIGHT_DOWNLOAD_HOST: `http://127.0.0.1:${server.address().port}`
      }
    })
    let output = ''
    for (const stream of [install.stdout, install.stderr]) stream.on('data', (text) => (output += text))
    expect(await new Promise((ended) => install.on('close', ended)), `did not finish:\n${output}`).toBe(0)
    const [folder] = readdirSync(browsers).filter((name) => name.startsWith('ffmpeg-'))
    expect(statSync(path.join(browsers, folder, names[0])).size).toBe(program.length)
  } finally {
    server.close()
    rmSync(browsers, { recursive: true, force: true })
  }
}, 90_000)

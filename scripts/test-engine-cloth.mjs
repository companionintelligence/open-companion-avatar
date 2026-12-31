// Verify the downloadable modules in a disposable browser page, then
// exercise the real WebGL examples from disk with networking disabled.
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values, positionals } = parseArgs({
  options: {
    babylon: { type: 'string' },
    threeDemo: { type: 'string' },
    babylonDemo: { type: 'string' },
    screenshots: { type: 'string' }
  },
  allowPositionals: true
})
assert(
  values.babylon && values.threeDemo && values.babylonDemo && positionals.length,
  'Provide --babylon NODE_MODULES --threeDemo DIR --babylonDemo DIR and one or more animated Studio GLBs'
)
const tmp = await mkdtemp(join(tmpdir(), 'verify-engines-'))
let browser
try {
  await build({
    entryPoints: [resolve(root, 'scripts/engine-cloth/check.mjs')],
    nodePaths: [resolve(values.babylon), resolve(root, 'packages/core/node_modules')],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    outfile: join(tmp, 'verify.js')
  })
  await writeFile(join(tmp, 'index.html'), '<input type=file><script src="./verify.js"></script>')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: { width: 1050, height: 740 }, offline: true })
  const problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text().slice(0, 300))
  })
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) problems.push('External URL requested')
  })
  await page.goto(pathToFileURL(join(tmp, 'index.html')).href)
  for (const file of positionals) {
    await page.locator('input').setInputFiles(resolve(file))
    const report = await page.evaluate(async () =>
      globalThis.verify(await globalThis.document.querySelector('input').files[0].arrayBuffer())
    )
    console.log(basename(file), 'opposite motion delta (mm)', report)
  }
  for (const [host, dir] of [
    ['Three', values.threeDemo],
    ['Babylon', values.babylonDemo]
  ]) {
    await page.goto(pathToFileURL(resolve(dir, 'index.html')).href)
    await page.waitForFunction(() => !globalThis.document.querySelector('fieldset').disabled)
    const capture = () =>
      page.evaluate(
        () =>
          new Promise((done) => {
            globalThis.requestAnimationFrame(() => done(globalThis.document.querySelector('canvas').toDataURL().length))
          })
      )
    await page.waitForFunction(() => globalThis.document.querySelector('canvas').toDataURL().length > 25000)
    const first = await capture()
    await page.locator('#motion').selectOption({ label: 'Turn right' })
    await page.locator('#fabric').selectOption('Denim')
    await page.locator('#wind').fill('97')
    assert.equal(await page.locator('#level').textContent(), '97%')
    await page.locator('#restart').click()
    await page.waitForFunction(
      (size) => Math.abs(globalThis.document.querySelector('canvas').toDataURL().length - size) > 1000,
      first
    )
    if (values.screenshots) await page.screenshot({ path: resolve(values.screenshots, host + '-cloth.png') })
    await page.locator('#toggle').click()
    assert.equal(await page.locator('#toggle').textContent(), 'Play')
    await page.locator('#file').setInputFiles(resolve(positionals[0]))
    await page.waitForFunction(
      (name) => globalThis.document.querySelector('#name').textContent === name,
      basename(positionals[0])
    )
    await page
      .locator('#file')
      .setInputFiles({ name: 'invalid.glb', mimeType: 'model/gltf-binary', buffer: Buffer.alloc(30) })
    await page.waitForFunction(() => globalThis.document.querySelector('#status').textContent.includes('binary Studio'))
    assert.equal(await page.locator('#name').textContent(), basename(positionals[0]))
    await page.locator('#motion').selectOption({ label: 'Turn left' })
    await page.locator('#front').click()
    await page.locator('#sample').click()
    await page.waitForFunction(() => globalThis.document.querySelector('#sample').hidden)
    assert.equal(await page.locator('#status').textContent(), '')
    await page.setViewportSize({ width: 390, height: 840 })
    assert(await page.evaluate(() => globalThis.document.body.scrollWidth <= globalThis.innerWidth))
    await page.setViewportSize({ width: 1050, height: 740 })
    console.log(host, 'offline WebGL example passed')
  }
  assert.deepEqual(problems, [])
} finally {
  await browser?.close()
  await rm(tmp, { recursive: true, force: true })
}

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { parseArgs, promisify } from 'node:util'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values, positionals } = parseArgs({
  options: {
    playcanvas: { type: 'string' },
    example: { type: 'string' },
    zip: { type: 'string' },
    screenshots: { type: 'string' }
  },
  allowPositionals: true
})
assert(
  values.playcanvas && values.example && positionals.length,
  'Provide --playcanvas NODE_MODULES --example OUTPUT and one or more Studio GLBs'
)
const demo = resolve(values.example)
const moduleName = 'CompanionClothPlayCanvas.mjs'
assert(
  (await readFile(resolve(demo, moduleName))).equals(
    await readFile(resolve(root, 'packages/core/studio-assets', moduleName))
  )
)
if (values.zip) {
  const unzip = promisify(execFile)
  const zip = resolve(values.zip)
  const { stdout } = await unzip('unzip', ['-Z1', zip])
  const files = stdout.trim().split('\n')
  assert.deepEqual(
    files.sort(),
    [
      moduleName,
      'index.html',
      'demo.js',
      'demo.mjs',
      'controls.mjs',
      'Avatar-credit.txt',
      'LICENSE-PlayCanvas.txt',
      'LICENSE.txt',
      'README.txt'
    ].sort()
  )
  for (const file of files) {
    const { stdout: packed } = await unzip('unzip', ['-p', zip, file], {
      encoding: 'buffer',
      maxBuffer: 160 * 1024 * 1024
    })
    assert(packed.equals(await readFile(resolve(demo, file))), 'Archive differs from tested file ' + file)
  }
}

const tmp = await mkdtemp(resolve(tmpdir(), 'playcanvas-check-'))
let browser
try {
  const bundle = await build({
    entryPoints: [resolve(root, 'scripts/playcanvas-cloth/check.mjs')],
    alias: { playcanvas: resolve(values.playcanvas, 'playcanvas') },
    format: 'iife',
    target: 'es2022',
    bundle: true,
    metafile: true,
    outfile: resolve(tmp, 'check.js')
  })
  assert(!Object.keys(bundle.metafile.inputs).some((path) => /node_modules\/(three|@babylonjs)\//.test(path)))
  await writeFile(
    resolve(tmp, 'index.html'),
    '<input type=file><canvas width=440 height=440></canvas><script src="./check.js"></script>'
  )
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: { width: 1100, height: 790 }, offline: true })
  const problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text().slice(0, 260))
  })
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) problems.push('External resource requested')
  })
  await page.goto(pathToFileURL(resolve(tmp, 'index.html')).href)
  for (const file of positionals) {
    await page.locator('input').setInputFiles(resolve(file))
    const result = await page.evaluate(() => globalThis.verifyFile(globalThis.document.querySelector('input').files[0]))
    console.log(basename(file), result)
  }

  await page.goto(pathToFileURL(resolve(demo, 'index.html')).href)
  await page.waitForFunction(() => !globalThis.document.querySelector('fieldset').disabled)
  const canvas = page.locator('canvas')
  await page.waitForFunction(() => globalThis.document.querySelector('canvas').toDataURL().length > 25000)
  const first = await canvas.screenshot()
  await page.locator('#motion').selectOption({ label: 'Turn right' })
  await page.locator('#fabric').selectOption('Denim')
  await page.locator('#wind').fill('91')
  assert.equal(await page.locator('#level').textContent(), '91%')
  await page.locator('#restart').click()
  await page.locator('#toggle').click()
  assert.equal(await page.locator('#toggle').textContent(), 'Play')
  assert(!(await canvas.screenshot()).equals(first))
  if (values.screenshots) await page.screenshot({ path: resolve(values.screenshots, 'PlayCanvas-cloth.png') })
  await page.locator('#file').setInputFiles(resolve(positionals[0]))
  await page.waitForFunction(
    (name) => globalThis.document.querySelector('#name').textContent === name,
    basename(positionals[0])
  )
  await page.locator('#front').click()
  await page.locator('#motion').selectOption({ label: 'Turn left' })
  await page.locator('#restart').click()
  if (values.screenshots) await page.screenshot({ path: resolve(values.screenshots, 'PlayCanvas-local.png') })
  await page
    .locator('#file')
    .setInputFiles({ name: 'invalid.glb', mimeType: 'model/gltf-binary', buffer: Buffer.alloc(30) })
  await page.waitForFunction(() => globalThis.document.querySelector('#status').textContent.includes('binary Studio'))
  assert.equal(await page.locator('#name').textContent(), basename(positionals[0]))
  await page.locator('#sample').click()
  await page.waitForFunction(() => globalThis.document.querySelector('#sample').hidden)
  assert.equal(await page.locator('#status').textContent(), '')
  await page.setViewportSize({ width: 390, height: 840 })
  assert(await page.evaluate(() => globalThis.document.body.scrollWidth <= globalThis.innerWidth))
  assert.deepEqual(problems, [])
  console.log('PlayCanvas WebGL2 buffers and offline demo verified')
} finally {
  await browser?.close()
  await rm(tmp, { recursive: true, force: true })
}

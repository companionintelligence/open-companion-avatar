// Use --cpu-only for a package-free integration check with Node.js.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { parseArgs, promisify } from 'node:util'
import { readStudioGLB, createCloth, createPose } from '../packages/core/studio-assets/CompanionClothPortable.mjs'
import { verifyModel } from './portable-cloth/check.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values, positionals } = parseArgs({
  options: {
    example: { type: 'string' },
    zip: { type: 'string' },
    screenshots: { type: 'string' },
    'full-take': { type: 'boolean' },
    'cpu-only': { type: 'boolean' }
  },
  allowPositionals: true
})
assert(
  positionals.length && (values.example || values['cpu-only']),
  'Provide --cpu-only or --example OUTPUT and one or more Studio GLBs'
)
const moduleName = 'CompanionClothPortable.mjs'
const source = resolve(root, 'packages/core/studio-assets', moduleName)
assert.doesNotMatch(await readFile(source, 'utf8'), /(^|\n)\s*import\s|import\s*\(/)
const reports = []

function verifyTake(model, clip) {
  assert(clip.duration <= 180, 'Use a take up to three minutes for this test.')
  const pose = createPose(model),
    cloth = createCloth(model)
  const meshes = cloth.panels.map((p) => model.meshes.find((mesh) => mesh.node === p.node))
  const peaks = meshes.map(() => 0)
  for (let frame = 0; frame <= Math.ceil(60 * clip.duration); frame++) {
    const panels = cloth.update(1 / 60, pose.sample(clip, frame / 60))
    panels.forEach((panel, i) => {
      const base = meshes[i].positions,
        current = panel.positions
      const spec = model.profile.panels[i]
      assert(panel.normals.every(Number.isFinite))
      for (let j = 0; j < current.length; j += 3) {
        const offset = Math.hypot(current[j] - base[j], current[j + 1] - base[j + 1], current[j + 2] - base[j + 2])
        assert(offset <= spec.travel + 1e-5)
        if (!spec.inverseMass[spec.particleByVertex[j / 3]]) assert(offset < 1e-5)
        peaks[i] = Math.max(peaks[i], offset)
      }
    })
  }
  console.log(
    'Peak offsets (mm) over',
    clip.duration,
    'seconds',
    Object.fromEntries(meshes.map((mesh, i) => [mesh.name, +(peaks[i] * 1000).toFixed(3)]))
  )
}

function modified(input, change) {
  const length = input.readUInt32LE(12)
  const doc = JSON.parse(input.toString('utf8', 20, 20 + length))
  change(doc)
  const json = Buffer.from(JSON.stringify(doc))
  const padded = (json.length + 3) & ~3
  const output = Buffer.concat([
    input.subarray(0, 20),
    json,
    Buffer.alloc(padded - json.length, 32),
    input.subarray(20 + length)
  ])
  output.writeUInt32LE(output.length, 8)
  output.writeUInt32LE(padded, 12)
  return output
}

for (const file of positionals) {
  const bytes = await readFile(file)
  const model = readStudioGLB(bytes)
  const cloth = createCloth(model)
  const report = verifyModel(model, cloth)
  reports.push(report)
  console.log(basename(file), report)
  if (values['full-take']) for (const clip of model.clips) verifyTake(model, clip)
  cloth.setFabric('Cotton')
  for (const panel of cloth.panels) {
    const spec = model.profile.panels.find((p) => p.node === panel.name)
    if (spec.selfCollisionDistance !== 0 && spec.inverseMass.some((w) => w > 0))
      assert(panel.collision?.faces > 0, 'Missing garment collision faces')
  }
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          doc.scenes[doc.scene ?? 0].extras.companionClothSolver.panels[0].selfCollisionDistance = 0.4
        })
      ),
    /solver/
  )
  assert.throws(() => cloth.update(1 / 60, new Float32Array([NaN])), /world matrices/)
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          doc.buffers[0].uri = 'linked.bin'
        })
      ),
    /External/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          doc.scenes[doc.scene ?? 0].extras.companionClothSolver.panels[0].inverseMass[0] = -1
        })
      ),
    /solver/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          const mesh = doc.meshes[doc.nodes.find((n) => n.mesh !== undefined).mesh]
          doc.accessors[mesh.primitives[0].attributes.POSITION].byteOffset = bytes.length
        })
      ),
    /attribute size/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          delete doc.nodes
        })
      ),
    /Studio GLB/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          doc.textures[0].source = 999
        })
      ),
    /texture/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          doc.images[0].uri = 'https://example.invalid/photo.jpg'
        })
      ),
    /External/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          const root = doc.nodes.find((node) => node.name === 'Hips')
          root.children = [doc.nodes.indexOf(root)]
        })
      ),
    /Invalid/
  )
  assert.throws(
    () =>
      readStudioGLB(
        modified(bytes, (doc) => {
          doc.nodes.find((node) => node.name === 'Hips').translation = [1e90, 0, 0]
        })
      ),
    /transform/
  )
}

if (!values['cpu-only']) await browserCheck()

async function browserCheck() {
  const { build } = await import('esbuild')
  const { chromium } = await import('playwright')
  const demo = resolve(values.example)
  assert((await readFile(resolve(demo, moduleName))).equals(await readFile(source)))
  if (values.zip) {
    const unzip = promisify(execFile)
    const archive = resolve(values.zip)
    const { stdout } = await unzip('unzip', ['-Z1', archive])
    const files = stdout.trim().split('\n')
    assert.deepEqual(
      files.sort(),
      [
        moduleName,
        'index.html',
        'demo.js',
        'demo.mjs',
        'controls.mjs',
        'renderer.mjs',
        'Avatar-credit.txt',
        'README.txt',
        'LICENSE.txt'
      ].sort()
    )
    for (const file of files) {
      const { stdout: packed } = await unzip('unzip', ['-p', archive, file], {
        encoding: 'buffer',
        maxBuffer: 160 * 1024 * 1024
      })
      assert(packed.equals(await readFile(resolve(demo, file))), 'Archive differs from tested file ' + file)
    }
  }
  const tmp = await mkdtemp(resolve(tmpdir(), 'portable-cloth-'))
  let browser
  try {
    const bundle = await build({
      entryPoints: [resolve(root, 'scripts/portable-cloth/browser.mjs')],
      format: 'iife',
      target: 'es2022',
      bundle: true,
      metafile: true,
      outfile: resolve(tmp, 'check.js')
    })
    assert(Object.keys(bundle.metafile.inputs).every((name) => !name.includes('node_modules/')))
    await writeFile(
      resolve(tmp, 'index.html'),
      '<input type=file><canvas width=440 height=440></canvas><script src="./check.js"></script>'
    )
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    })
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
    for (const [index, file] of positionals.entries()) {
      await page.locator('input').setInputFiles(resolve(file))
      const { report, changedPixels } = await page.evaluate(() =>
        globalThis.verifyFile(globalThis.document.querySelector('input').files[0])
      )
      assert.deepEqual(report, reports[index])
      console.log(basename(file), 'WebGL2 positions, normals, rendered pixels and cleanup passed')
      if (Object.keys(changedPixels).length)
        console.log('Changed pixels with substituted material inputs', changedPixels)
    }
    await page.goto(pathToFileURL(resolve(demo, 'index.html')).href)
    await page.waitForFunction(() => !globalThis.document.querySelector('fieldset').disabled)
    await page.waitForFunction(() => globalThis.document.querySelector('canvas').toDataURL().length > 25000)
    const canvas = page.locator('canvas')
    const before = await canvas.screenshot()
    await page.locator('#motion').selectOption({ label: 'Turn right' })
    await page.locator('#fabric').selectOption('Silk')
    await page.locator('#wind').fill('92')
    assert.equal(await page.locator('#level').textContent(), '92%')
    await page.locator('#back').click()
    await page.locator('#restart').click()
    await page.locator('#toggle').click()
    assert.equal(await page.locator('#toggle').textContent(), 'Play')
    assert(!(await canvas.screenshot()).equals(before))
    if (values.screenshots) await page.screenshot({ path: resolve(values.screenshots, 'Portable-cloth.png') })
    for (const [index, file] of positionals.entries()) {
      await page.locator('#file').setInputFiles(resolve(file))
      await page.waitForFunction(
        (name) => globalThis.document.querySelector('#name').textContent === name,
        basename(file)
      )
      await page.locator('#front').click()
      if (values.screenshots)
        await page.screenshot({ path: resolve(values.screenshots, 'Portable-' + (index + 1) + '.png') })
      await page.locator('#motion').selectOption({ label: 'Shoulder twist' })
    }
    await page
      .locator('#file')
      .setInputFiles({ name: 'invalid.glb', mimeType: 'model/gltf-binary', buffer: Buffer.alloc(30) })
    await page.waitForFunction(() => globalThis.document.querySelector('#status').textContent.includes('binary Studio'))
    assert.equal(await page.locator('#name').textContent(), basename(positionals.at(-1)))
    // The PNG header is valid but browser decoding must fail. Keep the
    // previous scene, motion and render loop usable even after GPU setup.
    const broken = modified(await readFile(positionals[0]), (doc) => {
      const map = doc.materials.find((m) => {
        const info = m.pbrMetallicRoughness?.baseColorTexture
        return info && doc.images[doc.textures[info.index].source].mimeType === 'image/png'
      }).pbrMetallicRoughness.baseColorTexture
      doc.bufferViews[doc.images[doc.textures[map.index].source].bufferView].byteLength = 33
    })
    await writeFile(resolve(tmp, 'truncated.glb'), broken)
    await page.locator('#file').setInputFiles(resolve(tmp, 'truncated.glb'))
    await page.waitForFunction(() => globalThis.document.querySelector('#status').textContent.includes('decode'))
    assert.equal(await page.locator('#name').textContent(), basename(positionals.at(-1)))
    await page.locator('#motion').selectOption({ label: 'Turn left' })
    await page.locator('#restart').click()
    await page.waitForFunction(() => globalThis.document.querySelector('canvas').toDataURL().length > 25000)
    await page.locator('#sample').click()
    await page.waitForFunction(() => globalThis.document.querySelector('#sample').hidden)
    assert.equal(await page.locator('#status').textContent(), '')
    await page.setViewportSize({ width: 390, height: 840 })
    assert(await page.evaluate(() => globalThis.document.body.scrollWidth <= globalThis.innerWidth))
    assert.deepEqual(problems, [])
    console.log('Portable WebGL2 demo verified offline')
  } finally {
    await browser?.close()
    await rm(tmp, { recursive: true, force: true })
  }
}

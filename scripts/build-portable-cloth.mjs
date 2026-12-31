// Assemble a local file:// example. The bundler is a build tool only.
// Both the distributed ES module and the compiled example run without packages.
import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { readStudioGLB } from '../packages/core/studio-assets/CompanionClothPortable.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values: args } = parseArgs({
  options: { glb: { type: 'string' }, example: { type: 'string' }, zip: { type: 'string' } }
})
if (!args.glb || !args.example) throw new Error('Provide --glb STUDIO_GLB --example OUTPUT and optionally --zip FILE')
const source = resolve(root, 'scripts/portable-cloth')
const common = resolve(root, 'scripts/engine-cloth')
const example = resolve(args.example)
const avatar = await readFile(args.glb)
const model = readStudioGLB(avatar)
if (!model.profile.panels.some((p) => p.inverseMass.some((w) => w > 0)))
  throw new Error('Choose a Studio or Workshop export with movable clothing as the initial example.')
await mkdir(example, { recursive: true })
const html = await readFile(resolve(common, 'index.html'), 'utf8')
await writeFile(
  resolve(example, 'index.html'),
  html.replaceAll('Three.js', 'WebGL 2').replace('DATA_GLB_BASE64', avatar.toString('base64'))
)
for (const name of ['demo.mjs', 'renderer.mjs']) {
  const code = (await readFile(resolve(source, name), 'utf8'))
    .replace('../../packages/core/studio-assets/', './')
    .replace('../engine-cloth/', './')
  await writeFile(resolve(example, name), code)
}
const moduleName = 'CompanionClothPortable.mjs'
const files = [
  [resolve(root, 'packages/core/studio-assets', moduleName), moduleName],
  [resolve(common, 'controls.mjs'), 'controls.mjs'],
  [resolve(source, 'README.txt'), 'README.txt'],
  [resolve(root, 'LICENSE'), 'LICENSE.txt']
]
for (const [from, to] of files) await copyFile(from, resolve(example, to))
await writeFile(
  resolve(example, 'Avatar-credit.txt'),
  (model.document.asset.copyright || 'User-supplied Studio GLB. Check terms before sharing.') + '\n'
)
const bundle = await build({
  entryPoints: [resolve(example, 'demo.mjs')],
  format: 'iife',
  target: 'es2022',
  bundle: true,
  minify: true,
  metafile: true,
  outfile: resolve(example, 'demo.js')
})
const allowed = ['demo.mjs', 'controls.mjs', 'renderer.mjs', moduleName].map((name) => resolve(example, name))
if (
  Object.keys(bundle.metafile.inputs).some((file) => !allowed.includes(resolve(file))) ||
  Object.values(bundle.metafile.outputs).some((item) => item.imports.length)
)
  throw new Error('Unexpected dependency in portable WebGL example.')
if (args.zip) {
  const archive = resolve(args.zip)
  const names = [
    ...files.map(([, name]) => name),
    'Avatar-credit.txt',
    'index.html',
    'demo.mjs',
    'renderer.mjs',
    'demo.js'
  ]
  const { stdout: compressed } = await promisify(execFile)('zip', ['-q', '-X', '-', ...names], {
    cwd: example,
    encoding: 'buffer',
    maxBuffer: 160 * 1024 * 1024
  })
  await writeFile(archive, compressed)
  console.log('Portable WebGL example archived at', archive)
}

// Build a self-contained file:// example in a separate directory. PlayCanvas
// is provided by the caller, so no extra project install or asset pack is needed.
import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values: args } = parseArgs({
  options: {
    playcanvas: { type: 'string' },
    glb: { type: 'string' },
    example: { type: 'string' },
    zip: { type: 'string' }
  }
})
if (!args.playcanvas || !args.glb || !args.example)
  throw new Error('Provide --playcanvas NODE_MODULES --glb STUDIO_GLB --example OUTPUT and optionally --zip FILE')
const modules = resolve(args.playcanvas)
const source = resolve(root, 'scripts/playcanvas-cloth')
const common = resolve(root, 'scripts/engine-cloth')
const example = resolve(args.example)
const avatar = await readFile(args.glb)
if (avatar.toString('ascii', 0, 4) !== 'glTF' || avatar.length > 96 * 1024 * 1024)
  throw new Error('Choose a local Studio GLB up to 96 MiB.')
const header = JSON.parse(avatar.toString('utf8', 20, 20 + avatar.readUInt32LE(12)))
const panels = header.scenes[header.scene ?? 0].extras?.companionClothSolver?.panels
if (!panels?.some((p) => p.inverseMass?.some((w) => w > 0)))
  throw new Error('Choose a Studio or Workshop export with movable clothing as the initial example.')
await mkdir(example, { recursive: true })
const html = await readFile(resolve(common, 'index.html'), 'utf8')
await writeFile(
  resolve(example, 'index.html'),
  html.replaceAll('Three.js', 'PlayCanvas').replace('DATA_GLB_BASE64', avatar.toString('base64'))
)
const entry = (await readFile(resolve(source, 'demo.mjs'), 'utf8'))
  .replace('../../packages/core/studio-assets/', './')
  .replace('../engine-cloth/', './')
await writeFile(resolve(example, 'demo.mjs'), entry)
const moduleName = 'CompanionClothPlayCanvas.mjs'
const files = [
  [resolve(root, 'packages/core/studio-assets', moduleName), moduleName],
  [resolve(common, 'controls.mjs'), 'controls.mjs'],
  [resolve(source, 'README.txt'), 'README.txt'],
  [resolve(root, 'LICENSE'), 'LICENSE.txt'],
  [resolve(modules, 'playcanvas/LICENSE'), 'LICENSE-PlayCanvas.txt']
]
for (const [from, to] of files) await copyFile(from, resolve(example, to))
await writeFile(
  resolve(example, 'Avatar-credit.txt'),
  (header.asset.copyright || 'User-supplied Studio GLB. Check terms before sharing.') + '\n'
)
const result = await build({
  entryPoints: [resolve(example, 'demo.mjs')],
  alias: { playcanvas: resolve(modules, 'playcanvas') },
  format: 'iife',
  target: 'es2022',
  bundle: true,
  minify: true,
  metafile: true,
  outfile: resolve(example, 'demo.js')
})
if (Object.keys(result.metafile.inputs).some((path) => /node_modules\/(three|@babylonjs)\//.test(path)))
  throw new Error('Unexpected engine dependency in standalone example.')
if (args.zip) {
  const archive = resolve(args.zip)
  // Feed only the intended files to the archiver. Never include unrelated
  // user assets or browser outputs from the surrounding scratch directory.
  const names = [...files.map(([, name]) => name), 'Avatar-credit.txt', 'index.html', 'demo.mjs', 'demo.js']
  const { stdout: compressed } = await promisify(execFile)('zip', ['-q', '-X', '-', ...names], {
    cwd: example,
    encoding: 'buffer',
    maxBuffer: 160 * 1024 * 1024
  })
  await writeFile(archive, compressed)
  console.log('PlayCanvas project archived at', archive)
}

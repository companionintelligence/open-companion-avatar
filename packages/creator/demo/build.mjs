import { offlineEditor } from './bundle.mjs'
import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { outfile: { type: 'string' } } })
const base = dirname(fileURLToPath(import.meta.url))
const outfile = values.outfile ? resolve(values.outfile) : resolve(base, '../dist/index.html')
const page = await offlineEditor()
await mkdir(dirname(outfile), { recursive: true })
await writeFile(outfile, page)
console.log('Built ' + outfile)

// A separate ESM entry keeps the host's Three.js instance and types intact.
if (!values.outfile) {
  const creator = await readFile(resolve(base, '../LICENSE'), 'utf8')
  await build({
    stdin: {
      contents: "export * from './index.ts'; export { exportVrm } from './vrm.ts'",
      resolveDir: resolve(base, '../src'),
      loader: 'ts'
    },
    outfile: resolve(base, '../dist/creator.mjs'),
    banner: { js: '/*!\n' + creator + '\n*/' },
    target: 'es2022',
    format: 'esm',
    bundle: true,
    external: ['three', 'three/*']
  })
}

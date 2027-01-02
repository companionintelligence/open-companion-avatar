import { mkdirSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = dirname(fileURLToPath(import.meta.url))
const entry = join(root, 'src/index.ts')
const dist = join(root, 'dist')

// Follow source dependencies for type checking. Emit declarations only
// for this package, keeping private engine and scene types out of the API.
const program = ts.createProgram([entry], {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  skipLibCheck: true,
  resolveJsonModule: true,
  allowImportingTsExtensions: true,
  declaration: true,
  emitDeclarationOnly: true
})
const files = new Map()
const diagnostics = ts.getPreEmitDiagnostics(program)
const result = program.emit(undefined, (file, text) => {
  // TypeScript writes every path with forward slashes, on Windows too.
  if (resolve(dirname(file)) === dirname(entry)) files.set(basename(file), text)
})
if (diagnostics.length || result.diagnostics.length) {
  throw new Error(
    ts.formatDiagnostics([...diagnostics, ...result.diagnostics], {
      getCurrentDirectory: () => root,
      getCanonicalFileName: (name) => name,
      getNewLine: () => '\n'
    })
  )
}
if (!files.has('index.d.ts')) throw new Error('Missing entry declarations')

const bundle = await build({
  absWorkingDir: root,
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  external: ['three'],
  // The engine only needs GLTFLoader from this barrel. Importing every
  // add-on would pull WebGLRenderer into a WebGPU host.
  alias: {
    'three/examples/jsm/Addons.js': 'three/examples/jsm/loaders/GLTFLoader.js'
  },
  write: false
})
files.set('index.js', bundle.outputFiles[0].contents)
mkdirSync(dist, { recursive: true })
for (const [file, data] of files) writeFileSync(join(dist, file), data)

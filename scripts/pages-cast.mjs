// Keep the worker, its import graph and the matching WebAssembly binaries together.
// The package is dynamically imported only after a visitor opts in to Live cast.
import { cpSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const source = resolve('node_modules/phonon-tts')
const { version } = JSON.parse(readFileSync(resolve(source, 'package.json'), 'utf8'))
const runtime = resolve(process.argv.includes('--dev') ? 'public' : 'dist', 'assets/phonon-' + version)
for (const name of readdirSync(source)) {
  if (name.endsWith('.js') || name.startsWith('LICENSE') || ['THIRD_PARTY_LICENSES.md', 'gpu', 'wasm'].includes(name)) {
    cpSync(resolve(source, name), resolve(runtime, name), { recursive: true })
  }
}

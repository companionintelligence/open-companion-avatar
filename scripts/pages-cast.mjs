// Keep the worker, its import graph and the matching WebAssembly binaries together.
// The package is dynamically imported only after a visitor opts in to Live cast.
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

// Only the website speaks with these voices (hosted() in apps/web/src/ensemble/inference.ts). The phone and desktop
// apps go without the 70 MB. Tauri sets its variable when somebody builds the desktop app without a workflow.
const { VITE_XR_PACKAGE, VITE_MOBILE_STORE_BUILD, TAURI_ENV_PLATFORM } = process.env
if (['mobile', 'desktop'].includes(VITE_XR_PACKAGE) || VITE_MOBILE_STORE_BUILD === 'true' || TAURI_ENV_PLATFORM) {
  rmSync(resolve('dist/assets/cast-31m-a924866'), { recursive: true })
  process.exit()
}

const source = resolve('node_modules/phonon-tts')
const { version } = JSON.parse(readFileSync(resolve(source, 'package.json'), 'utf8'))
const runtime = resolve('dist/assets/phonon-' + version)
for (const name of readdirSync(source)) {
  if (name.endsWith('.js') || name.startsWith('LICENSE') || ['THIRD_PARTY_LICENSES.md', 'gpu', 'wasm'].includes(name)) {
    cpSync(resolve(source, name), resolve(runtime, name), { recursive: true })
  }
}

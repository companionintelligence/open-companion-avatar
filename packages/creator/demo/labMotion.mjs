import { readFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Optional standalone distribution. When omitted, cards, posing, animation
// playback and all other features still work without a model.
export async function motionFiles() {
  const weights = 'sprongmotion-14m-v1.gguf'
  for (const base of ['../motion/', '../../core/studio-assets/']) {
    const path = (file) => new URL(base + file, import.meta.url)
    if (
      !(await access(path(weights)).then(
        () => true,
        () => false,
      ))
    )
      continue
    const worker = await build({
      entryPoints: [fileURLToPath(new URL('labWorker.ts', import.meta.url))],
      platform: 'browser',
      target: 'es2022',
      write: false,
      bundle: true,
      minify: true,
    })
    const read = (file) => readFile(path(file), 'base64')
    const [simd, plain, model, ...terms] = await Promise.all([
      read('sprongmotion.wasm'),
      read('sprongmotion-plain.wasm'),
      read(weights),
      ...['NOTICE-model.txt', 'NOTICE-runtime.txt', 'LICENSE.txt'].map((f) =>
        readFile(path(f), 'utf8'),
      ),
    ])
    return (
      '<script id="motion-pack" type="application/json">' +
      JSON.stringify({ simd, plain, model, terms, worker: worker.outputFiles[0].text }).replaceAll(
        '<',
        '\\u003c',
      ) +
      '</script>'
    )
  }
  return ''
}

import { readFile, access } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { basename, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Accept an optional local distribution. Nothing is fetched on build or at runtime.
// A host app that has the large files already hands them over when asked (hostFile.ts), and the page only names them.
export async function visionFiles(hosted = false) {
  const base = dirname(fileURLToPath(import.meta.url))
  const local = resolve(base, '../vision')
  const files = await access(resolve(local, 'pose_landmarker_lite.task')).then(
    () => local,
    () => undefined
  )
  const assets = files ?? resolve(base, '../../core/studio-assets')
  const code = files ?? resolve(base, '../../core/node_modules/@mediapipe/tasks-vision')
  if (
    !files &&
    !(await access(resolve(assets, 'pose_landmarker_lite.task')).then(
      () => true,
      () => false
    ))
  )
    return ''
  const binary = async (f) => gzipSync(await readFile(f), { level: 4 }).toString('base64')
  const script = await binary(resolve(code, 'vision_bundle.mjs'))
  const loader = await binary(resolve(code, 'wasm/vision_wasm_internal.js'))
  const large = async (f) => (hosted ? { file: basename(f) } : binary(f))
  const wasm = await large(resolve(code, 'wasm/vision_wasm_internal.wasm'))
  const task = await large(resolve(assets, 'pose_landmarker_lite.task'))
  const face = await large(resolve(assets, 'face_landmarker.task')).catch((e) => {
    if (e.code === 'ENOENT') return undefined
    throw e
  })
  const notices = await Promise.all(
    ['NOTICE-vision.txt', 'LICENSE.txt'].map((f) => readFile(resolve(assets, f), 'utf8'))
  )
  return (
    '<script id="pose-data" type="application/json">' +
    JSON.stringify({ script, loader, wasm, task, face, notices }) +
    '</script>'
  )
}

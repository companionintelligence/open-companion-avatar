import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { expect, it } from 'vitest'

import { downloadGroup } from './phone-files.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const record = JSON.parse(readFileSync(join(root, 'apps/mobile/website-files.json'), 'utf8'))

/** What the website serves at a path, from the folders scripts/pack-assets.mjs and Vite take it from. */
function served(path) {
  const part = /^assets\/studio-v1\/motion-(\d)\.bin$/.exec(path)
  if (part) {
    const model = readFileSync(join(root, 'packages/core/studio-assets/sprongmotion-14m-v1.gguf'))
    const split = 16 * 1024 * 1024
    return part[1] === '0' ? model.subarray(0, split) : model.subarray(split)
  }
  const places = [path, join('apps/web/public', path), path.replace('assets/studio-v1', 'packages/core/studio-assets')]
  const place = places.map((name) => join(root, name)).find(existsSync)
  return place && readFileSync(place)
}

// Phones that have the app go on asking for the files of their version. Give a changed file a new name, and keep the old.
it('keeps every file that a released phone app downloads from the website, as it was', () => {
  const paths = Object.keys(record)
  expect(paths.length).toBeGreaterThan(100)
  const lost = paths.filter((path) => {
    const bytes = served(path)
    return !bytes || createHash('sha256').update(bytes).digest('base64') !== record[path]
  })
  expect(lost).toEqual([])
  expect(paths.filter((path) => !downloadGroup(path))).toEqual([])
})

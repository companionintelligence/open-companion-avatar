// Produce an editable, animated cast without a browser or a graphics device.
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  isCreature,
  withPack,
  examplePacks,
  families,
  outfits,
  starter,
  randomRecipe,
  exportGlb
} from '../dist/creator.mjs'

const {
  values: { out, seed, validator, matrix }
} = parseArgs({
  options: {
    out: { type: 'string' },
    seed: { type: 'string' },
    validator: { type: 'string' },
    matrix: { type: 'boolean' }
  }
})
if (!out) throw new Error('Pass --out followed by a new directory for your characters.')
const check = validator ? (await import(pathToFileURL(resolve(validator)).href)).default : undefined
// Three's binary exporter expects the browser FileReader event for Blob data.
// Confine the adapter to this CLI process.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend?.()
  }
}
await mkdir(out, { recursive: false })
const write = (name, bytes) => writeFile(join(out, name), bytes, { flag: 'wx' })
await write('LICENSE', await readFile(new URL('../LICENSE', import.meta.url)))
for (const family of families) {
  const r = seed === undefined ? starter(family) : randomRecipe(family, seed + '/' + family)
  const cast = matrix
    ? [
        ...outfits.map((outfit) => [outfit, { ...r, outfit }]),
        ...(isCreature(family)
          ? []
          : [
              ...['wrap', 'braids'].map((hair) => [hair, { ...r, hair }]),
              ['seated', { ...r, seated: true }],
              ...examplePacks.map((pack, i) => ['pack-' + (i + 1), withPack(r, pack)])
            ])
      ]
    : [['', r]]
  for (const [variant, recipe] of cast) {
    const name = family + (variant ? '-' + variant : '')
    const bytes = new Uint8Array(await exportGlb(recipe, true))
    if (check) {
      const { issues } = await check.validateBytes(bytes, { uri: name + '.glb', maxIssues: 10 })
      if (issues.numErrors || issues.numWarnings) throw new Error(name + ' ' + JSON.stringify(issues.messages))
    }
    await write(name + '.json', JSON.stringify(recipe, null, 2) + '\n')
    await write(name + '.glb', bytes)
    console.log(name, bytes.length, check ? 'validated' : 'written')
  }
}

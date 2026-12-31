// Offline smoke test and optional cropped UV inspection sheet.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { argv } from 'node:process'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const maps = JSON.parse(readFileSync(new URL('maps.json', import.meta.url), 'utf8'))
assert.equal(Object.keys(maps).length, 36)
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../../src/realMakeup.ts', import.meta.url))],
  format: 'iife',
  globalName: 'makeup',
  bundle: true,
  write: false
})
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] })
try {
  const page = await browser.newPage({ offline: true })
  await page.addScriptTag({ content: outputFiles[0].text })
  const sheet = await page.evaluate(async (maps) => {
    const source = document.createElement('canvas')
    source.width = source.height = 2048
    const ctx = source.getContext('2d', { willReadFrequently: true })
    const proof = document.createElement('canvas')
    proof.width = 400 * 3
    proof.height = 380 * 2
    const preview = proof.getContext('2d')
    const paint = window.makeup.paintMakeup
    const cases = {
      young_african_female: { lipstick: '#bc445e', blush: '#e46072', shadow: '#a968cc', eyeliner: true },
      young_asian_female: { lipstick: '#91344d', blush: '#ed4070', shadow: '#704fba', eyeliner: true },
      middleage_caucasian_female: { lipstick: '#b3234f', blush: '#f67175', freckles: true },
      young_caucasian_male: { facialHair: 'moustache', hairColor: '#382318', freckles: true },
      middleage_african_male: { facialHair: 'beard', hairColor: '#161310' },
      old_asian_male: { facialHair: 'beard', hairColor: '#282221', age: 98 }
    }
    for (const [key, url] of Object.entries(maps)) {
      const img = new Image()
      img.src = url
      await img.decode()
      if (img.width !== 2048 || img.height !== 2048) throw Error('Bad map ' + key)
      // The skirt exposes skin above the knee. Guard against clipping this
      // region to the flat background that the packer uses under clothing.
      if (!key.endsWith('.normal')) {
        ctx.drawImage(img, 0, 0)
        const thigh = ctx.getImageData(996, 1383, 28, 28).data
        const samples = new Set()
        for (let p = 0; p < thigh.length; p += 4) samples.add(thigh[p] * 65536 + thigh[p + 1] * 256 + thigh[p + 2])
        if (samples.size < 5) throw Error('Missing upper knee texture on ' + key)
      }
      if (!key.endsWith('.normal') && !(key + '.normal' in maps)) throw Error('Missing normal ' + key)
      const settings = cases[key]
      if (!settings) continue
      const region = () => ctx.getImageData(1640, 858, 380, 400).data
      const run = (recipe) => {
        ctx.drawImage(img, 0, 0)
        paint(ctx, recipe)
        if (!ctx.getTransform().isIdentity || ctx.globalAlpha !== 1) throw Error('Canvas state leaked')
        return region()
      }
      const bare = run({})
      const a = run(settings)
      const b = run(settings)
      let changes = 0
      for (let i = 0; i < a.length; i += 4) {
        const x = Math.abs(200 - Math.floor(i / (4 * 380)))
        const y = 130 + ((i / 4) % 380)
        for (let c = 0; c < 3; c++) {
          if (a[i + c] !== b[i + c]) throw Error('Unstable makeup ' + key)
          if (a[i + c] === bare[i + c]) continue
          if (x > 192 || y < 150 || y > 506) throw Error('Paint escaped face ' + key)
          changes++
        }
      }
      if (changes < 1000) throw Error('Missing skin edits ' + key)
      const index = Object.keys(cases).indexOf(key)
      preview.setTransform(0, 1, -1, 0, 400 * (1 + (index % 3)), 380 * Math.floor(index / 3))
      preview.drawImage(source, 1640, 858, 380, 400, 0, 0, 380, 400)
    }
    return proof.toDataURL()
  }, maps)
  if (argv[2]) writeFileSync(argv[2], Buffer.from(sheet.split(',')[1], 'base64'))
} finally {
  await browser.close()
}

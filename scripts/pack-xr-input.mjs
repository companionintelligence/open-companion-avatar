// Run `npm pack @webxr-input-profiles/assets@1.0.20` outside the repo, then
// `node scripts/pack-xr-input.mjs /path/to/webxr-input-profiles-assets-1.0.20.tgz`.
// Verify before extraction and extract only selected files. No package installation.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const integrity = 'V/8NB4Ywgm//TBVMgo0TgJ9DtxsBoo0iiaF8AdfiP0F0cgbwkuQycEZAIOsplyd/iZ8L3mrFYNJBC6rzQb4tJA=='
const profiles = ['generic-hand', 'generic-trigger', 'meta-quest-touch-plus', 'pico-4', 'pico-4u', 'pico-g2', 'pico-neo2', 'pico-neo3']
const archive = process.argv[2]
if (!archive || createHash('sha512').update(readFileSync(archive)).digest('base64') !== integrity)
  throw new Error('Expected the official @webxr-input-profiles/assets 1.0.20 npm archive.')
const destination = fileURLToPath(new URL('../apps/web/public/xr-input/', import.meta.url))
mkdirSync(destination, { recursive: true })
const extract = (...names) => execFileSync('tar', ['-xzf', archive, '-C', destination, ...names])
extract('--strip-components=1', 'package/LICENSE.md')
extract('--strip-components=3', ...profiles.map((name) => 'package/dist/profiles/' + name))
const upstream = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/dist/profiles/profilesList.json'], { encoding: 'utf8' }))
const index = Object.fromEntries(profiles.map((name) => [name, upstream[name]]))
writeFileSync(destination + 'profilesList.json', JSON.stringify(index, null, 2) + '\n')

#!/usr/bin/env node
/**
 * Makes the web build small enough for a phone. build-store-web.mjs runs it on apps/web/dist.
 *
 *   node apps/mobile/scripts/trim-phone.mjs [dist] [--write]
 *
 * It leaves the files of scripts/phone-files.mjs to the website and lists them in index.html, swaps the offline editor
 * for one that borrows the app's own models, and drops the headset controllers, which a phone's web view has no use for.
 * --write accepts new files into website-files.json.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

import { offlineEditor } from '../../../packages/creator/demo/bundle.mjs'
import { downloadGroup, groups, origin } from '../../../scripts/phone-files.mjs'

/** Google Play warns people on mobile data above 200 MB. The app's own code takes a few of those. */
const LIMIT = 195_000_000
const record = fileURLToPath(new URL('../website-files.json', import.meta.url))
const args = process.argv.slice(2)
const dist = resolve(args.find((arg) => !arg.startsWith('--')) ?? fileURLToPath(new URL('../../web/dist', import.meta.url)))

const list = () =>
  readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dist.length + 1).split('\\').join('/'))
    .sort()
const sum = (files) => files.reduce((bytes, file) => bytes + statSync(join(dist, file)).size, 0)

const index = join(dist, 'index.html')
const html = readFileSync(index, 'utf8')
if (html.includes('id="phone-downloads"')) throw new Error('This build is trimmed already: ' + dist)
const before = sum(list())

const files = {}
for (const file of list()) {
  const group = downloadGroup(file)
  if (!group) continue
  if (!/^[\w./-]+$/.test(file)) throw new Error('An address would have to be escaped: ' + file)
  const bytes = readFileSync(join(dist, file))
  files['/' + file] = [createHash('sha256').update(bytes).digest('base64'), bytes.length, group]
}
for (const group of Object.keys(groups))
  if (!Object.values(files).some((file) => file[2] === group)) throw new Error('Nothing to download for ' + group)

// An installed app goes on asking for the files of its version, so the website has to keep every one of them.
const known = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : {}
const fresh = Object.entries(files).filter(([path, [sha]]) => known[path.slice(1)] !== sha)
const changed = fresh.filter(([path]) => known[path.slice(1)])
if (changed.length) throw new Error('A changed file needs a new name, or installed apps lose it: ' + changed.map(([path]) => path).join(', '))
if (fresh.length) {
  if (!args.includes('--write'))
    throw new Error(`${fresh.length} file(s) are not in apps/mobile/website-files.json, such as ${fresh[0][0]}. Run trim-phone.mjs with --write on a new build and commit it.`)
  const all = { ...known, ...Object.fromEntries(fresh.map(([path, [sha]]) => [path.slice(1), sha])) }
  writeFileSync(record, JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2) + '\n')
}

const editor = join(dist, 'assets/studio-v1/avatar-workshop.html')
if (!existsSync(editor)) throw new Error('No Workshop page')
const page = await offlineEditor({ hosted: true })
if (page.length > statSync(editor).size / 2) throw new Error('The Workshop page still carries its models')
writeFileSync(editor, page)

for (const path of Object.keys(files)) rmSync(join(dist, path))
rmSync(join(dist, 'xr-input'), { recursive: true })
const controllers = /\s*<meta name="ci-avatar-xr-input"[^>]*>/
if (!controllers.test(html)) throw new Error('No controller folder in index.html')
// Before the first script, which asks for files.
const manifest = JSON.stringify({ origin, groups, files }).replaceAll('<', '\\u003c')
writeFileSync(
  index,
  html
    .replace(controllers, '')
    .replace(/<meta charset="UTF-8" \/>/i, (charset) => `${charset}\n    <script type="application/json" id="phone-downloads">${manifest}</script>`)
)
if (!readFileSync(index, 'utf8').includes('id="phone-downloads"')) throw new Error('Could not list the downloads in index.html')

const after = list()
const zipped = after.reduce((bytes, file) => {
  const data = readFileSync(join(dist, file))
  return bytes + Math.min(data.length, deflateRawSync(data).length)
}, 0)
const mb = (bytes) => (bytes / 1e6).toFixed(1) + ' MB'
const later = Object.values(files).reduce((bytes, file) => bytes + file[1], 0)
console.log(`[trim-phone] ${mb(before)} → ${mb(sum(after))}, ${mb(zipped)} zipped. ${Object.keys(files).length} files (${mb(later)}) download on first use.`)
if (zipped > LIMIT) throw new Error(`The phone app is ${mb(zipped)} zipped, over the limit of ${mb(LIMIT)}.`)

// This is a private, offline QA tool. Never append the generated HTML to a public build.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const output = process.argv[2]
if (!output?.endsWith('.html')) throw Error('Specify a new private .html file for the rig preview.')
const file = (path) => new URL(path, import.meta.url)
const bundle = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false,
    target: 'es2022',
    minify: 'esbuild',
    lib: { entry: fileURLToPath(file('panel.js')), formats: ['iife'], name: 'JuneStudio' }
  }
})
const script = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(
  (item) => item.type === 'chunk' && item.isEntry
)
const model = await readFile(file('../../../../assets/avatars/rocketbox/Female_Adult_07.hd.glb'))
const html = await readFile(file('index.html'), 'utf8')
await writeFile(
  output,
  html
    .replace('<!-- rig -->', () => model.toString('base64'))
    .replace('<!-- code -->', () => script.code.replace(/<\/script/gi, '<\\/script')),
  { flag: 'wx', mode: 0o600 }
)

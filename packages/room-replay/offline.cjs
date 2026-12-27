// Run after pnpm install. Produce a local, portable, single-page walkthrough with the licensed harbour cast.
const { buildSync } = require('../harbour/node_modules/esbuild')
const { readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const file = (name) => readFileSync(path.join(root, name), 'utf8')
const result = buildSync({
  stdin: {
    contents:
      "import {createRoot} from 'react-dom/client';import {AvatarReplay} from './src/room-replay/AvatarReplay';createRoot(document.getElementById('root')).render(<AvatarReplay standalone/>);",
    resolveDir: path.join(root, 'apps/web'),
    loader: 'tsx'
  },
  bundle: true,
  write: false,
  minify: true,
  legalComments: 'inline',
  outdir: 'out',
  jsx: 'automatic',
  loader: { '.glb': 'dataurl', '.mp3': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false', 'import.meta.env': '{}' }
})
const data = (ext) => result.outputFiles.find((f) => f.path.endsWith(ext)).text
const notices = [
  file('LICENSE'),
  file('packages/harbour/assets/CREDITS.txt'),
  file('apps/web/node_modules/three/LICENSE'),
  file('apps/web/node_modules/react/LICENSE')
]
  .join('\n')
  .replaceAll('--', '—')
writeFileSync(
  process.argv[2] || 'Room-Replay.html',
  '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Room replay · Companion Avatar</title><!--\n' +
    notices +
    '\n--><style>body{margin:0}' +
    data('.css') +
    '</style><div id="root"></div><script>' +
    data('.js').replaceAll('</script', '<\\/script') +
    '</script></html>'
)

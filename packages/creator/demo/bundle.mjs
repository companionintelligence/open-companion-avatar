// The same offline file goes to standalone users and every host app.
import { motionFiles } from './labMotion.mjs'
import { sharedPlugin } from './sharedData.mjs'
import { visionFiles } from './vision.mjs'
import { Buffer } from 'node:buffer'
import { build } from 'esbuild'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const base = dirname(fileURLToPath(import.meta.url))
/**
 * With `hosted`, the page asks the app around it for the large models and imports the data they share (sharedData.mjs).
 * It is no longer a file to use on its own.
 */
export async function offlineEditor({ hosted = false } = {}) {
  const [html, style, three, creator, vision, output, live, viewer, motion, labStyle] =
    await Promise.all([
      readFile(resolve(base, 'workshop.html'), 'utf8'),
      readFile(resolve(base, 'workshop.css'), 'utf8'),
      readFile(new URL('../LICENSE', import.meta.resolve('three')), 'utf8'),
      readFile(resolve(base, '../LICENSE'), 'utf8'),
      visionFiles(hosted),
      build({
        entryPoints: [resolve(base, 'workshop.ts')],
        target: 'es2022',
        bundle: true,
        write: false,
        format: hosted ? 'esm' : 'iife',
        plugins: hosted ? [sharedPlugin] : [],
        platform: 'browser',
        minify: true,
        legalComments: 'inline',
      }),
      readFile(resolve(base, 'live.html'), 'utf8'),
      build({
        entryPoints: [resolve(base, 'live.ts')],
        target: 'es2022',
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        minify: true,
        legalComments: 'inline',
      }),
      motionFiles(hosted),
      readFile(resolve(base, 'lab.css'), 'utf8'),
    ])
  const cards = {}
  for (const name of (await readdir(resolve(base, 'portraits'))).sort()) {
    if (!/^[a-z-]+\.webp$/.test(name)) continue
    cards[name.slice(0, -5)] =
      'data:image/webp;base64,' +
      (await readFile(resolve(base, 'portraits', name))).toString('base64')
  }
  const script = output.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const code = viewer.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const player = live.replace(
    '/* runtime */',
    () => '/*!\n' + creator + '\n' + three + '\n*/\n' + code,
  )
  const shell = hosted
    ? html.replace("script-src 'unsafe-inline'", "script-src 'self' 'unsafe-inline'").replace('<script>', '<script type="module">')
    : html
  const page = shell
    .replace(
      '<!-- pose -->',
      () =>
        motion +
        vision +
        '<script id="catalog-images" type="application/json">' +
        JSON.stringify(cards) +
        '</script>' +
        '<script type="application/octet-stream" id="offline-player">' +
        Buffer.from(player).toString('base64') +
        '</script>',
    )
    .replace('/* style */', () => style + '\n' + labStyle)
    .replace('/* runtime */', () => '/*!\n' + creator + '\n' + three + '\n*/\n' + script)
  return page
}

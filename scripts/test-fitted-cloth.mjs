// Exercise the exported fitted outfit after loading it in each actual host.
// Use a local GLB from check:face. No bundler output or test media is saved.
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('..', import.meta.url))
const { values, positionals } = parseArgs({
  options: { babylon: { type: 'string' }, playcanvas: { type: 'string' } },
  allowPositionals: true
})
assert(
  values.babylon && values.playcanvas && positionals.length,
  'Provide --babylon NODE_MODULES --playcanvas NODE_MODULES and a fitted Workshop GLB'
)
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] })
try {
  for (const host of ['engine', 'playcanvas']) {
    const page = await browser.newPage({ offline: true })
    const errors = []
    page.on('request', (req) => {
      if (/^https?:/.test(req.url())) errors.push('Unexpected external request')
    })
    page.on('pageerror', (err) => errors.push(err.message))
    const bundle = await build({
      entryPoints: [resolve(root, 'scripts', host + '-cloth/check.mjs')],
      nodePaths: [resolve(values.babylon), resolve(values.playcanvas), resolve(root, 'packages/core/node_modules')],
      bundle: true,
      format: 'iife',
      target: 'es2022',
      write: false
    })
    await page.setContent('<canvas></canvas><input type=file>')
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    for (const file of positionals) {
      await page.locator('input').setInputFiles(resolve(file))
      const report = await page.evaluate(async (host) => {
        const source = globalThis.document.querySelector('input').files[0]
        return host === 'engine'
          ? globalThis.verify(await source.arrayBuffer(), true)
          : globalThis.verifyFile(source, true)
      }, host)
      console.log(host, report)
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}

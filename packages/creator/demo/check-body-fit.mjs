// Two interleaved sets of views around the same upright subject. Print
// aggregate measurements only. Each set is segmented and normalized separately.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { visionFiles } from './vision.mjs'

const files = process.argv.slice(2)
if (files.length < 8 || files.length > 24 || files.length % 2)
  throw Error('Pass 8–24 evenly spaced views, front first, with an even total.')
const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    contents: `
import { photos } from './photographs'
import { fitBuild, bodyMeasurements } from '../src/portraitBuild'
import { people, isRecipe } from '../src/recipes'
window.measure = async ({person, mode}) => {
  const source = people.find(p => p.name === person)?.recipe
  if (!source) throw Error('Choose a known human.')
  const read = id => photos([...document.querySelector(id).files], mode, () => {})
  const {recipe,views} = fitBuild(source,await read('#fit'))
  if(!isRecipe(recipe)) throw Error('Recipe validation failed.')
  const other = await read('#test')
  const test = bodyMeasurements(other, Math.PI / other.length)
  const before = test.loss(source,true), after = test.loss(recipe,true)
  if(!Number.isFinite(before + after)) throw Error('Incomplete body projection.')
  return {training: views, heldOut: test.views, widthMAEPercentOfHeight: {before,after}}
}
`,
  },
  platform: 'browser',
  write: false,
  bundle: true,
})
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] })
try {
  const page = await browser.newPage({ offline: true })
  const errors = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Unexpected network request')
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setContent(
    (await visionFiles()) +
      '<input id="fit" type="file" multiple><input id="test" type="file" multiple>',
  )
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.setInputFiles(
    '#fit',
    files.filter((_, i) => i % 2 === 0),
  )
  await page.setInputFiles(
    '#test',
    files.filter((_, i) => i % 2 === 1),
  )
  const data = await page.evaluate((input) => window.measure(input), {
    person: process.env.FIT_PERSON ?? 'Jonah',
    mode: process.env.FIT_MASK ?? 'auto',
  })
  if (errors.length) throw Error(errors.join('\n'))
  console.log(JSON.stringify(data, null, 2))
} finally {
  await browser.close()
}

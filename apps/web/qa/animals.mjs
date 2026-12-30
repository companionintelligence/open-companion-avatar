// Browser acceptance of the shipped animal. Match the real GLB's indexed
// draws, so a fallback human or a hidden cat cannot pass by label alone.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const port = Number(process.env.PORT)
assert(Number.isInteger(port) && port > 0 && port < 65536, 'Set PORT to a local app server')
const origin = 'http://127.0.0.1:' + port
const folder = process.env.ARTIFACTS
if (folder) await mkdir(folder, { recursive: true })
const source = '/assets/avatars/maine-coon-cat-rigged.glb'
const cat = await readFile(new URL('../../..' + source, import.meta.url))
const scene = JSON.parse(cat.toString('utf8', 20, 20 + cat.readUInt32LE(12)))
const count = scene.accessors[scene.meshes[0].primitives[0].indices].count
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--mute-audio', ...(process.platform === 'darwin'
    ? ['--enable-gpu', '--use-angle=metal', '--disable-renderer-backgrounding']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])]
})
const errors = []
const page = await browser.newPage({ viewport: { width: 1360, height: 844 }, permissions: [], serviceWorkers: 'block' })
page.setDefaultTimeout(20000)
page.on('pageerror', err => errors.push(err.message))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 180)) })
await page.route('**/*', route => {
  const req = route.request()
  const url = new URL(req.url())
  if (url.origin === origin && url.pathname === '/config.json') return route.fulfill({ json: {} })
  if (url.protocol.startsWith('http') && (url.origin !== origin || req.method() !== 'GET')) {
    errors.push('Unexpected request to ' + url.origin)
    return route.abort()
  }
  return route.continue()
})
await page.addInitScript(n => {
  window.catDraws = 0
  const proto = WebGL2RenderingContext.prototype
  const draw = proto.drawElements
  proto.drawElements = function (...args) {
    const result = draw.apply(this, args)
    if (args[1] === n) window.catDraws++
    return result
  }
}, count)
const button = name => page.getByRole('button', { name, exact: true })
const shot = async name => {
  await page.waitForTimeout(850)
  if (folder) await page.screenshot({ path: join(folder, name + '.png') })
  console.log(name, 'draws', await page.evaluate(() => window.catDraws))
}
const gallery = () => button('Open the gallery').click()
const tick = () => page.waitForFunction(() => window.catDraws > 4)
try {
  await page.goto(origin + '/?animal=maine-coon', { waitUntil: 'domcontentloaded' })
  await button('Continue').click()
  await tick()
  await page.getByRole('img', { name: /Maine Coon in 3D/ }).waitFor()
  assert(await page.evaluate(() => performance.getEntriesByType('resource').some(
    r => r.name.endsWith('/assets/environments/cat-tree.glb'))))
  assert.equal(await page.evaluate(() => localStorage.getItem('ci_avatar_selected_model')), null)
  await shot('01-room')
  await page.setViewportSize({ width: 393, height: 852 })
  await shot('02-mobile')
  await button('Hide Chat').click()
  const message = page.getByRole('textbox', { name: 'Message' })
  await message.fill('Go to sleep')
  await message.press('Enter')
  await page.getByText(/Maine Coon curls up to sleep/).first().waitFor({ state: 'attached' })
  await button('Show moves').click()
  await page.getByRole('tab', { name: 'Tricks' }).click()
  await shot('03-sleep')
  await button('Wake up').click()
  await button('Act cute').click()
  await button('Stop').waitFor()
  await shot('04-trick')
  await page.setViewportSize({ width: 1360, height: 844 })
  await button('Run').click()
  await page.locator('.move-status').filter({ hasText: /Walking|Running/ }).waitFor()
  await shot('05-run')
  await button('Sleep').click()
  await page.waitForFunction(() => !document.querySelector('.move-status')?.textContent)
  await button('Wake up').click()
  await button('Hide moves').click()
  await gallery()
  const search = page.getByRole('searchbox', { name: 'Search avatars' })
  await search.fill('Maya')
  await page.getByRole('radio', { name: /^Maya\b/ }).first().click()
  await page.getByRole('img', { name: /Maya in 3D/ }).waitFor()
  await page.getByRole('tab', { name: 'Moves' }).click()
  await page.getByText('Wave', { exact: true }).first().waitFor()
  await page.getByRole('tab', { name: 'Avatars' }).click()
  await search.fill('cat')
  const radio = page.getByRole('radio', { name: /Maine Coon/ })
  await radio.click()
  const then = await page.evaluate(() => window.catDraws)
  await page.waitForFunction(n => window.catDraws > n + 4, then)
  await shot('06-gallery')
  await page.getByText('Avatar Studio', { exact: true }).click()
  await page.locator('[data-tab="look"]').click()
  await page.getByLabel('Filter appearances').selectOption('animals')
  await page.locator('[data-body="maine-coon"]').click()
  await button('Face').click()
  await shot('07-studio')
  await page.locator('[data-tab="check"]').click()
  await page.getByText(/4 of 4 paws mapped/).waitFor()
  await button('Act cute').click()
  await shot('08-audition')
  await button('Stop').click()
  assert.deepEqual(errors, [])
  console.log('Animal browser acceptance passed.')
} catch (error) {
  if (folder) await page.screenshot({ path: join(folder, 'failure.png') }).catch(() => {})
  console.error(errors)
  throw error
} finally {
  await browser.close()
}

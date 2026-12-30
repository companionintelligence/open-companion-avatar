// Verify the selected model request and its actual indexed WebGL draws in
// a fresh context. A fallback person or a previous guide cannot pass by label.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const port = Number(process.env.PORT)
assert(Number.isInteger(port) && port > 0 && port < 65536, 'Set PORT to a local app server')
const origin = 'http://127.0.0.1:' + port
const folder = process.env.ARTIFACTS
if (folder) await mkdir(folder, { recursive: true })
const animals = [
  { id: 'maine-coon', model: 'maine-coon-cat', name: 'Maine Coon', first: 'Act cute', second: 'Sleep',
    order: 'Go to sleep', deed: 'curls up to sleep', feet: 'paws' },
  { id: 'labrador-retriever', model: 'labrador-retriever', name: 'Labrador Retriever', first: 'Wag tail', second: 'Eat',
    order: 'Have a treat', deed: 'lowers its head to eat', feet: 'paws' },
  { id: 'alpaca', model: 'alpaca', name: 'Alpaca', first: 'Perk up', second: 'Chew',
    order: 'Chew', deed: 'chews quietly', feet: 'feet' }
]
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--mute-audio', ...(process.platform === 'darwin'
    ? ['--enable-gpu', '--use-angle=metal', '--disable-renderer-backgrounding']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])]
})
async function check({ id, model, name, first, second, order, deed, feet }) {
  const source = '/assets/avatars/' + model + '-rigged.glb'
  const asset = await readFile(new URL('../../..' + source, import.meta.url))
  const scene = JSON.parse(asset.toString('utf8', 20, 20 + asset.readUInt32LE(12)))
  const count = scene.accessors[scene.meshes[0].primitives[0].indices].count
  const cat = id === 'maine-coon'
  const errors = []
  const requested = new Set()
  console.log('Checking', id)
  const page = await browser.newPage({ viewport: { width: 1360, height: 844 }, permissions: [], serviceWorkers: 'block' })
  page.setDefaultTimeout(20000)
  page.on('pageerror', err => errors.push(err.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 180)) })
  await page.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    requested.add(url.pathname)
    if (url.origin === origin && url.pathname === '/config.json') return route.fulfill({ json: {} })
    if (url.protocol.startsWith('http') && (url.origin !== origin || req.method() !== 'GET')) {
      errors.push('Unexpected request to ' + url.origin)
      return route.abort()
    }
    return route.continue()
  })
  await page.addInitScript(n => {
    window.animalDraws = 0
    const proto = WebGL2RenderingContext.prototype
    const draw = proto.drawElements
    proto.drawElements = function (...args) {
      const result = draw.apply(this, args)
      if (args[1] === n) window.animalDraws++
      return result
    }
  }, count)
  const button = name => page.getByRole('button', { name, exact: true })
  const shot = async name => {
    await page.waitForTimeout(850)
    if (folder) await page.screenshot({ path: join(folder, id + '-' + name + '.png') })
    console.log(name, 'draws', await page.evaluate(() => window.animalDraws))
  }
  const gallery = () => button('Open the gallery').click()
  const tick = () => page.waitForFunction(() => window.animalDraws > 4)
  try {
    await page.goto(origin + '/?animal=' + id, { waitUntil: 'domcontentloaded' })
    await button('Continue').click()
    await tick()
    await page.getByRole('img', { name: new RegExp(name + ' in 3D') }).waitFor()
    assert(requested.has(source))
    for (const other of animals) {
      if (other.id !== id) assert(!requested.has('/assets/avatars/' + other.model + '-rigged.glb'))
    }
    assert.equal(requested.has('/assets/environments/cat-tree.glb'), cat)
    assert.equal(await page.evaluate(() => localStorage.getItem('ci_avatar_selected_model')), null)
    await shot('01-room')
    await page.setViewportSize({ width: 393, height: 852 })
    await shot('02-mobile')
    await button('Hide Chat').click()
    const message = page.getByRole('textbox', { name: 'Message' })
    await message.fill(order)
    await message.press('Enter')
    await page.getByText(name + ' ' + deed, { exact: false }).first().waitFor({ state: 'attached' })
    await button('Show moves').click()
    await page.getByRole('tab', { name: 'Tricks' }).click()
    assert.equal(await button('Wake up').count(), Number(cat))
    await shot('03-rest')
    if (cat) await button('Wake up').click()
    await button(first).click()
    await button('Stop').waitFor()
    await shot('04-trick')
    await page.setViewportSize({ width: 1360, height: 844 })
    await button('Run').click()
    await page.locator('.move-status').filter({ hasText: /Walking|Running/ }).waitFor()
    await shot('05-run')
    await button(second).click()
    await page.waitForFunction(() => !document.querySelector('.move-status')?.textContent)
    if (cat) await button('Wake up').click()
    await button('Hide moves').click()
    await gallery()
    const search = page.getByRole('searchbox', { name: 'Search avatars' })
    await search.fill('Maya')
    await page.getByRole('radio', { name: /^Maya\b/ }).first().click()
    await page.getByRole('img', { name: /Maya in 3D/ }).waitFor()
    await page.getByRole('tab', { name: 'Moves' }).click()
    await page.getByText('Wave', { exact: true }).first().waitFor()
    await page.getByRole('tab', { name: 'Avatars' }).click()
    await search.fill(name)
    const radio = page.getByRole('radio', { name: new RegExp(name) })
    await radio.click()
    const then = await page.evaluate(() => window.animalDraws)
    await page.waitForFunction(n => window.animalDraws > n + 4, then)
    await shot('06-gallery')
    await page.getByText('Avatar Studio', { exact: true }).click()
    await page.locator('[data-tab="look"]').click()
    await page.getByLabel('Filter appearances').selectOption('animals')
    assert.equal(await page.locator('[data-body]').count(), animals.length)
    await page.locator('[data-body="' + id + '"]').click()
    await button('Face').click()
    await shot('07-studio')
    await page.locator('[data-tab="check"]').click()
    await page.getByText('4 of 4 ' + feet + ' mapped. ' + (cat ? 'Jaw' : 'No jaw') + ' joint detected.').waitFor()
    await button(first).click()
    await shot('08-audition')
    await button('Stop').click()
    // Stay on the same stage while changing animals. A boolean "is animal"
    // flag alone would leave the previous guide's controls and actions here.
    if (id === 'labrador-retriever') {
      await page.locator('[data-tab="look"]').click()
      await page.getByLabel('Filter appearances').selectOption('animals')
      await page.locator('[data-body="alpaca"]').click()
      await page.locator('[data-tab="check"]').click()
      await page.getByText('4 of 4 feet mapped. No jaw joint detected.').waitFor()
      assert.equal(await button('Wag tail').count(), 0)
      await button('Perk up').click()
      await shot('09-switch-to-alpaca')
      await button('Stop').click()
    }
    assert.deepEqual(errors, [])
  } catch (error) {
    if (folder) await page.screenshot({ path: join(folder, id + '-failure.png') }).catch(() => {})
    console.error(errors)
    throw error
  } finally {
    await page.close()
  }
}

try {
  for (const animal of animals) await check(animal)
  console.log('Animal browser acceptance passed.')
} finally {
  await browser.close()
}

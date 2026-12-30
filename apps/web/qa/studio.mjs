// Browser acceptance against a local production build. No external requests or audio input.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bodies } from '../src/studio/format.ts'

const port = Number(process.env.PORT)
assert(Number.isInteger(port) && port > 0 && port < 65536, 'Set PORT to a local Studio server')
const origin = 'http://127.0.0.1:' + port
const folder = process.env.ARTIFACTS
if (folder) await mkdir(folder, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--mute-audio',
    ...(process.platform === 'darwin'
      ? ['--enable-gpu', '--use-angle=metal', '--disable-renderer-backgrounding']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
  ]
})
const page = await browser.newPage({
  viewport: { width: 1360, height: 844 },
  permissions: [],
  serviceWorkers: 'block'
})
// A session-only pair is ready once its actual instanced mesh has rendered.
// The renderer may append 25 extra points for the surface behind the lips.
if (process.env.PAIR) {
  const count = (await readFile(process.env.PAIR + '.splat')).length / 32
  await page.addInitScript((n) => {
    const proto = WebGL2RenderingContext.prototype
    const draw = proto.drawElementsInstanced
    proto.drawElementsInstanced = function (...args) {
      const result = draw.apply(this, args)
      if (args[4] === n || args[4] === n + 25) window.testPortraitFrames = (window.testPortraitFrames || 0) + 1
      return result
    }
  }, count)
}
const errors = []
page.on('pageerror', (error) => {
  errors.push(error.name)
  console.log('Page error', error.message.slice(0, 250))
})
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('Console', msg.text().slice(0, 140))
})
page.setDefaultTimeout(45000)
await page.route('**/*', (route) => {
  const u = new URL(route.request().url())
  if (u.origin === origin && u.pathname === '/config.json' && process.env.STATIC)
    return route.fulfill({ json: {} })
  if (u.protocol.startsWith('http') && (u.origin !== origin || route.request().method() !== 'GET')) {
    errors.push('unexpected remote or write request')
    return route.abort()
  }
  return route.continue()
})
const pick = (s) => page.locator(s)
const tab = (t) => pick('[data-tab="' + t + '"]').click()
const press = (name) => page.getByRole('button', { name, exact: true }).click()
async function shot(file) {
  if (folder) await page.screenshot({ path: join(folder, file + '.png'), timeout: 25000 })
  console.log(
    file,
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(0, 180))
  )
}
try {
  await page.goto(origin + '/?studio=1', { waitUntil: 'domcontentloaded' })
  const proceed = page.getByRole('button', { name: /^Continue\b/i }).first()
  await proceed.or(pick('#studio-name')).first().waitFor()
  if (await proceed.isVisible()) await proceed.click()
  await pick('#studio-name').waitFor()
  await page.waitForFunction(
    (ids) =>
      document.querySelectorAll('.as-portraits img').length === ids.length &&
      ids.every((id) => document.querySelector('.as-portraits [data-body="' + id + '"] img')?.naturalWidth),
    bodies
  )
  await tab('check')
  await page.getByText(/upper-body slots/).waitFor()
  await shot('01-rig')
  if (process.env.RIG) {
    await pick('.as-form input[type=file]').setInputFiles(process.env.RIG)
    await pick('.as-form p[role=status]').filter({ hasText: '15 of 15 speech shapes mapped' }).waitFor()
    console.log('Local model bindings verified')
  }
  await tab('look')
  assert(
    await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.as-portraits button')].map((el) =>
        el.getBoundingClientRect()
      )
      return cards.slice(4).every((r, i) => r.top >= cards[i].bottom)
    }),
    'Portrait cards overlap'
  )
  await shot('02-character')
  await pick('[data-body="neural-jane"]').click()
  await pick('#studio-name').fill('Ada')
  await pick('[data-light="warm_amber"]').click()
  await tab('voice')
  await pick('.as-form select').first().selectOption('june')
  await pick('.as-form select').last().selectOption('calm')
  await pick('textarea').first().fill('Rehearse a short invitation with me.')
  await shot('03-behavior')
  await tab('check')
  await page.getByText(/12 active motion channels/).waitFor()
  await page.getByText(/upper-body slots/).waitFor()
  await shot('04-portrait')
  await press('Smile')
  await press('Look at me')
  for (const move of ['Turn', 'Point', 'Grab']) {
    await press('Stop')
    await pick('.as-status[data-busy="false"]').waitFor()
    await press(move)
    await pick('.as-status[data-busy="true"]').waitFor({ timeout: 15000 })
    console.log('Audition', move, await pick('.as-status').innerText())
    if (move === 'Grab') {
      await page.getByRole('button', { name: 'Place', exact: true }).waitFor({ timeout: 40000 })
      await press('Place')
      await page.getByRole('button', { name: 'Grab', exact: true }).waitFor({ timeout: 40000 })
    }
    await press('Stop')
  }
  assert(
    !/This is the RAMAC/.test(await page.locator('body').innerText()),
    'Audition leaked a stage line into chat'
  )
  await tab('library')
  await page.getByText('Nora', { exact: true }).waitFor()
  await pick('#studio-save').click()
  await page.getByText('Saved Ada in this browser.').waitFor()
  const pending = page.waitForEvent('download')
  await press('Export Ada')
  const data = await readFile(await (await pending).path())
  const stored = JSON.parse(data.toString('utf8'))
  assert.equal(stored.name, 'Ada')
  assert.equal(stored.assets.length, 3)
  assert.equal(stored.manner, 'calm')
  assert.equal(stored.voice, 'june')
  assert.equal(stored.direction, 'Rehearse a short invitation with me.')
  await shot('05-library')
  const upload = (buffer) =>
    pick('.as-upload input').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer })
  await upload(Buffer.from(JSON.stringify({ ...stored, remote: 'rejected' })))
  await pick('.as-form [role=alert]').waitFor()
  await upload(data)
  await pick('#studio-use').click()
  await pick('.as-form [role=alert]').waitFor()
  await press('I reviewed these settings')
  await pick('#studio-use').click()
  await pick('[data-studio]').waitFor({ state: 'hidden' })
  await shot('06-applied')
  await page
    .getByRole('button', { name: /Open the gallery/ })
    .first()
    .click()
  if (!(await page.getByText('Avatar Studio', { exact: true }).isVisible()))
    await page.getByRole('tab', { name: 'Avatars' }).click()
  await page.getByText('Avatar Studio', { exact: true }).click()
  await pick('#studio-name').waitFor()
  assert.equal(await pick('#studio-name').inputValue(), 'Ada')
  await tab('build')
  await shot('07-capture')
  if (process.env.PHOTO) {
    const input = pick('.as-form input[type=file]').first()
    assert(await input.isDisabled())
    await pick('.as-form input[type=checkbox]').last().check()
    const file = page.waitForEvent('download')
    await input.setInputFiles(process.env.PHOTO)
    const zipped = await file
    assert.equal(zipped.suggestedFilename(), 'portrait-job.zip')
    if (folder) await zipped.saveAs(join(folder, 'portrait-job.zip'))
  }
  if (process.env.PAIR) {
    await pick('input[type=file]')
      .last()
      .setInputFiles(['.splat', '.face'].map((ext) => process.env.PAIR + ext))
    await page.getByText(/12 active motion channels/).waitFor()
    await page.waitForFunction(() => window.testPortraitFrames >= 45)
    await shot('08-pair')
  }
  await tab('library')
  await pick('input[type=search]').fill('interview')
  assert.equal(await pick('.as-row').count(), 1)
  await pick('.as-row button').first().click()
  await press('I reviewed these settings')
  await page.setViewportSize({ width: 390, height: 844 })
  await tab('check')
  await page.getByText(/upper-body slots/).waitFor()
  await page.getByText(/12 active motion channels/).waitFor()
  await tab('look')
  await page.waitForTimeout(1400)
  await shot('09-phone')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForTimeout(700)
  await shot('10-landscape')
  assert.deepEqual(errors, [])
  console.log('Studio acceptance completed')
} catch (e) {
  await shot('failure').catch(() => {})
  throw e
} finally {
  await browser.close()
}

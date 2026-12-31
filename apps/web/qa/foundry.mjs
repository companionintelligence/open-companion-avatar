// Local acceptance. Supply your own approved V4 pack and optional fitted body.
// No account, camera, microphone or uploads. PIN_TEST uses ephemeral browser storage.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { basename, dirname, join } from 'node:path'
import { existsSync } from 'node:fs'

const { PORT, HEAD_GLB, MODEL, ORIGINAL, CHROME, PIN_TEST } = process.env
const port = Number(PORT)
assert(Number.isInteger(port) && port >= 1 && port <= 65535 && HEAD_GLB, 'Set PORT and HEAD_GLB')
assert(/\.glb$/i.test(HEAD_GLB) && existsSync(HEAD_GLB))
const adjacent = (name) => join(dirname(HEAD_GLB), name)
const files = [
  HEAD_GLB,
  HEAD_GLB.replace(/\.glb$/i, '_hair.glb'),
  adjacent('skin_gain.txt'),
  adjacent('skin_orm.png')
].filter(existsSync)
const origin = 'http://127.0.0.1:' + port
const browser = await chromium.launch({
  executablePath: CHROME || undefined,
  args: [
    '--mute-audio',
    ...(process.platform === 'darwin'
      ? ['--enable-gpu', '--use-angle=metal']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
  ]
})
try {
  const page = await browser.newPage({
    viewport: { width: 1352, height: 865 },
    permissions: [],
    serviceWorkers: 'block'
  })
  page.setDefaultTimeout(60000)
  const exceptions = []
  page.on('pageerror', (error) => exceptions.push(error.message))
  const unsupported = []
  const bodies = new Set()
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    if (url.origin !== origin || r.request().method() !== 'GET') {
      unsupported.push(r.request().resourceType())
      return r.abort()
    }
    if (url.pathname.startsWith('/assets/avatars/rocketbox/')) bodies.add(url.pathname)
    return r.continue()
  })
  const find = (selector) => page.locator(selector)
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const fitted = async () => find('[data-portrait-status]').filter({ hasText: 'Attached' }).waitFor()
  const open = async () => {
    await page
      .getByRole('button', { name: /Open the gallery/ })
      .first()
      .click()
    const studio = page.getByText('Avatar Studio', { exact: true })
    if (!(await studio.isVisible())) await page.getByRole('tab', { name: 'Avatars' }).click()
    await studio.click()
    await find('#studio-name').waitFor()
  }
  await page.goto(origin + '/?studio=1', { waitUntil: 'domcontentloaded' })
  const intro = page.getByRole('button', { name: /^Continue/ }).first()
  await intro.or(find('#studio-name')).first().waitFor()
  if (await intro.isVisible()) await intro.click()
  assert.equal(await find('[data-body=june]').getAttribute('aria-pressed'), 'true')
  if (MODEL) {
    await btn('Create yourself').click()
    await find('.tt-progress button').last().click()
    await find('.tt-workflow input[type=file]').setInputFiles(MODEL)
    await find('.as-review').filter({ hasText: '67 channels' }).waitFor()
    await btn('Character').click()
  }
  await find('[data-foundry-open]').click()
  const input = find('[data-portrait-input]')
  assert(await input.isDisabled())
  await find('[data-portrait-rights]').check()
  await input.setInputFiles({
    name: 'invalid.glb',
    mimeType: 'model/gltf-binary',
    buffer: Buffer.from('not a glb')
  })
  await find('.as-foundry [role=alert]').waitFor()
  if (ORIGINAL) await btn('Original').click()
  await input.setInputFiles(files)
  await fitted()
  assert(await find('#studio-save').isDisabled())
  console.log(await find('.as-foundry small').first().textContent())
  for (const pose of ['Blink', 'Smile', 'Jaw']) {
    await btn(pose).click()
    assert.equal(await btn(pose).getAttribute('aria-pressed'), 'true')
  }
  await find('.as-sounds summary').click()
  const cues = find('[data-viseme]')
  assert.equal(await cues.count(), 15)
  for (const button of await cues.all()) {
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await find('[data-viseme][aria-pressed=true]').count(), 1)
  }
  await btn('Audition').click()
  await page.getByText('Foundry V4', { exact: false }).waitFor()
  await btn('Wave').click()
  await btn('Capture').click()
  await fitted()
  assert.equal(await btn('Live').getAttribute('aria-pressed'), 'true')
  if (ORIGINAL) await page.getByLabel('Study the opposite side in raking light').check()
  const [download] = await Promise.all([page.waitForEvent('download'), btn('Save 16-view study').click()])
  assert.equal(download.suggestedFilename(), 'head-study.png')
  assert.equal(await download.failure(), null)
  await download.delete()
  await find('#studio-use').click()
  await find('[data-studio]').waitFor({ state: 'hidden' })
  await open()
  await find('[data-foundry-open]').click()
  await fitted()
  if (files.some((file) => file.endsWith('_hair.glb'))) await btn('Hair').click()
  await btn('Remove head').click()
  assert(await input.isDisabled())
  await find('.as-back').click()
  await open()
  await find('[data-foundry-open]').click()
  await fitted()
  if (files.some((file) => file.endsWith('_hair.glb')))
    assert.equal(await btn('Hair').getAttribute('aria-pressed'), 'true')
  await btn('Character').click()
  await btn('New guide').click()
  assert(await find('#studio-save').isEnabled())
  await find('[data-foundry-open]').click()
  assert(await input.isDisabled())
  assert(
    !(await page.evaluate(
      (file) => [localStorage, sessionStorage].some((s) => JSON.stringify(s).includes(file)),
      basename(HEAD_GLB)
    ))
  )
  // On a fresh direct entry, the gallery default should never be fetched.
  // A returning Studio visitor should land on their selected body instead.
  const june = '/assets/avatars/rocketbox/Female_Adult_07.hd.glb'
  const maya = '/assets/avatars/rocketbox/Female_Adult_01.hd.glb'
  assert(bodies.has(june))
  assert(!bodies.has('/assets/avatars/rocketbox/Male_Adult_07.hd.glb'))
  await page.evaluate((source) => localStorage.setItem('ci_avatar_selected_model', source), maya)
  bodies.clear()
  // Observe the request even if a selection assertion fails and the browser
  // closes before the waiter settles. Preserve the original assertion failure.
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === maya)
  void saved.catch(() => {})
  await page.goto(origin + '/?studio=1', { waitUntil: 'domcontentloaded' })
  await intro.or(find('#studio-name')).first().waitFor()
  if (await intro.isVisible()) await intro.click()
  assert.equal(await find('[data-body=maya]').getAttribute('aria-pressed'), 'true')
  assert((await saved).ok())
  assert(!bodies.has(june))
  if (PIN_TEST) {
    // Exercise storage in an ephemeral profile. The first import above must
    // never have saved anything, regardless of selection or audition.
    const pinned = find('[data-portrait-pinned]')
    const shortcut = origin + '/?studio=1&portrait=1'
    await page.goto(shortcut)
    await find('[data-body=june]').click()
    await find('[data-foundry-open]').click()
    assert.equal(await pinned.count(), 0)
    await find('[data-portrait-rights]').check()
    await input.setInputFiles(files)
    await fitted()
    await find('[data-portrait-pin]').click()
    await pinned.waitFor()
    // A direct saved link should fetch only June while preserving the room default.
    bodies.clear()
    await page.goto(shortcut)
    await fitted()
    await pinned.waitFor()
    assert.equal(page.url(), shortcut)
    await page.reload()
    await fitted()
    await pinned.waitFor()
    assert.deepEqual([...bodies], [june])
    assert.equal(await page.evaluate(() => localStorage.getItem('ci_avatar_selected_model')), maya)
    assert(await page.evaluate(() => performance.getEntriesByName('studio:portrait-drawn').length > 0))
    await btn('Forget saved portrait').click()
    await pinned.waitFor({ state: 'detached' })
    await page.reload()
    await find('[data-body=maya]').waitFor()
    assert.equal(await find('[data-portrait-status]').count(), 0)
    assert.equal(await page.evaluate(() => new Promise((resolve, reject) => {
      const db = indexedDB.open('ci.studio.local')
      db.onsuccess = () => {
        const count = db.result.transaction('portraits').objectStore('portraits').count()
        count.onsuccess = () => resolve(count.result)
        count.onerror = () => reject(count.error)
        db.result.close()
      }
      db.onerror = () => reject(db.error)
    })), 0)
    console.log('Explicit pin, direct launch, original selection and local deletion passed.')
  }
  assert.deepEqual(exceptions, [])
  assert.deepEqual(unsupported, [])
  console.log('Consent, bad pack, attach, expressions, audition, study, room, restore and reset passed.')
} finally {
  await browser.close()
}

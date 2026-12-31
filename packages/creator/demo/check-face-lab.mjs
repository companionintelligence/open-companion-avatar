// Run after build with an output directory, an expression video and 2–6 local portraits.
import { chromium } from 'playwright'
import process from 'node:process'
import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
// No arguments runs the bundled, fictional fixture on every platform.
const fixture = fileURLToPath(new URL('../../../tests/data/portrait-fixtures/', import.meta.url))
const bundled = process.argv.length === 2
const out = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist/proof', import.meta.url)))
const movie = bundled ? resolve(fixture, 'acting.webm') : process.argv[3]
const turn = bundled ? movie : process.env.FIT_TURN
const photos = bundled
  ? Array.from({ length: 6 }, (_, i) => resolve(fixture, 'view' + i + '.jpg'))
  : process.argv.slice(4)
assert(photos.length >= 2 && photos.length <= 6)
await mkdir(out + '/Preview', { recursive: true })
const browser = await chromium.launch({
  args: [
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
})
const page = await browser.newPage({
  viewport: { width: 1360, height: 900 },
  offline: true,
  reducedMotion: 'reduce',
})
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('XNNPACK')) {
    errors.push(m.text())
    console.error(m.text().slice(0, 340))
  }
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url())
})
page.setDefaultTimeout(90000)
const find = (id) => page.locator('#lab-' + id)
async function ready() {
  await page.waitForFunction(() => document.querySelector('#lab-fields')?.disabled === false)
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  )
}
async function click(id) {
  await find(id).click()
  await ready()
}
async function save(control, name) {
  const [file] = await Promise.all([page.waitForEvent('download'), find(control).click()])
  await file.saveAs(out + '/' + name)
  await file.delete()
  console.log(name)
  await ready()
}
try {
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.getByText('Mei', { exact: true }).first().click()
  await page.locator('#face-start').click()
  await ready()
  let selectedViews
  if (turn) {
    await find('turn').setInputFiles(turn)
    await ready()
    console.log(await find('status').innerText(), await find('evidence').innerText())
    await page.screenshot({ path: out + '/Preview/Turn.png' })
    assert.match(await find('fitted').innerText(), /[2-6] views/)
    const angles = find('evidence').getByRole('button')
    assert.match(await angles.first().innerText(), / s · -?\d+°/)
    await angles.last().click()
    await ready()
    assert.match(await find('status').innerText(), /skin samples/)
    assert.equal(await find('recorded').innerText(), '')
    selectedViews = await angles.allTextContents()
  }
  await find('portraits').setInputFiles(photos)
  await ready()
  console.log(await find('status').innerText(), await find('evidence').innerText())
  assert.match(await find('fitted').innerText(), /[2-6] views/)
  const views = await find('fitted').innerText()
  await page.screenshot({ path: out + '/Preview/Fit.png' })
  for (const mode of ['coverage', 'clay', 'skin']) {
    await find('surface').selectOption(mode)
    await ready()
    assert.equal(await find('legend').isVisible(), mode === 'coverage')
    if (mode !== 'skin') await page.screenshot({ path: out + '/Preview/' + mode + '.png' })
  }
  await click('profile')
  await click('save')
  assert.equal(await page.locator('#lab-items .labTile').count(), 1)
  await click('face')
  if (turn) {
    await click('undoFit')
    assert.deepEqual(await find('evidence').getByRole('button').allTextContents(), selectedViews)
    assert.equal(await find('undoFit').isVisible(), false)
  }
  await click('clearFit')
  assert.equal(await find('fitted').innerText(), 'Personalize this face')
  await click('profile')
  await page.locator('#lab-items .labTile').first().click()
  await ready()
  await click('face')
  assert.equal(await find('fitted').innerText(), views)
  await find('manual').locator('summary').click()
  await find('smile').fill('0.84')
  await ready()
  await click('still')
  await find('manual').locator('summary').click()
  await click('faceTest')
  assert.match(await find('recorded').innerText(), /Expression check/)
  await click('play')
  await find('movie').setInputFiles(movie)
  await ready()
  console.log(await find('recorded').innerText(), await find('status').innerText())
  assert.match(await find('recorded').innerText(), /frames tracked/)
  await click('play')
  const tracked = await find('recorded').innerText()
  await click('faceTest')
  assert.equal(await find('recorded').innerText(), tracked)
  await find('manual').locator('summary').click()
  await click('resume')
  assert.equal(await find('recorded').innerText(), tracked)
  await click('play')
  await find('manual').locator('summary').click()
  await find('breeze').fill('0.65')
  await find('time').fill('1.2')
  await ready()
  await find('faceGlb').scrollIntoViewIfNeeded()
  await page.screenshot({ path: out + '/Preview/Acting.png' })
  await save('faceGlb', 'Animated-face.glb')
  await save('faceLive', 'Live-face.html')
  const glb = await readFile(out + '/Animated-face.glb')
  const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString())
  const clip = doc.animations.find((a) => a.name === 'Face capture')
  assert(clip)
  const tracks = clip.channels.map((c) => [doc.nodes[c.target.node].name, c.target.path])
  const animated = tracks.filter((t) => t[1] === 'weights').map((t) => t[0])
  console.log(animated, tracks.filter((t) => t[1] === 'rotation').length)
  assert(animated.includes('Expression') && animated.includes('Wolf3D_Outfit_Top'))
  assert.equal(doc.scenes[doc.scene].extras.companionCloth.breeze, 65)
  assert.equal(
    doc.scenes[doc.scene].extras.companionClothSolver.panels[0].node,
    'Wolf3D_Outfit_Top',
  )
  assert(tracks.some((t) => t[0] === 'Head' && t[1] === 'rotation'))
  // GLBs retain an editable recipe, including a single derived UV patch.
  // Verify that neither source images nor a clip are carried into the file.
  const meta = JSON.stringify(doc)
  assert.equal(meta.match(/data:image/g)?.length, 1)
  assert(meta.includes('"skin":{"patch":"data:image/'))
  const identity = doc.scenes[doc.scene].extras.avatarWorkshop.portrait.identity
  assert.equal(identity.version, 2)
  assert.equal(Object.keys(identity.proportions).length, 9)
  const primitive = (name) => doc.meshes[doc.nodes.find((n) => n.name === name).mesh].primitives[0]
  const skin = doc.materials[primitive('Expression').material]
  assert(skin.normalTexture && skin.pbrMetallicRoughness.metallicRoughnessTexture)
  const eyes = primitive('Eyes').targets
  assert.equal(eyes.length, 10)
  assert(eyes.every((t) => Number.isInteger(t.NORMAL)))
  const locks = primitive('HairStrands')
  assert(Number.isInteger(locks.attributes.TANGENT))
  assert(doc.materials[locks.material].extensions.KHR_materials_anisotropy)
  assert(Number.isInteger(primitive('HairFibres').attributes.WEIGHTS_0))
  assert(!meta.includes('data:video'))
  for (const input of new Set([...photos, movie, ...(turn ? [turn] : [])]))
    assert.equal(glb.indexOf(await readFile(input)), -1)
  await page.setViewportSize({ width: 375, height: 812 })
  await ready()
  await page.screenshot({ path: out + '/Preview/Phone.png' })
  for (const locator of ['#characterLab', '#lab-fields', '.labTabs', '.labBar']) {
    assert(
      await page.locator(locator).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      locator,
    )
  }
  await click('apply')
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto(pathToFileURL(out + '/Live-face.html').href)
  await page.waitForFunction(() => document.querySelector('#wind')?.value === '13')
  await page.waitForFunction(() =>
    document.querySelector('#motion')?.selectedOptions[0]?.textContent.includes('Face capture'),
  )
  await page.screenshot({ path: out + '/Preview/Live.png' })
  // A second GLB supplies only its motion. Freeze the skeleton, then
  // exercise the exported solver with opposite wind without restarting it.
  await page.locator('input[type=file]').setInputFiles(out + '/Animated-face.glb')
  await page.waitForFunction(() =>
    document.querySelector('#motion')?.selectedOptions[0]?.textContent.startsWith('Imported · '),
  )
  await page.locator('#face[aria-pressed=true]').click()
  await page.locator('#play').click()
  assert.equal(await page.locator('#play').innerText(), 'Play')
  const simulate = page.getByRole('checkbox', { name: 'Live physics on pause' })
  await simulate.check()
  const windPose = async (wind) => {
    await page.locator('#wind').fill(String(wind))
    await page.evaluate(async () => {
      for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame)
    })
    return page.locator('canvas').screenshot()
  }
  const left = await windPose(-16)
  const right = await windPose(20)
  assert(!left.equals(right), 'The garment and hair should move while the pose is held')
  assert.equal(await page.locator('#play').innerText(), 'Play')
  await simulate.uncheck()
  await page.locator('#motion').selectOption({ label: 'Imported · Face capture' })
  const download = page.waitForEvent('download', { timeout: 120000 })
  await page.locator('#record').click()
  await (await download).saveAs(out + '/Recorded-motion.glb')
  const recorded = await readFile(out + '/Recorded-motion.glb')
  assert.equal(recorded.length, recorded.readUInt32LE(8))
  const saved = JSON.parse(recorded.subarray(20, 20 + recorded.readUInt32LE(12)).toString())
  assert.deepEqual(saved.animations.map((a) => a.name), ['Imported · Face capture'])
  const extras = saved.scenes[saved.scene].extras
  assert.equal(extras.companionCloth.breeze, 100)
  assert.equal(extras.workshopRecording.wind, 20)
  assert.equal(extras.companionClothSolver.panels[0].node, 'Wolf3D_Outfit_Top')
  const weights = saved.animations[0].channels
    .filter((c) => c.target.path === 'weights')
    .map((c) => saved.nodes[c.target.node])
  assert(weights.some((n) => n.name === 'Expression'))
  const top = weights.find((n) => n.name === 'Wolf3D_Outfit_Top')
  const targets = saved.meshes[top.mesh].primitives[0].targets
  assert(targets.length > 1 && targets.length <= 8)
  assert(targets.every((t) => Number.isInteger(t.NORMAL)))
  assert(!JSON.stringify(saved).includes('data:audio'))
  console.log('Re-recorded imported face and cloth with', targets.length, 'garment targets')
  await page.locator('#reset').click()
  assert.equal(await simulate.isChecked(), false)
  assert.deepEqual(errors, [])
  console.log('Passed offline')
} catch (error) {
  console.error(
    await find('status')
      .textContent({ timeout: 400 })
      .catch(() => null),
  )
  await page.screenshot({ path: out + '/Preview/Failure.png' })
  throw error
} finally {
  await browser.close()
}

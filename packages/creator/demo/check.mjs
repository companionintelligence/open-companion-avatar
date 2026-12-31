import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  args: [
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
})
const page = await browser.newPage({
  viewport: { width: 1370, height: 861 },
  reducedMotion: 'reduce',
  offline: true,
})
const issues = []
page.on('console', (m) => {
  // The native WASM runtime writes this initialization notice to stderr.
  if (m.text() === 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.') return
  if (m.type() === 'error' || m.text().includes('CONTEXT_LOST')) issues.push(m.text().slice(0, 340))
})
page.on('pageerror', (err) => {
  console.log(err)
  issues.push(err.message)
})
await page.route('**/*', async (route) => {
  const protocol = new URL(route.request().url()).protocol
  if (['data:', 'file:', 'blob:'].includes(protocol)) return route.continue()
  issues.push('Unexpected network access')
  return route.abort()
})
const captures = process.env.WORKSHOP_CAPTURES
const snap = async (name) => {
  if (!captures) return
  // Changes are coalesced on an animation frame, then drawn in the next render pass.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
      ),
  )
  await page.screenshot({ path: resolve(captures, name + '.png') })
}
const button = (name) => page.getByRole('button', { name, exact: true })
const tab = (name) => page.getByRole('tab', { name })
const chooseFile = (id, buffer) =>
  page.locator('#' + id).setInputFiles({
    name: 'workshop.json',
    mimeType: 'application/json',
    buffer,
  })
const gltf = (bytes) => JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
async function save(name) {
  const d = page.waitForEvent('download')
  await button(name).click()
  return readFile(await (await d).path())
}
try {
  const url = process.argv[2]
    ? pathToFileURL(resolve(process.argv[2]))
    : new URL('../dist/index.html', import.meta.url)
  await page.goto(url.href)
  await page.waitForFunction(
    () =>
      document.querySelectorAll('#people img').length === 9 &&
      document.querySelectorAll('#cuts img').length === 7 &&
      document.querySelectorAll('#family img').length === 11 &&
      document.querySelectorAll('#originals img').length === 12 &&
      document.querySelectorAll('#hair img').length === 11 &&
      [...document.images].every(
        (i) => i.naturalWidth > 0 && i.src.length > (i.closest('#originals,#hair') ? 7500 : 10000),
      ),
    null,
    { timeout: 20000 },
  )
  await snap('main')
  const human = JSON.parse(await save('Save recipe'))
  assert.equal(human.portrait.cut, 'waves')
  await button('Mira').click()
  const mira = JSON.parse(await save('Save recipe'))
  assert.equal(mira.portrait.complexion, human.portrait.complexion)
  await button('Randomize').click()
  await button('Reset design').click()
  assert.deepEqual(JSON.parse(await save('Save recipe')), mira)
  await button('Leila').click()
  await button('Families & photo').click()
  await button('Fox').click()
  const original = await save('Save recipe')
  assert.equal(JSON.parse(original).family, 'fox')
  await button('Bear').click()
  await button('Face view').click()
  await snap('bear')
  await button('Undo').click()
  assert.equal(await button('Fox').getAttribute('aria-pressed'), 'true')
  await button('Redo').click()
  await button('Reset camera').click()
  await button('Rotate left').click()
  await page.locator('canvas').press('Home')
  await button('Play motion').click()
  await button('Pause motion').click()
  await button('Hoodie').click()
  await button('Metal').click()
  await tab('Head').click()
  await button('Crest').click()
  await page.getByRole('switch').uncheck()
  const variant = JSON.parse(await save('Save recipe'))
  assert.equal(variant.outfit, 'hoodie')
  assert.equal(variant.hair, 'crest')
  assert.equal(variant.material, 'metal')
  assert.equal(variant.glasses, false)
  await button('Reset design').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await snap('mobile')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await tab('Shape').click()
  await page.getByLabel('Eye size', { exact: true }).fill('88')
  await tab('Colors').click()
  await button('Berry').click()
  await page.getByLabel('Top', { exact: true }).fill('#123456')
  const edited = JSON.parse(await save('Save recipe'))
  assert.equal(edited.eyeSize, 88)
  assert.equal(edited.top, '#123456')
  await chooseFile('file', Buffer.from('{"url":"https://invalid.example"}'))
  await page.getByText('Choose an Avatar Workshop recipe saved as JSON.').waitFor()
  await button('Griffin').click()
  assert.equal(await page.getByRole('tab').count(), 3)
  await tab('Style').click()
  await button('Flight harness').click()
  assert.equal(JSON.parse(await save('Save recipe')).outfit, 'flight')
  await button('Preview flight').click()
  assert.equal(await page.locator('#pose').inputValue(), 'fly')
  await page.evaluate(() => window.scrollTo(0, 0))
  await snap('mobile-flight')
  await page.setViewportSize({ width: 1370, height: 861 })
  await snap('flight')
  await button('Export').click()
  assert.ok(await page.locator('#vrm').isHidden())
  const request = page.waitForEvent('download')
  await page.locator('#animated').click()
  const griffin = gltf(await readFile(await (await request).path()))
  assert.ok(griffin.animations.some((clip) => clip.name === 'Fly'))
  await button('Wolf').click()
  assert.equal(await page.locator('#pose').inputValue(), 'idle')
  assert.equal(await page.locator('#pose option[value=fly]').count(), 0)
  await tab('Shape').click()
  await tab('Shape').press('ArrowLeft')
  assert.equal(await tab('Style').getAttribute('aria-selected'), 'true')
  await tab('Style').press('ArrowLeft')
  assert.equal(await tab('Colors').getAttribute('aria-selected'), 'true')
  await tab('Colors').blur()
  await snap('wolf')
  await button('Person').click()
  await button('Skin tone #c89166').click()
  await snap('person')
  await tab('Shape').click()
  await page.getByLabel('Shoulders').fill('64')
  await page.getByLabel('Hips').fill('11')
  const seated = page.getByRole('switch', { name: 'Seated in wheelchair' })
  await seated.check()
  assert.equal(JSON.parse(await save('Save recipe')).seated, true)
  await page.locator('#pose').selectOption({ label: 'Roll' })
  await snap('seated')
  await button('Export').click()
  assert.ok(await page.locator('#vrm').isHidden())
  await button('Close').click()
  await seated.uncheck()
  assert.equal(await page.locator('#pose option:checked').textContent(), 'Walk')
  await page.locator('#pose').selectOption('idle')
  await tab('Head').click()
  await button('Braids').click()
  await page.getByLabel('Hair motion').fill('88')
  await page.getByLabel('Age', { exact: true }).fill('42')
  await page.getByLabel('Face width').fill('20')
  await page.getByLabel('Freckles').check()
  await button('Beard').click()
  await button('Face view').click()
  await snap('human')
  const person = JSON.parse(await save('Save recipe'))
  for (const [key, value] of Object.entries({
    shoulders: 64,
    hips: 11,
    age: 42,
    faceWidth: 20,
    skin: '#c89166',
    freckles: true,
    facialHair: 'beard',
    hairMotion: 88,
  }))
    assert.equal(person[key], value)
  await button('Reset camera').click()
  await tab('Style').click()
  await page.locator('#browse-packs').click()
  await page.locator('#make-pack summary').click()
  await page.getByLabel('Pack name').fill('Sea glass')
  await page.getByLabel('Creator credit').fill('Workshop tester')
  await page.locator('#outfit-license').selectOption('CC-BY-4.0')
  const outfit = await save('Download outfit pack')
  const draft = JSON.parse(outfit)
  assert.equal(draft.wardrobe.top, person.top)
  assert.equal(draft.license, 'CC-BY-4.0')
  assert.equal(draft.author, 'Workshop tester')
  assert.ok(!('skin' in draft.wardrobe))
  await chooseFile('pack-file', outfit)
  await page.locator('#pack-name').filter({ hasText: 'Sea glass' }).waitFor()
  await button('Remove').click()
  await page.locator('#make-pack summary').click()
  await page.locator('#samples button').first().click()
  const pack = await save('Save pack')
  const packed = await save('Save recipe')
  assert.deepEqual(JSON.parse(packed).pack, JSON.parse(pack))
  await snap('pack')
  await page.getByRole('switch', { name: 'Alpine courier' }).uncheck()
  assert.equal(JSON.parse(await save('Save recipe')).top, person.top)
  await button('Remove').click()
  assert.ok(!JSON.parse(await save('Save recipe')).pack)
  await chooseFile('pack-file', original)
  await page.getByRole('alert').filter({ hasText: 'Incompatible pack' }).waitFor()
  await chooseFile('pack-file', pack)
  await page
    .locator('#credits')
    .filter({ hasText: JSON.parse(pack).author })
    .waitFor()
  assert.deepEqual(await save('Save recipe'), packed)
  await button('Studio headphones').click()
  await button('Move Studio headphones up').click()
  await page.getByRole('switch', { name: 'Studio headphones' }).uncheck()
  await snap('stack')
  const stack = await save('Save stack')
  const savedStack = JSON.parse(stack)
  assert.equal(savedStack.packs[0].name, 'Studio headphones')
  assert.deepEqual(savedStack.packs[1], JSON.parse(pack))
  assert.deepEqual(savedStack.disabledPacks, [0])
  assert.ok(!('skin' in savedStack))
  await button('Reset design').click()
  await chooseFile('pack-file', stack)
  await page.getByRole('switch', { name: 'Studio headphones' }).check()
  await page.locator('#make-pack summary').click()
  await page.getByLabel('Pack name').fill('Pin')
  await button('Add accessory').click()
  await page.getByLabel('Part shape').selectOption('ring')
  await page.getByLabel('Attachment', { exact: true }).selectOption('head')
  await page.getByLabel('Size X', { exact: true }).fill('162')
  await page.getByLabel('Rotation Z', { exact: true }).fill('45')
  await page.getByLabel('Part tint').fill('#225544')
  const accessory = JSON.parse(await save('Download accessory'))
  assert.equal(accessory.parts[0].shape, 'ring')
  assert.equal(accessory.parts[0].size[0], 0.162)
  assert.equal(accessory.parts[0].rotate[2], 45)
  assert.equal(accessory.parts[0].color, '#225544')
  assert.equal(accessory.parts[0].slot, 'head')
  assert.equal(accessory.author, 'Workshop tester')
  await snap('accessory')
  await button('Done').click()
  const layered = await save('Save recipe')
  assert.deepEqual(JSON.parse(layered).layers[1], accessory)
  await button('Reset design').click()
  await chooseFile('file', layered)
  await page.getByText('Recipe opened').waitFor()
  await button('Export').click()
  const model = page.waitForEvent('download')
  await page.locator('#rig').click()
  const doc = gltf(await readFile(await (await model).path()))
  for (const entry of [...savedStack.packs, accessory])
    assert.ok(doc.asset.copyright.includes(entry.name))
  assert.equal(
    doc.nodes.filter((n) => n.name?.startsWith('Pack_')).length,
    savedStack.packs.reduce((sum, p) => sum + p.parts.length, 1),
  )

  await chooseFile('file', original)
  await page.getByText('Recipe opened').waitFor()
  assert.deepEqual(await save('Save recipe'), original)
  await page.locator('#pose').selectOption('wave')
  await page.locator('#expression').selectOption('talk')
  await page.setViewportSize({ width: 1280, height: 780 })
  for (const [type, id] of [
    ['Rigged GLB', 'rig'],
    ['Animated GLB', 'animated'],
    ['Live GLB', 'live-export'],
    ['VRM 1.0', 'vrm'],
    ['Transparent PNG', 'png'],
  ]) {
    await button('Export').click()
    if (id === 'vrm') {
      await page.locator('#vrm').click()
      await button('Save VRM').click()
      await page.getByText('Enter a creator name to include in the file.').waitFor()
      await page.getByLabel('Public creator name').fill('Test author')
      assert.equal(await page.getByLabel('VRM permissions').inputValue(), 'personal')
      await page.getByLabel('VRM permissions').selectOption('community')
    }
    const request = page.waitForEvent('download')
    await page.locator(id === 'vrm' ? '#vrm-save' : '#' + id).click()
    const bytes = await readFile(await (await request).path())
    if (type === 'Transparent PNG') {
      assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
      assert.equal(bytes[25], 6)
      assert.ok(bytes.length > 40000)
    } else {
      assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
      const doc = gltf(bytes)
      assert.ok(doc.skins.length)
      if (type === 'Live GLB') {
        assert.ok(doc.extensions.VRMC_springBone.springs.length >= 12)
        assert.equal(doc.animations.length, 4)
      }
      if (type === 'Animated GLB')
        assert.deepEqual(
          doc.animations.map((c) => c.name),
          ['Idle', 'Wave', 'Walk', 'Talk'],
        )
      if (type === 'VRM 1.0') {
        const meta = doc.extensions.VRMC_vrm.meta
        assert.deepEqual(meta.authors, ['Test author'])
        assert.equal(meta.allowRedistribution, true)
        assert.equal(meta.commercialUsage, 'personalNonProfit')
      }
    }
    console.log(type, bytes.length, 'bytes')
  }
  // Exercise capture even when built without MediaPipe. Use a generated cutout
  // so no personal photographs or downloaded assets are needed for this check.
  const input = await page.evaluate(() => {
    const sheet = document.createElement('canvas')
    sheet.width = 283
    sheet.height = 420
    const ctx = sheet.getContext('2d')
    ctx.fillStyle = '#795432'
    ctx.fillRect(119, 22, 45, 60)
    ctx.fillRect(104, 76, 75, 160)
    for (const x of [105, 149]) ctx.fillRect(x, 220, 29, 178)
    for (const x of [63, 200]) ctx.fillRect(x, 83, 20, 141)
    ctx.fillRect(63, 78, 157, 32)
    return sheet.toDataURL().split(',')[1]
  })
  await button('Create human from photos or video').click()
  await page.locator('#capture-mask').selectOption('plain')
  await page.locator('#capture-input').setInputFiles({
    name: 'cutout.png',
    mimeType: 'image/png',
    buffer: Buffer.from(input, 'base64'),
  })
  await button('Create photo avatar').click()
  await page.locator('#capture-create:enabled').waitFor({ state: 'attached', timeout: 60000 })
  assert.match(await page.locator('#capture-status').innerText(), /estimated depth/)
  await page.locator('#capture-credit').fill('Workshop test')
  await page.locator('#capture-clip').selectOption('Walk')
  await button('Rotate').click()
  const photo = gltf(await save('Download animated GLB'))
  assert.equal(photo.asset.copyright, 'Workshop test')
  assert.deepEqual(
    photo.animations.map((a) => a.name),
    ['Idle', 'Walk', 'Wave', 'Talk'],
  )
  assert.ok(photo.extensions.VRMC_springBone.springs.length)
  assert.ok(photo.animations.every((a) => a.channels.some((c) => c.target.path === 'weights')))
  await page.locator('#capture-expression').selectOption('Wink')
  await page.locator('#capture-outfit').selectOption('apron')
  await page.locator('#capture-wind').fill('15')
  const editable = await save('Save editable GLB')
  assert.equal(gltf(editable).scenes[0].extras.captureRig.outfit, undefined)
  const dressed = gltf(await save('Download animated GLB'))
  assert.ok(dressed.nodes.some((n) => n.name === 'WorkshopApron' && n.extras?.workshopFabric))
  assert.ok(!dressed.nodes.some((n) => n.name?.endsWith('_Fabric')))
  await button('Edit capture settings').click()
  await page.locator('#capture-project').setInputFiles({
    name: 'original.glb',
    mimeType: 'model/gltf-binary',
    buffer: editable,
  })
  await page.locator('#capture-outfit').waitFor({ timeout: 12000 })
  assert.equal(await page.locator('#capture-credit').inputValue(), 'Workshop test')
  await page.locator('#capture-outfit').selectOption('cape')
  const cape = gltf(await save('Download animated GLB'))
  assert.equal(cape.scenes[0].extras.captureRig.outfit.style, 'cape')
  assert.ok(cape.nodes.some((n) => n.extras?.workshopFabric))
  assert.ok(cape.animations.every((a) => a.channels.some((c) => c.target.path === 'weights')))
  assert.ok(await button('Use in Studio').isHidden())
  await button('Close photo creator').click()
  assert.deepEqual(await save('Save recipe'), original)
  assert.deepEqual(issues, [])
  console.log('Offline avatar controls, mobile, files and exports passed.')
} finally {
  await browser.close()
}

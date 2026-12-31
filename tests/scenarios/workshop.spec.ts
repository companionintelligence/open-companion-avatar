import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { watchStage } from '../support/stage'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

test('Workshop characters move between the offline recipe, Studio, GLB and live stage', async ({
  page,
}, info) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await watchStage(page)
  await page.goto('/?env=none&gallery=people')
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const choose = (name: string) => studio.getByRole('button', { name, exact: true }).click()
  const ready = async () => {
    await expect(studio.locator('canvas')).toBeVisible()
    await expect(studio.getByRole('status')).toHaveCount(0)
    await expect(studio.getByRole('alert')).toHaveCount(0)
  }
  const save = async (name: string) => {
    const event = page.waitForEvent('download')
    await choose(name)
    return readFile(await (await event).path())
  }
  await click('Continue')
  await click('Create avatar')
  const offline = page.waitForEvent('download')
  await studio.getByRole('link', { name: 'Download offline editor' }).click()
  const bytes = await readFile(await (await offline).path())
  if (await page.locator('meta[name="workshop-parts"]').count()) {
    const original = await readFile('apps/web/public/assets/studio-v1/avatar-workshop.html')
    expect(bytes.equals(original)).toBe(true)
  }
  const editor = bytes.toString('utf8')
  expect(editor).toContain('Avatar Workshop contributors')
  expect(editor).toContain('<title>Avatar Workshop</title>')
  expect(editor).not.toMatch(/<script[^>]*\ssrc=/i)
  await choose('Families & photo')
  await choose('Create fox avatar')
  await ready()
  await studio.screenshot({ path: info.outputPath('fox.png') })
  await studio.getByLabel('Avatar name', { exact: true }).fill('Saffron')
  await choose('Face')
  await studio.getByRole('slider', { name: 'Ear size' }).press('End')
  await studio.getByLabel('Glasses', { exact: true }).check()
  await ready()
  await studio.screenshot({ path: info.outputPath('face.png') })
  await choose('Outfit')
  await choose('Hoodie')
  await choose('Top · Plum')
  await choose('Motion')
  await choose('Wave')
  await ready()
  await choose('Profile')
  const file = await save('Recipe JSON')
  const recipe = JSON.parse(file.toString())
  expect(recipe).toMatchObject({
    family: 'fox',
    glasses: true,
    earSize: 100,
    outfit: 'hoodie',
    top: '#975489',
  })
  expect(Object.keys(recipe)).not.toContain('voice')
  const animated = await save('Animated GLB')
  const json = (data: Buffer) => JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
  expect(json(animated).animations).toHaveLength(4)
  await studio.getByText('Export VRM 1.0').click()
  await expect(studio.getByRole('button', { name: 'Download VRM' })).toBeDisabled()
  await studio.getByLabel('VRM author').fill('Sample')
  expect(json(await save('Download VRM')).extensions.VRMC_vrm.meta.authors).toEqual(['Sample'])
  const model = json(await save('Download 3D model'))
  expect(model.scenes[0].extras.avatarWorkshop).toEqual(recipe)
  expect(model.scenes[0].extras.companionCloth.version).toBe(1)
  expect(model.asset.copyright ?? '').not.toContain('Ready Player Me')
  await choose('Create robot avatar')
  await studio.getByLabel('Design file', { exact: true }).setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: file,
  })
  await ready()
  await expect(studio.getByRole('button', { name: 'Create fox avatar' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await choose('Create elf avatar')
  await studio.getByLabel('Avatar GLB', { exact: true }).setInputFiles({
    name: 'fox.glb',
    mimeType: 'model/gltf-binary',
    buffer: animated,
  })
  await expect(studio.getByRole('button', { name: 'Edit Workshop character' })).toBeVisible()
  await ready()
  await choose('Edit Workshop character')
  await ready()
  expect(JSON.parse((await save('Recipe JSON')).toString())).toEqual(recipe)
  await studio.getByLabel('Avatar name', { exact: true }).fill('Saffron')
  await choose('Save & use')
  await expect(studio).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(() => {
        let visible = false
        window.avatar()?.traverseVisible((node) => {
          if (node.name === 'Wolf3D_Outfit_Top' && node.type === 'SkinnedMesh') visible = true
        })
        return visible && !!window.avatar()?.getObjectByName('Expression')
      }),
    )
    .toBe(true)
  await click('Edit avatar')
  await expect(studio.getByRole('button', { name: 'Create fox avatar' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await choose('Use library characters or photos')
  await expect(studio.getByText('Starting face')).toBeVisible()
  expect(errors).toEqual([])
})

test('Four-legged, winged and seated rigs keep native clips, geometry and credit in Studio', async ({
  page,
}, info) => {
  test.setTimeout(200_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await watchStage(page)
  await page.goto('/?env=none&gallery=people')
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const choose = (name: string) => studio.getByRole('button', { name, exact: true }).click()
  const ready = async () => {
    await expect(studio.locator('canvas')).toBeVisible()
    await expect(studio.getByRole('status')).toHaveCount(0)
    await expect(studio.getByRole('alert')).toHaveCount(0)
  }
  const save = async (name: string) => {
    const event = page.waitForEvent('download')
    await choose(name)
    return readFile(await (await event).path())
  }
  const json = (data: Buffer) => JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
  const wear = async (bone: string, action = 'Save & use') => {
    await choose(action)
    await expect(studio).toBeHidden()
    await expect
      .poll(() => page.evaluate((name) => !!window.avatar()?.getObjectByName(name), bone))
      .toBe(true)
    await page.screenshot({ path: info.outputPath(bone + '.png') })
    await click('Edit avatar')
    await ready()
  }
  await click('Continue')
  await click('Create avatar')
  await choose('Families & photo')
  await choose('Create wolf avatar')
  await choose('Motion')
  await expect(studio.getByRole('button', { name: 'Fly', exact: true })).toHaveCount(0)
  await choose('Walk')
  await ready()
  await choose('Profile')
  await choose('Create griffin avatar')
  await choose('Motion')
  await choose('Fly')
  await ready()
  await studio.screenshot({ path: info.outputPath('flying.png') })
  await choose('Profile')
  await expect(studio.getByText('Export VRM 1.0')).toHaveCount(0)
  const griffin = await save('Animated GLB')
  expect(json(griffin).animations.map((a: { name: string }) => a.name)).toContain('Fly')
  await choose('Create rabbit avatar')
  await studio.getByLabel('Avatar GLB', { exact: true }).setInputFiles({
    name: 'wing.glb',
    mimeType: 'model/gltf-binary',
    buffer: griffin,
  })
  await expect(studio.getByRole('button', { name: 'Create griffin avatar' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await ready()
  await wear('LeftWing')
  await choose('Create person avatar')
  await choose('Face')
  await studio.getByRole('slider', { name: 'Age detail' }).press('End')
  await choose('Hair')
  await choose('Braids')
  await choose('Beard')
  await choose('Outfit')
  await choose('Alpine courier')
  const pack = await save('Save pack')
  await choose('Remove pack')
  await studio.getByLabel('Open pack JSON').setInputFiles({
    name: 'hike.json',
    mimeType: 'application/json',
    buffer: pack,
  })
  await expect(studio.getByRole('button', { name: 'Remove pack' })).toBeVisible()
  await choose('Profile')
  const standing = json(await save('Download 3D model'))
  expect(standing.asset.copyright).toContain('Alpine courier')
  expect(standing.images.length).toBeGreaterThan(0)
  await studio.getByRole('checkbox', { name: 'Seated in wheelchair' }).check()
  await choose('Motion')
  await choose('Roll')
  await ready()
  await choose('Profile')
  const seated = json(await save('Animated GLB'))
  expect(seated.animations.map((a: { name: string }) => a.name)).toContain('Roll')
  expect(seated.scenes[0].extras.avatarWorkshop).toMatchObject({
    seated: true,
    facialHair: 'beard',
    age: 100,
    pack: JSON.parse(pack),
  })
  expect(seated.nodes.some((n: { name: string }) => n.name === 'WheelRight')).toBe(true)
  await wear('ChairFrame', 'Save changes')
  expect(errors).toEqual([])
})

test('Originals keep makeup, accessories and face settings across Studio and offline editing', async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?env=none&gallery=people')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Create avatar', exact: true }).click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  const choose = (name: string) =>
    studio.getByRole('button', { name, exact: true }).click({ timeout: 20000 })
  await choose('Originals')
  const looks = studio.getByRole('group', { name: 'Original characters' })
  await expect(looks.locator('img')).toHaveCount(12)
  await expect
    .poll(() =>
      looks
        .locator('img')
        .evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true)
  await choose('Zuri')
  await expect(studio.getByRole('status')).toHaveCount(0)
  await studio.screenshot({ path: info.outputPath('original-looks.png') })
  await choose('Face')
  await choose('Marine')
  await choose('Stars')
  await studio.getByRole('slider', { name: 'Nose size' }).fill('44')
  await choose('Hair')
  await choose('Waves')
  await choose('Barrettes')
  await expect(studio.getByRole('status')).toHaveCount(0)
  await studio.screenshot({ path: info.outputPath('customized.png') })
  await choose('Profile')
  await choose('Voice and cloth workshop')
  const frame = page.frameLocator('iframe[title="Local original character"]')
  await expect(frame.locator('#original-save')).toBeVisible()
  await frame.locator('#details-tab').click()
  await expect(frame.getByRole('button', { name: 'Marine', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await frame.getByRole('button', { name: 'Rose', exact: true }).click()
  await frame.locator('#style-tab').click()
  await frame.locator('#original-save').click()
  await expect(studio.locator('iframe')).toHaveCount(0)
  const file = page.waitForEvent('download')
  await choose('Recipe JSON')
  const r = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(r).toMatchObject({
    hair: 'waves',
    clip: 'barrettes',
    noseSize: 44,
    earrings: 'stars',
    lipstick: '#bc445e',
  })
  expect(errors).toEqual([])
})

test('Photo human opens a fresh rig inside Studio and credits stacked packs in live exports', async ({
  page,
}) => {
  test.setTimeout(165_000)
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?env=none&gallery=people')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Continue')
  await click('Create avatar')
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  const choose = (name: string) => studio.getByRole('button', { name, exact: true }).click()
  await choose('Families & photo')
  await choose('Create dragon avatar')
  await choose('Motion')
  await choose('Fly')
  await choose('Profile')
  await choose('Create person avatar')
  await choose('Hair')
  await choose('Braids')
  await choose('Outfit')
  await choose('Alpine courier')
  await choose('Studio headphones')
  await choose('Profile')
  const dl = page.waitForEvent('download')
  await choose('Live GLB')
  const file = await readFile(await (await dl).path())
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
  expect(json.asset.copyright).toContain('Alpine courier')
  expect(json.asset.copyright).toContain('Studio headphones')
  expect(json.extensions.VRMC_springBone.springs.length).toBeGreaterThan(12)
  await choose('Use library characters or photos')
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Body view')
  const front = await studio.locator('canvas').screenshot()
  await choose('Create human from photos or video')
  const frame = page.frameLocator('iframe[title="Local photo human"]')
  await frame
    .locator('#capture-input')
    .setInputFiles({ name: 'view.png', mimeType: 'image/png', buffer: front })
  await frame.locator('#capture-create').click()
  await expect(frame.locator('#capture-create')).toBeEnabled({
    timeout: 45000,
  })
  expect(await frame.locator('#capture-status').textContent()).toContain('motion clips')
  const photo = frame.getByRole('dialog', { name: 'Photo human', exact: true })
  await photo.getByRole('combobox', { name: 'Expression' }).selectOption('Smile')
  await photo.getByRole('combobox', { name: 'Outfit' }).selectOption('cape')
  await expect(frame.getByRole('button', { name: 'Download live HTML' })).toBeVisible()
  await frame.getByLabel('Photo avatar motion').selectOption('Talk')
  await expect(frame.getByRole('button', { name: 'Use in Studio' })).toBeVisible()
  await frame.getByRole('button', { name: 'Use in Studio' }).click()
  await expect(studio.getByRole('button', { name: 'Use in this tab' })).toBeVisible()
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await expect(studio.getByRole('alert')).toHaveCount(0)
  expect(errors).toEqual([])
})

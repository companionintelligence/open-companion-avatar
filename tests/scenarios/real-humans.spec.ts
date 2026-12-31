import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

test('Humans keep fitted garments, edited heads and animated expressions after export', async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?gallery=people&env=none')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Continue').click()
  await button('Create avatar').click()
  const dialog = page.getByRole('dialog', { name: 'Avatar studio' })
  const select = (name: string) =>
    dialog.getByRole('button', { name, exact: true }).click({ timeout: 15000 })
  const ready = async () => {
    await expect(dialog.locator('.studio-status')).toHaveCount(0, {
      timeout: 30000,
    })
    await expect(dialog.getByRole('alert')).toHaveCount(0)
  }
  await expect(dialog).toBeVisible()
  await ready()
  const cards = dialog.getByRole('group', { name: 'Human characters' }).locator('img')
  await expect(cards).toHaveCount(9)
  await expect
    .poll(() =>
      cards.evaluateAll((nodes) =>
        nodes.every((img) => (img as HTMLImageElement).naturalWidth > 0),
      ),
    )
    .toBe(true)
  await dialog.screenshot({ path: info.outputPath('humans.png') })
  await select('Nia')
  await ready()
  await select('Face')
  await select('Coral')
  await dialog.getByLabel('Nose depth', { exact: true }).fill('33')
  await select('Hair')
  await select('Bun')
  await ready()
  await dialog.screenshot({ path: info.outputPath('hair.png') })
  await select('Outfit')
  await select('Quilted jacket')
  await ready()
  await select('Motion')
  await select('Wave')
  await ready()
  await select('Profile')
  const download = page.waitForEvent('download', { timeout: 45000 })
  await select('Animated GLB')
  const bytes = await readFile(await (await download).path())
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  expect(json.scenes[0].extras.avatarWorkshop).toMatchObject({
    portrait: { cut: 'bun', bridge: 33, look: 'winter' },
    lipstick: '#f65b3f',
  })
  expect(json.animations.map((a: { name: string }) => a.name)).toEqual([
    'Idle',
    'Wave',
    'Walk',
    'Talk',
  ])
  expect(json.nodes.some((o: { name: string }) => o.name === 'HairStrands')).toBe(true)
  expect(json.skins[0].joints).toHaveLength(64)
  const live = page.waitForEvent('download', { timeout: 60000 })
  await select('Live GLB')
  const file = await readFile(await (await live).path())
  const portable = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
  const panel = portable.scenes[0].extras.companionClothSolver.panels[0].node
  const garment = portable.nodes.findIndex((node: { name: string }) => node.name === panel)
  const primitive = portable.meshes[portable.nodes[garment].mesh].primitives[0]
  expect(primitive.targets).toHaveLength(8)
  expect(portable.extensions.VRMC_springBone.springs.length).toBeGreaterThan(0)
  expect(portable.animations).toHaveLength(4)
  for (const clip of portable.animations)
    expect(clip.channels).toContainEqual(
      expect.objectContaining({ target: { node: garment, path: 'weights' } }),
    )
  await select('Save & use')
  await expect(dialog).toBeHidden({ timeout: 25000 })
  await button('Edit avatar').click()
  await ready()
  await select('Hair')
  await expect(button('Bun')).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

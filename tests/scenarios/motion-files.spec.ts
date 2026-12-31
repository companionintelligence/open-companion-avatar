import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { features, packed, npy, pose } from '../../packages/core/src/components/studio/humanMotion.fixture'
import { handFixture } from '../support/handcraft'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

for (const human of [false, true])
  test(
    'local XYZ and finger layers survive inspection, export and reopening on ' +
      (human ? 'Humans' : 'library models'),
    async ({ page }) => {
      test.setTimeout(180_000)
      const issues: string[] = []
      page.on('pageerror', (error) => issues.push(error.message))
      await page.addInitScript(DIRECTED_SCRIPT_INIT)
      await page.goto('/?env=none&gallery=people')
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByRole('button', { name: 'Create avatar', exact: true }).click()
      const studio = page.getByRole('dialog', { name: 'Avatar studio' })
      const click = (name: string) => studio.getByRole('button', { name, exact: true }).click()
      const ready = () => expect(studio.locator('.studio-status')).toHaveCount(0)
      if (!human) await click('Use library characters or photos')
      await ready()
      await click('Motion')
      await studio.locator('summary').filter({ hasText: 'Import motion' }).click()
      await click('Try a wave')
      await expect(studio.getByRole('region', { name: 'Motion measurements' })).toContainText(
        'Sample · 3 s',
      )
      await expect(studio.getByLabel('Right fingers')).toHaveValue('Wave_r')
      await expect(studio.getByLabel('Left fingers')).toHaveValue('Point_l')
      await expect(studio.getByLabel('Left fingers').locator('option')).toHaveCount(7)
      await ready()
      page.on('request', (r) => {
        if (
          r.method() !== 'GET' ||
          /\.(npy|gguf)$|\/motion-[01]\.bin|\/sprongmotion.*wasm/.test(r.url())
        )
          issues.push(r.url())
      })
      const xyz = studio.getByLabel('Body motion NPY')
      const fingers = studio.getByLabel('Handcraft finger GLB')
      const data = Array.from({ length: 40 }, (_, frame) => pose(frame / 39))
      const load = (mdm: boolean) =>
        xyz.setInputFiles({
          name: 'private-take.npy',
          mimeType: 'application/octet-stream',
          buffer: Buffer.from(npy(data, mdm)),
        })
      const panel = studio.getByRole('region', { name: 'Motion measurements' })
      await xyz.setInputFiles({
        name: 'vectors.npy',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(packed(data.map((_, i) => features(i / 39, 0.002)))),
      })
      await expect(panel).toContainText('HumanML3D')
      await ready()
      await load(false)
      await expect(panel).toContainText('HumanML3D')
      await xyz.setInputFiles({
        name: 'object.npy',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('invalid'),
      })
      await expect(studio.getByRole('alert')).toContainText('numeric')
      await expect(panel).toContainText('HumanML3D')
      await load(true)
      await expect(panel).toContainText('MDM')
      await fingers.setInputFiles({
        name: 'hands.glb',
        mimeType: 'model/gltf-binary',
        buffer: Buffer.from(handFixture()),
      })
      await studio.getByLabel('Left fingers').selectOption('Point_l')
      await studio.getByLabel('Right fingers').selectOption('Fist_r')
      await ready()
      await expect(panel.getByRole('button')).toHaveCount(3)
      await panel.getByRole('button', { name: /Left thumb/ }).click()
      await expect(studio.getByRole('button', { name: 'Left hand view' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect(studio.getByRole('button', { name: 'Play motion' })).toBeVisible()
      await studio.getByLabel('Left fingers').selectOption('')
      await expect(panel.getByRole('button')).toHaveCount(2)
      await expect(studio.getByLabel('Right fingers')).toHaveValue('Fist_r')
      await studio.getByLabel('Left fingers').selectOption('Point_l')
      await ready()
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        click('Download animated GLB'),
      ])
      const bytes = await readFile(await download.path())
      const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
      if (!human) expect(json.asset.copyright).toMatch(/Ready Player Me[\s\S]*Kevin Ngo/)
      else {
        expect(json.asset.copyright).toContain('Kevin Ngo')
        expect(json.scenes[0].extras.avatarWorkshop.portrait).toBeTruthy()
      }
      expect(JSON.stringify(json)).not.toContain('private-take')
      const clip = json.animations[0]
      expect(clip.name).toBe('MDM motion')
      const names = new Set<string>()
      for (const channel of clip.channels) {
        const name = json.nodes[channel.target.node].name
        if (!/Hand(Thumb|Index|Middle|Ring|Pinky)[123]$/.test(name)) continue
        expect(channel.target.path).toBe('rotation')
        expect(names.has(name)).toBe(false)
        names.add(name)
        const times = json.accessors[clip.samplers[channel.sampler].input]
        expect(times.max[0]).toBe(2)
      }
      expect(names.size).toBe(30)
      await click('Profile')
      await studio.getByLabel('Avatar GLB', { exact: true }).setInputFiles({
        name: 'reopened.glb',
        mimeType: 'model/gltf-binary',
        buffer: bytes,
      })
      await expect(
        studio.getByRole('button', { name: 'Play embedded motion' }).or(studio.getByRole('alert')),
      ).toBeVisible({ timeout: 30000 })
      await expect(studio.getByRole('alert')).toHaveCount(0)
      await click('Play embedded motion')
      await ready()
      await expect(studio.getByRole('alert')).toHaveCount(0)
      expect(issues).toEqual([])
    },
  )

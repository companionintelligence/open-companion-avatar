import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

for (const source of ['photos', 'video'] as const)
  test(
    'Studio applies a private fit from ' + source + ', restyles it and exports the edited human',
    async ({ page }) => {
      test.setTimeout(180000)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.addInitScript(DIRECTED_SCRIPT_INIT)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto('/?gallery=people&env=none')
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button('Continue').click()
      await button('Create avatar').click()
      const studio = page.getByRole('dialog', { name: 'Avatar studio' })
      const ready = async () => {
        await expect(studio.locator('.studio-status')).toHaveCount(0, { timeout: 30000 })
        await expect(studio.getByRole('alert')).toHaveCount(0)
      }
      await ready()
      await button('Mei').click()
      await ready()
      await button('Fit face from photos or video').click()
      const lab = page.frameLocator('iframe[title="Local original character"]')
      await expect(lab.locator('#lab-face-panel')).toBeVisible({ timeout: 45000 })
      await expect(lab.locator('#lab-fields')).toBeEnabled({ timeout: 30000 })
      const photo = 'packages/creator/demo/portraits/human-leila.webp'
      await lab.locator('#lab-portraits').setInputFiles([photo, photo])
      await expect(lab.locator('#lab-fitted')).toHaveText(/1 view$/, { timeout: 40000 })
      await expect(lab.locator('#lab-evidence')).toContainText('similar angle')
      const video = 'tests/data/portrait-fixtures/acting.webm'
      let views = 1
      if (source === 'video') {
        await expect(lab.locator('#lab-fields')).toBeEnabled({ timeout: 30000 })
        const turn = lab.locator('#lab-turn')
        // Start again with the same file after cancelling an in-progress fit.
        await turn.setInputFiles(video)
        await lab.locator('#lab-cancel').click({ timeout: 10000 })
        await expect(lab.locator('#lab-status')).toContainText('Cancelled')
        await expect(lab.locator('#lab-fitted')).toHaveText(/1 view$/)
        await turn.setInputFiles(video)
        await expect(lab.locator('#lab-fitted')).toHaveText(/[2-6] views$/, { timeout: 60000 })
        const buttons = lab.locator('#lab-evidence').getByRole('button')
        await expect(buttons.first()).toContainText(' s · ')
        views = await buttons.count()
        expect(views).toBeGreaterThan(1)
        await expect(lab.locator('#lab-recorded')).toBeEmpty()
      }
      // The body pass and a face fit share a recipe but have independent undo.
      let shape: number[] | undefined
      if (source === 'photos') {
        await lab.locator('#lab-proportions summary').click()
        const before = await lab.locator('#lab-measures').innerText()
        const silhouette = await page.evaluate(() => {
          const canvas = document.createElement('canvas')
          canvas.width = 256
          canvas.height = 420
          const ctx = canvas.getContext('2d')!
          ctx.fillRect(108, 10, 40, 68)
          ctx.fillRect(82, 74, 92, 146)
          ctx.fillRect(88, 220, 32, 190)
          ctx.fillRect(136, 220, 32, 190)
          return canvas.toDataURL().split(',')[1]
        })
        await lab.locator('#lab-mask').selectOption('plain')
        const file = {
          name: 'front.png',
          mimeType: 'image/png',
          buffer: Buffer.from(silhouette, 'base64'),
        }
        const fit = async () => {
          await lab.locator('#lab-bodyViews').setInputFiles(file)
          await expect(lab.locator('#lab-status')).toContainText('Body fitted from 1', {
            timeout: 30000,
          })
          await expect(lab.locator('#lab-measures')).not.toHaveText(before)
          await expect(lab.locator('#lab-fitted')).toHaveText(/1 view$/)
        }
        await fit()
        await lab.locator('#lab-undoBuild').click()
        await expect(lab.locator('#lab-measures')).toHaveText(before)
        await fit()
        shape = (await lab.locator('#lab-measures').innerText()).match(/-?\d+/g)!.map(Number)
      }
      await lab.locator('#lab-apply').click()
      await expect(page.locator('iframe[title="Local original character"]')).toHaveCount(0)
      await ready()
      await button('Hair').click()
      await button('Waves').click()
      await ready()
      await button('Profile').click()
      const download = page.waitForEvent('download', { timeout: 50000 })
      await button('Animated GLB').click()
      const glb = await readFile(await (await download).path())
      const doc = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
      const p = doc.scenes[0].extras.avatarWorkshop.portrait
      if (shape) {
        const { build, hips, shoulders } = doc.scenes[0].extras.avatarWorkshop
        expect([build, hips ?? 0, shoulders ?? 0]).toEqual(shape)
      }
      expect(p.cut).toBe('waves')
      expect(p.identity.views).toBe(views)
      expect(p.identity.offsets).toHaveLength(1404)
      expect(glb.indexOf(await readFile(photo))).toBe(-1)
      expect(glb.indexOf(await readFile(video))).toBe(-1)
      expect(JSON.stringify(p)).not.toContain('acting.webm')
      expect(errors).toEqual([])
    },
  )

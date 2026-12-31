import { expect, test } from '@playwright/test'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

test('Avatar Studio shares editable Workshop designs, roles and audition across reloads', async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?studio=1')
  const intro = page.getByRole('button', { name: /^Continue/ }).first()
  const name = page.locator('#studio-name')
  const tab = (id: string) => page.locator('[data-tab="' + id + '"]').click()
  async function enter() {
    await intro.or(name).first().waitFor()
    if (await intro.isVisible()) await intro.click()
    await expect(name).toBeVisible()
  }
  await enter()
  await name.fill('Indigo')
  await page.locator('[data-workshop]').click()
  const dialog = page.getByRole('dialog', { name: 'Avatar Workshop' })
  const human = dialog.getByRole('button', { name: 'Nia', exact: true })
  await human.click()
  await dialog.getByRole('button', { name: 'Save to Studio' }).click({ timeout: 30000 })
  await expect(dialog).toHaveCount(0)
  await expect(name).toHaveValue('Indigo')
  await expect(page.locator('[data-design]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#studio-save').click()
  await expect(page.getByRole('button', { name: 'Export pack' })).toBeDisabled()
  await page.reload()
  await enter()
  await tab('library')
  await page.locator('.as-row').filter({ hasText: 'Indigo' }).getByRole('button').first().click()
  await expect(name).toHaveValue('Indigo')
  await page.locator('[data-edit-design]').click()
  await expect(human).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: 'Save changes' }).click({ timeout: 30000 })
  await tab('check')
  await expect(page.locator('.as-caption')).toContainText('Indigo')
  await expect(page.locator('.as-form')).toContainText(/15 of 15/, { timeout: 30000 })
  const canvas = page.locator('.app-container canvas').first()
  const resolution = () => canvas.evaluate((c: HTMLCanvasElement) => c.width)
  const normal = await resolution()
  const details = page.getByRole('button', { name: 'Fine detail' })
  await details.click()
  await expect.poll(resolution).toBeGreaterThan(normal)
  await page.screenshot({ path: info.outputPath('workshop-audition.png') })
  await details.click()
  await expect.poll(resolution).toBe(normal)
  await tab('build')
  await page
    .locator('input[accept=".face,.splat"]')
    .setInputFiles([
      'assets/avatars/drawn/gaussian-01/jane.splat',
      'assets/avatars/drawn/gaussian-02/jane.face',
    ])
  await expect(page.locator('#studio-use')).toContainText('Use portrait')
  for (const next of ['check', 'voice', 'look']) {
    await tab(next)
    await expect(page.locator('.as-caption')).toContainText('Local portrait')
    await expect(page.locator('#studio-save')).toBeDisabled()
  }
  await page.getByRole('button', { name: 'Return to library model' }).click()
  await expect(page.locator('[data-design]')).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

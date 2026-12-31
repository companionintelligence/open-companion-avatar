import { expect, test } from '@playwright/test'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

test('Character lab returns the edited human to Studio without external services', async ({
  page,
}) => {
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?gallery=people&env=none')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Continue').click()
  await button('Create avatar').click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  await expect(studio.locator('.studio-status')).toHaveCount(0, { timeout: 30000 })
  await button('Nia').click()
  await expect(studio.locator('.studio-status')).toHaveCount(0, { timeout: 30000 })
  await button('Character lab').click()
  const lab = page.frameLocator('iframe[title="Local original character"]')
  const modal = lab.getByRole('dialog', { name: 'Character lab' })
  await expect(modal).toBeVisible({ timeout: 40000 })
  await expect(lab.locator('#lab-fields')).toBeEnabled({ timeout: 25000 })
  await modal.getByRole('button', { name: 'Assets', exact: true }).click()
  await lab.getByLabel('Hairstyle', { exact: true }).selectOption('sweep')
  await lab.getByLabel('Footwear', { exact: true }).selectOption('dress')
  await modal.getByRole('button', { name: 'Apply design' }).click()
  await expect(page.locator('iframe[title="Local original character"]')).toHaveCount(0)
  await expect(studio.locator('.studio-status')).toHaveCount(0, { timeout: 30000 })
  await button('Hair').click()
  await expect(button('Sweep')).toHaveAttribute('aria-pressed', 'true')
  await button('Outfit').click()
  await expect(button('Dress')).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

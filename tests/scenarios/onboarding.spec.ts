import { test, expect } from '@playwright/test'

for (const [width, height] of [
  [320, 780],
  [390, 844],
  [1440, 960]
]) {
  test(`scripted onboarding keeps Continue in view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const sheet = page.getByRole('dialog', { name: 'Start your companion' })
    const action = sheet.getByRole('button', { name: 'Continue' })
    await expect(sheet.getByText(/No AI model or server/)).toBeVisible()
    await expect(action).toBeInViewport({ ratio: 1 })
    await expect(sheet.getByText('Settings')).toBeHidden()
    await sheet.getByText('Use your own model').press('Enter')
    await expect(sheet.getByText('Settings')).toBeVisible()
    await expect(action).toBeInViewport({ ratio: 1 })
    expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await action.click()
    await expect(sheet).toBeHidden()
  })
}

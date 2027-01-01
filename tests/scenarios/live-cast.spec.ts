import { expect, test } from '@playwright/test'

// Keep this test reproducible on a static build without downloading a browser model.
// The local studio has its own end-to-end pass using real audio and generation.
test('a visitor can join, leave a note and exit on a narrow screen', async ({ page }) => {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(new URL(request.url()).pathname)
  })
  await page.addInitScript(() => {
    localStorage.setItem('ci_avatar_onboarded', 'true')
    Object.defineProperty(window, 'LanguageModel', {
      configurable: true,
      value: {
        availability: async () => 'available',
        create: async () => ({
          prompt: async (
            _words: string,
            options: { responseConstraint: { properties: { action: { enum: string[] } } } }
          ) =>
            JSON.stringify({
              action: options.responseConstraint.properties.action.enum[0],
              lead: 'Ready?',
              reply: 'Always.'
            }),
          destroy: () => {}
        })
      }
    })
    // Exercise the caption-only path, including controls that depend on the current phase.
    Object.defineProperty(window.speechSynthesis, 'getVoices', { configurable: true, value: () => [] })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?env=kitchen')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const panel = page.getByRole('region', { name: 'Live cast controls' })
  const line = page.getByRole('complementary', { name: 'Live dialogue' })
  await expect(button('Live cast')).toBeVisible()
  await button('Live cast').click()
  const remember = page.getByRole('checkbox', { name: 'Remember this scene' })
  await expect(remember).not.toBeChecked()
  await remember.check()
  expect(await page.evaluate(() => localStorage.getItem('ci.scene.continuity.1.kitchen'))).toBeNull()
  await button('Watch them improvise').click()
  await expect(line).toContainText('Maya')
  await button('Join conversation').click()
  await expect(button('Join conversation')).toHaveCount(0)
  await expect(panel).toContainText('Listening')
  await expect(panel).toContainText('Captions only')
  // Keep the speaker and their subtitles clear on a short phone in either orientation.
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [390, 844]
  ]) {
    await page.setViewportSize({ width, height })
    await expect(button('Show story')).toBeVisible()
    const bar = (await panel.boundingBox())!
    const caption = (await line.boundingBox())!
    expect(bar.height).toBeLessThan(145)
    expect(bar.y + bar.height).toBeLessThan(caption.y)
    await button('Show story').click()
    await expect(panel.getByRole('progressbar')).toBeVisible()
    await button('Collapse').click()
    await button('Daily life').click()
    await expect(button('Plans')).toBeVisible()
    await button('Back to story').click()
    await button('Director').click()
    await expect(button('Stage actions')).toBeVisible()
    await button('Back to story').click()
  }
  const input = page.getByRole('textbox', { name: 'Message' })
  await input.fill('Nell, remember that I collect postcards.')
  await input.press('Enter')
  await expect(line).toContainText('Nell')
  await expect(panel).toContainText('Listening')
  await button('Cast memory').click()
  await expect(remember).toBeChecked()
  await expect(panel).toContainText('Nell remembers')
  await expect(panel).not.toContainText('Maya remembers')
  await button('Leave live scene').click()
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await button('Live cast').click()
  await expect(remember).not.toBeChecked()
  await page.getByText('Review saved story').click()
  await expect(page.locator('.cast-intro')).toContainText('postcards')
  await remember.check()
  await button('Join live scene').click()
  await expect(panel).toContainText('Listening')
  await button('Cast memory').click()
  await expect(panel).toContainText('postcards')
  await button('Forget this scene').click()
  await expect(panel).not.toContainText('postcards')
  await expect(remember).not.toBeChecked()
  await button('Leave live scene').click()
  await expect(button('Live cast')).toBeVisible()
  expect(sent).toEqual([])
})

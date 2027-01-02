import { expect, test, type Page } from '@playwright/test'

// The companion walks at most a twentieth of a second at each frame, and without a graphics card there are few of them.
/** Long enough to cross a world at one frame a second. */
const patience = 240_000
const soon = expect.configure({ timeout: patience })
// Half the resolution in the same layout: without a graphics card a frame then costs about a third.
test.use({ actionTimeout: patience, deviceScaleFactor: 0.5 })

function watchWorld(page: Page) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && /webgl|shader|raycaster|sprite|synthesis-failed/i.test(message.text())) errors.push(message.text())
  })
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/assets/')) errors.push(response.url())
  })
  return errors
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ci_avatar_onboarded', 'true'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('a reduced-motion visitor can play, pause and replay after rotating a phone', async ({ page }) => {
  const errors = watchWorld(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/?env=cinder-gate')
  const controls = page.getByRole('region', { name: 'World controls' })
  const button = (name: string) => controls.getByRole('button', { name, exact: true })
  await expect(button('Play story')).toBeVisible()
  const dialogue = page.getByRole('complementary', { name: 'Story dialogue' })
  await expect(dialogue).toContainText('Look above the water!')
  await expect(page.locator('canvas').first()).toBeVisible()
  const draft = page.getByRole('textbox', { name: 'Message' })
  // The composer is memoized. Resize the existing page, as on phone rotation.
  for (const [width, height] of [[844, 390], [390, 844], [568, 320], [320, 568]]) {
    await page.setViewportSize({ width, height })
    const message = (await draft.boundingBox())!
    const words = (await dialogue.boundingBox())!
    const buttons = (await controls.boundingBox())!
    expect(words.y).toBeGreaterThanOrEqual(buttons.y + buttons.height)
    expect(words.y + words.height).toBeLessThan(message.y)
    expect(words.x + words.width).toBeLessThanOrEqual(width)
    const gallery = (await page.getByRole('button', { name: 'Open the gallery' }).boundingBox())!
    expect(message.y + message.height <= gallery.y || message.x + message.width <= gallery.x).toBe(true)
    const mic = (await page.getByRole('status', { name: 'Tap to listen' }).boundingBox())!
    expect(message.y + message.height <= mic.y || message.x >= mic.x + mic.width).toBe(true)
  }
  await draft.fill('Where does the gate lead?')
  const sound = button('Sound effects and cast voices')
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await sound.click()
  await expect(sound).toHaveAttribute('aria-pressed', 'true')
  await expect(dialogue).toContainText('Look above the water!')
  await button('Play story').click()
  await button('Pause story').click()
  await button('Replay story').click()
  await expect(dialogue).toContainText('No address')
  await expect(draft).toHaveValue('Where does the gate lead?')
  await sound.click()
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})

for (const [id, name, lead, off] of [
  ['cinder-gate', 'Cinder Gate', 'Bea', 'Close the gate'],
  ['tidewatch', 'Tidewatch', 'Iona', 'Stop the signal'],
  ['aurora-post', 'Aurora Post', 'Bram', 'Melt the ice'],
  ['storm-orchard', 'Storm Orchard', 'Jun', 'Stop the mill'],
  ['star-ferry', 'Star Ferry', 'Ada', 'Cancel the call']
]) {
  test(`from the gallery, deliver the prop, operate both fixtures and replay in ${name}`, async ({ page }) => {
    test.setTimeout(1_200_000)
    const errors = watchWorld(page)
    await page.goto('/?gallery=scenes')
    const section = page.getByRole('group', { name: 'Interactive worlds' })
    const card = section.getByRole('link', { name: new RegExp(name) })
    await card.scrollIntoViewIfNeeded()
    await expect.poll(() => card.locator('img').evaluate(node => node.naturalWidth)).toBe(640)
    await card.click()
    await expect(page).toHaveURL(new RegExp('\\?env=' + id + '$'))
    const dialogue = page.getByRole('complementary', { name: 'Story dialogue' })
    await expect(dialogue).toContainText(lead)
    const controls = page.getByRole('region', { name: 'World controls' })
    const sound = controls.getByRole('button', { name: 'Sound effects and cast voices' })
    const recording = page.waitForResponse(response => response.url().endsWith('/islands/' + id + '.mp3'))
    await sound.click()
    expect((await recording).ok()).toBe(true)
    await controls.getByRole('button', { name: 'Explore' }).click()
    const action = controls.getByRole('combobox', { name: 'World action' })
    const choice = action.locator('option:checked')
    const go = controls.getByRole('button', { name: 'Go', exact: true })
    await go.click()
    await expect(controls.getByRole('status')).toContainText(/Picking up|Holding|Placing|Placed|Walking/)
    await soon(choice).toHaveText(off)
    const notes = page.getByRole('complementary', { name: 'Field notes' })
    await expect(notes).toBeVisible()
    await expect(notes.locator('p')).not.toBeEmpty()
    await go.waitFor()
    await action.selectOption('searchlight')
    await go.click()
    await soon(choice).toHaveText('Stop the searchlight')
    await expect(notes).toBeVisible()
    await controls.getByRole('button', { name: 'Replay story' }).click()
    await expect(dialogue).toBeVisible()
    await expect(controls.getByRole('button', { name: 'Pause story' })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('a visitor can address the cast in the composer and leave without sending private chat history', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  const requests: string[] = []
  page.on('request', req => { if (req.method() === 'POST') requests.push(req.url()) })
  await page.goto('/?env=storm-orchard')
  const dialogue = page.getByRole('complementary', { name: 'Story dialogue' })
  await expect(dialogue).toContainText('A whole river of light')
  await dialogue.getByRole('button', { name: 'Join story' }).click()
  await expect(dialogue).toContainText('pear tree seat')
  const chat = page.getByRole('textbox', { name: 'Message' })
  await chat.fill('Oren, who made the lanterns?')
  await chat.press('Enter')
  await expect(dialogue).toContainText('first one crooked')
  await expect(dialogue).toContainText('Oren')
  await expect(dialogue).toContainText('first harvest')
  await expect(page.getByRole('button', { name: /Sound effects/ })).toHaveAttribute('aria-pressed', 'true')
  await dialogue.getByRole('button', { name: 'Leave story' }).click()
  await expect(dialogue).toContainText('A whole river of light')
  await expect(dialogue).not.toContainText('Oren, who made')
  expect(requests.filter(url => /\/api\/(chat|talk|island-turn)/.test(url))).toEqual([])
})

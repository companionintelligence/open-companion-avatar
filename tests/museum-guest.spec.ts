import { expect, test, type Page } from '@playwright/test'

// Use the real renderer and walking clock, with no model or microphone.
test.use({ permissions: [], serviceWorkers: 'block' })
test.setTimeout(150_000)

const visits = [
  { room: '1960s', guest: 'Alma', exhibit: 'IBM 2401', machine: 'tape drive' },
  { room: '1970s', guest: 'Vern', exhibit: 'Altair 8800', machine: 'altair' },
  { room: '1980s', guest: 'Des', exhibit: 'Amiga 500', machine: 'amiga' },
  { room: '1990s', guest: 'Pia', exhibit: 'iMac G3', machine: 'imac' }
]

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function demonstrate(page: Page, { room, guest, exhibit }: (typeof visits)[number]) {
  await page.route('**/config.json', (route) => route.fulfill({ json: { llm: { llm_provider: 'script' } } }))
  await page.goto('/?env=museum-' + room, { waitUntil: 'domcontentloaded' })
  await button(page, 'Continue').click()
  await button(page, 'Invite ' + guest).click()
  await expect(button(page, 'Ask ' + guest)).toBeEnabled({ timeout: 60_000 })
  await button(page, 'Exhibits').click()
  const exhibits = page.getByRole('combobox', { name: 'Exhibit', exact: true })
  const selected = exhibits.getByRole('option', { name: exhibit })
  await exhibits.selectOption({ label: await selected.innerText() })
  await button(page, 'Show ' + guest).click()
}

for (const visit of visits) {
  test(visit.guest + ' remembers June starting the ' + visit.exhibit, async ({ page }) => {
    if (visit.room === '1960s') await page.setViewportSize({ width: 390, height: 844 })
    await demonstrate(page, visit)
    const reply = page.getByRole('log')
    await expect(reply).toContainText('June: ' + visit.guest + ', take a look.', { timeout: 90_000 })
    await button(page, 'Ask ' + visit.guest).click()
    await expect(reply).toContainText(visit.guest + ': I saw it. June started the ' + visit.machine + '.')
    const controls = page.locator('.museum-console')
    expect(await controls.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  })
}

test('stopping June before contact leaves no demonstration for Alma to recall', async ({ page }) => {
  await demonstrate(page, visits[0])
  await button(page, 'Stop action').click()
  await button(page, 'Ask Alma').click()
  await expect(page.getByRole('log')).toContainText('Alma: I didn’t see a demonstration here.')
})

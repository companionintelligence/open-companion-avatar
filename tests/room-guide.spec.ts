import { expect, test } from '@playwright/test'

/** Exercise the real renderer and room routing. Only the already loaded app and its labels are available. */
for (const [name, route, topics, source] of [
  ['machine room', '/?portrait=john', 9, 'Machine room · Tape unit'],
  ['Bay 07', '/?env=retrofutura', 4, 'Bay 07 · Night shift · Tape drives']
] as const) {
  test('ask the ' + name + ' guide without a connection', async ({ page, context }) => {
    await page.addInitScript(() => localStorage.setItem('ci_avatar_onboarded', 'true'))
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    const first = page.getByRole('button', { name: 'What do the tape drives do?', exact: true })
    const show = page.getByRole('button', { name: 'Show Chat' })
    await first.or(show).first().waitFor({ timeout: 40_000 })
    if (await show.isVisible()) await show.click()
    const list = page.getByRole('region', { name: 'Room guide' })
    await expect(list.getByRole('button')).toHaveCount(topics)
    const sent: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && /\/(chat|generate|completions)$/.test(new URL(request.url()).pathname)) {
        sent.push(new URL(request.url()).pathname)
      }
    })
    await context.setOffline(true)
    await first.click()
    const log = page.getByRole('region', { name: 'Chat log' })
    await expect(log.getByText(source, { exact: true })).toBeVisible()
    await expect(log.locator('[data-chat-message="assistant"] [data-chat-text]')).not.toContainText('Alto')
    await page.getByRole('button', { name: 'Room guide' }).click()
    await list.getByRole('button').last().click()
    await expect(log.locator('[data-room-source]')).toHaveCount(2)
    expect(sent).toEqual([])
  })
}

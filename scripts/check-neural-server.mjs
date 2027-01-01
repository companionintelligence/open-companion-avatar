#!/usr/bin/env node
// Verify the Server chat opt-in and session boundary with a simulated stream.
// No model, account, camera or microphone is needed.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { chromium, expect } from '@playwright/test'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'executable-path': { type: 'string' } }
})
assert.equal(positionals.length, 1, 'Supply a single loopback origin')
const url = new URL(positionals[0])
assert(
  ['http:', 'https:'].includes(url.protocol) &&
    ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) &&
    !url.username &&
    !url.password &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash,
  'Supply a loopback HTTP(S) origin only'
)

const browser = await chromium.launch({ executablePath: values['executable-path'], headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 822 } })
  const chats = [],
    errors = []
  let config = 0
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/config.json', (route) => {
    config++
    return route.fulfill({
      json: { llm: { llm_provider: 'proxy', proxy_url: '/api/chat', proxy_model: 'qwen4:35b-a3b' } }
    })
  })
  await page.route('**/api/chat', (route) => {
    assert.equal(route.request().url(), new URL('/api/chat', url).href)
    chats.push(route.request().postDataJSON())
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'data: {"type":"chunk","content":"<think>hidden</think>Take a picnic. Bring a blanket."}\n\ndata: {"type":"done"}\n\n'
    })
  })
  await page.goto(new URL('/?mini=neural', url).href, { waitUntil: 'domcontentloaded', timeout: 62000 })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('Server chat').waitFor()
  await page.getByLabel('Line to say', { exact: true }).fill('Never send this')
  assert.equal(config, 0)
  const optin = async () => {
    await button('Server chat').click()
    await button('Use server chat').waitFor()
    assert(config > 0)
    await button('Use server chat').click()
    await page.getByPlaceholder('Ask your server…').waitFor()
    await expect(page.locator('.nw > header span')).toHaveText('Server chat')
    assert.equal(await page.getByPlaceholder('Ask your server…').inputValue(), '')
  }
  await optin()
  assert.equal(chats.length, 0)
  for (const q of ['Weekend plans?', 'Fresh conversation?']) {
    await page.getByPlaceholder('Ask your server…').fill(q)
    await button('Send message').click()
    await page
      .locator('.nw-line p')
      .getByText('Take a picnic. Bring a blanket.', { exact: true })
      .waitFor({ timeout: 45000 })
    const post = chats.at(-1)
    assert.equal(post.messages.at(-1).content, q)
    assert.equal(post.messages.length, 2)
    assert(!JSON.stringify(post).includes('Never send'))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    if (await button('Stop').isVisible()) await button('Stop').click()
    await button('Read aloud').click()
    assert(
      !(await page
        .locator('.nw-line')
        .innerText()
        .then((t) => t.includes('picnic')))
    )
    if (chats.length === 1) await optin()
  }
  assert.equal(chats.length, 2)
  assert.notEqual(chats[0].sessionId, chats[1].sessionId)
  assert.deepEqual(errors, [])
  console.log(
    'PASS 390px, private draft, explicit server mode, visible words, stop, history isolation, distinct sessions, mocked stream'
  )
} finally {
  await browser.close()
}

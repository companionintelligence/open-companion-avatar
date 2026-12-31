// Exercise the shared 3D chat provider on a packed web build, independently
// of the portrait studio. Serve the build on a private loopback port first.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port > 0 && port < 65536, 'Supply the loopback port')
const origin = 'http://127.0.0.1:' + port
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  timeout: 120000,
  args: [
    '--enable-features=WebGPU',
    '--mute-audio',
    '--disable-background-networking',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding'
  ]
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(150000)
  const offsite = new Set()
  const models = new Set()
  const writes = []
  const errors = []
  page.on('response', (r) => {
    const url = new URL(r.url())
    if (url.pathname.startsWith('/pocket-sdk/') && r.status() >= 400)
      errors.push('HTTP ' + r.status() + ' ' + url.pathname)
  })
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)))
  await page.context().route('**/*', (r) => {
    const req = r.request()
    const u = new URL(req.url())
    if (['data:', 'blob:'].includes(u.protocol)) return r.continue()
    if (u.origin !== origin) {
      offsite.add(u.hostname)
      return r.abort()
    }
    if (!['HEAD', 'GET'].includes(req.method())) {
      writes.push(u.pathname)
      return r.abort()
    }
    if (u.pathname.includes('/makers/brain/')) {
      if (!models.size) console.log('Loading model from this device')
      models.add(u.pathname)
    }
    return r.continue()
  })
  await page.addInitScript(() => {
    localStorage.setItem('ci_avatar_onboarded', 'true')
    localStorage.setItem('ci_avatar_llm_overrides', JSON.stringify({ llm_provider: 'pocket' }))
    window.captureAttempts = 0
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async () => {
        window.captureAttempts++
        throw Error('QA does not grant camera or microphone access')
      }
  })
  try {
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' })
    const input = page.locator('textarea.chat-input').first()
    await input.waitFor()
    console.log('3D chat ready')
    await page.waitForFunction(
      () =>
        document.body.innerText.toLowerCase().includes('chat only') ||
        document.body.innerText.toLowerCase().includes('chat-only') ||
        performance.getEntriesByType('resource').some((e) => e.name.endsWith('/pocket-sdk/pocket-avatar.js'))
    )
    await page.waitForTimeout(2500)
    console.log('Pocket client detected')
    const answers = []
    for (const q of ['What was a floppy disk used for?', 'What did it look like?']) {
      const start = performance.now()
      await input.fill(q)
      await page.locator('button[aria-label="Send message"]').first().click()
      console.log('Question submitted')
      const answer = await page.waitForFunction(
        (previous) => {
          const lines = Array.from(document.querySelectorAll('[role="log"].visually-hidden p')).map(
            (x) => x.textContent
          )
          return lines.find(
            (s) =>
              s.length > 25 &&
              !previous.includes(s) &&
              !/AI avatar|AI companion|AI character|I am an AI|I’m an AI|AI-generated/i.test(s)
          )
        },
        answers,
        { timeout: 150000, polling: 250 }
      )
      const text = await answer.jsonValue()
      console.log({ q, text, modelFiles: models.size, elapsedMs: Math.round(performance.now() - start) })
      assert.doesNotMatch(
        text,
        /not connected|check connection|could not run|unverified|stopped responding|ask me again/i
      )
      assert.match(
        text,
        answers.length === 0 ? /store|storing|storage|programs|files|data/i : /disk|plastic|square|shutter|magnetic/i
      )
      answers.push(text)
    }
    assert(models.size > 0, 'No local model requests. Check capability and the response source.')
    assert.deepEqual([...offsite], [])
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
    assert.equal(await page.evaluate(() => window.captureAttempts), 0)
    console.log('Two shared chat replies, no off-origin requests, no writes or capture.')
  } catch (e) {
    console.error({
      errors,
      offsite: [...offsite],
      writes,
      modelFiles: models.size,
      ui: await page
        .locator('body')
        .innerText({ timeout: 6000 })
        .then((s) => s.slice(0, 600))
        .catch(() => undefined)
    })
    throw e
  }
} finally {
  await browser.close()
}

// Run with node --test scripts/test-activity.mjs. No server, login or sensors.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { memoryOrigin, validProjection } from '../apps/web/public/activity-session.js'
import { answer } from '../apps/web/public/activity.js'

const origin = 'https://memory.test'
const app = 'https://viewer.test'
const url = app + '/activity.html#activity?' + new URLSearchParams({ from: origin })
const observation = {
  label: 'Blue book', roomName: 'Kitchen', observedAt: '2027-01-01T12:15:00Z',
  basis: 'capture', revision: 2, aligned: true, positionM: [1, 2, -3], accuracyM: 0.2, simulated: false
}
const task = { title: 'Return my book', status: 'open', dueAt: null, observation }
const open = { type: 'companion.activity.open.v1', activity: task }
const preview = { ...open, activity: { ...task, title: observation.label, status: 'preview' } }

test('requires a single exact Memory origin and a closed one-item schema', () => {
  assert.equal(memoryOrigin(new URL(url).hash), origin)
  for (const from of [origin + '/', origin + '/path', 'http://memory.test', origin + '?key=secret', 'null']) {
    assert.equal(memoryOrigin('#activity?' + new URLSearchParams({ from })), null)
  }
  assert.equal(memoryOrigin(new URL(url).hash + '&id=1'), null)
  assert.equal(validProjection(open), true)
  assert.equal(validProjection(preview), true)
  assert.equal(validProjection({ ...open, activity: { ...preview.activity, observation: null } }), false)
  assert.equal(validProjection({ ...open, activity: { ...preview.activity, dueAt: observation.observedAt } }), false)
  assert.equal(validProjection({ ...open, activity: { ...task, observation: null } }), true)
  assert.equal(validProjection({ ...open, token: 'extra' }), false)
  assert.equal(validProjection({ ...open, activity: { ...task, id: 'extra' } }), false)
  for (const delta of [{ earth: {} }, { evidenceId: 'photo' }, { simulated: undefined }, { revision: 0 },
    { observedAt: '2027-02-30T12:00:00Z' }, { positionM: [1, 2, NaN] }, { accuracyM: -2 }, { basis: 'guessed' }]) {
    assert.equal(validProjection({ ...open, activity: { ...task, observation: { ...observation, ...delta } } }), false)
  }
})

test('preserves uncertainty, provenance, and separates words from actions', () => {
  assert.match(answer(task, 'Where is the book?'), /Kitchen.*0.2 m.*still there/)
  assert.match(answer({ ...task, observation: null }, 'What do I need?'), /don’t have a linked/)
  assert.match(answer({ ...task, observation: { ...observation, basis: 'upload' } }, 'when?'), /capture time is unknown/)
  assert.match(answer({ ...task, observation: { ...observation, simulated: true } }, 'what?'), /simulation/)
  assert.match(answer(task, 'I returned it'), /confirm/)
  assert.match(answer(preview.activity, 'When is it due?'), /no task/)
  assert.doesNotMatch(answer(preview.activity, 'Where is the book?'), /reminder/)
  assert.equal(task.status, 'open')
})

test('private popup uses only local assets, closes on expiry, revocation, hiding and a single action', async t => {
  const out = mkdtempSync(resolve(tmpdir(), 'activity-test-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))
  execFileSync(process.execPath, ['scripts/build-activity.mjs', out])
  const marker = JSON.parse(readFileSync(resolve(out, 'companion-activities.json'), 'utf8'))
  assert.deepEqual(marker, { app: 'ci-avatar-companion', version: 1 })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } })
  const unexpected = []
  const allowed = ['activity.html', 'activity.js', 'activity-session.js', 'activity.css', 'assets/avatars/guide-frames-01/june.webp']
  await context.route('**/*', route => {
    const request = route.request()
    if (request.url() === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<button>Continue</button>' })
    const path = request.url().slice(app.length + 1)
    if (request.method() === 'GET' && request.url().startsWith(app + '/') && allowed.includes(path)) {
      return route.fulfill({ path: resolve(out, path) })
    }
    unexpected.push(request.url())
    return route.abort()
  })
  const owner = await context.newPage()
  await owner.goto(origin)
  await owner.evaluate(url => {
    document.querySelector('button').onclick = () => {
      window.received = []
      window.port = null
      window.peer = window.open(url)
    }
    window.addEventListener('message', e => {
      if (e.source !== window.peer || e.data !== 'companion.activity.ready.v1' || e.ports.length !== 1) return
      const port = window.port = e.ports[0]
      port.onmessage = ({ data }) => window.received.push(data)
      if (window.payload !== null) port.postMessage(window.payload)
    })
  }, url)
  const received = () => owner.evaluate(() => window.received)
  async function launch(payload = open) {
    await owner.evaluate(data => { window.payload = data }, payload)
    const wait = owner.waitForEvent('popup')
    await owner.click('button')
    const view = await wait
    view.setDefaultTimeout(4000)
    view.on('pageerror', error => unexpected.push(error.message))
    await expect(view.locator('#source')).toHaveText(origin)
    await expect(view.locator('#view')).toBeHidden()
    assert.equal(view.url(), app + '/activity.html')
    await view.locator('#continue').click()
    return view
  }
  const view = await launch()
  await expect(view.locator('#title')).toHaveText(task.title)
  assert.equal(await view.evaluate(() => window.opener === null && !window.localStorage.length &&
    !window.sessionStorage.length && document.body.scrollWidth <= window.innerWidth), true)
  await view.fill('#question', 'Where was my book?')
  await view.click('#ask')
  await expect(view.locator('#answer')).toContainText('Kitchen')
  await view.fill('#question', 'I returned it')
  await view.click('#ask')
  await expect(view.locator('#answer')).toContainText('confirm')
  assert.deepEqual(await received(), [])
  await view.click('#compass')
  await expect.poll(received).toEqual(['companion.activity.compass.v1'])
  await expect(view.locator('#notice')).toContainText('Switch to the Memory tab to confirm')
  await expect(view.locator('body')).not.toContainText(task.title)
  await view.close()

  const once = await launch(preview)
  await expect(once.locator('#status')).toHaveText('One-time preview')
  await expect(once.locator('#due')).toHaveText('No task created')
  for (const id of ['packed', 'done', 'confirm-note']) {
    await expect(once.locator('#' + id)).toBeHidden()
  }
  await once.evaluate(() => {
    for (const id of ['packed', 'done']) document.getElementById(id).click()
  })
  await expect(once.locator('#answer')).toContainText('Kitchen')
  await once.fill('#question', 'I packed the book')
  await once.click('#ask')
  await expect(once.locator('#answer')).toContainText('no task')
  await once.click('#compass')
  await expect.poll(received).toEqual(['companion.activity.compass.v1'])
  await expect(once.locator('body')).not.toContainText(observation.label)
  await once.close()

  for (const action of ['packed', 'done']) {
    const page = await launch({ ...open, activity: { ...task, observation: null } })
    await expect(page.locator('#title')).toHaveText(task.title)
    await page.click('#' + action)
    await expect.poll(received).toEqual(['companion.activity.' + action + '.v1'])
    await expect(page.locator('#notice')).toContainText('Switch to the Memory tab to confirm')
    await expect(page.locator('#notice')).toContainText('Keep this tab open')
    await expect(page).toHaveURL(app + '/activity.html')
    await expect(page.locator('body')).not.toContainText(task.title)
    await page.close()
  }
  for (const reason of ['expire', 'visibility', 'revoke', 'extra']) {
    const page = await launch(reason === 'extra' ? { ...open, credential: 'bad' } : open)
    if (reason !== 'extra') {
      await expect(page.locator('#title')).toHaveText(task.title)
      if (reason === 'expire') {
        // Simulate sleep beyond the lifetime, even with stalled browser timers.
        await page.evaluate(() => {
          const future = Date.now() + 16000
          Date.now = () => future
          window.dispatchEvent(new Event('focus'))
        })
      } else if (reason === 'visibility') {
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { value: true })
          document.dispatchEvent(new Event('visibilitychange'))
        })
      } else {
        await owner.evaluate(() => window.port.postMessage('companion.activity.close.v1'))
      }
    }
    await expect(page.locator('#notice')).toContainText('closed')
    await expect(page.locator('body')).not.toContainText(task.title)
    await page.close()
  }
  // No data while waiting. The shorter lease starts with the first payload.
  await context.clock.install()
  const slow = await launch(null)
  await owner.waitForFunction(() => !!window.port)
  await context.clock.fastForward(20000)
  await expect(slow.locator('#notice')).toContainText('Stay on this tab')
  await expect(slow.locator('#view')).toBeHidden()
  await owner.evaluate(payload => window.port.postMessage(payload), open)
  await expect(slow.locator('#title')).toHaveText(task.title)
  await context.clock.fastForward(11000)
  await expect(slow.locator('#title')).toBeVisible()
  await context.clock.fastForward(4000)
  await expect(slow.locator('#notice')).toContainText('closed')
  await expect.poll(received).toEqual(['companion.activity.close.v1'])
  await slow.close()

  const stalled = await launch(null)
  await owner.waitForFunction(() => !!window.port)
  await context.clock.fastForward(30000)
  await expect(stalled.locator('#notice')).toContainText('Switch to the Memory tab and open this item again')
  await expect.poll(received).toEqual(['companion.activity.close.v1'])
  await owner.evaluate(payload => window.port.postMessage(payload), open)
  await expect(stalled.locator('#view')).toBeHidden()
  await expect(stalled).toHaveURL(app + '/activity.html')
  await stalled.close()
  assert.deepEqual(unexpected, [])
})

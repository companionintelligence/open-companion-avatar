// Opt-in acceptance against the owner's private host. All inputs are bundled.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const rig = process.argv.includes('--rig')
const [origin, ...modes] = process.argv.slice(2).filter((arg) => arg !== '--rig')
const url = new URL(origin)
assert.equal(url.origin, origin)
assert(
  (url.hostname === '127.0.0.1' && url.protocol === 'http:') ||
    (url.hostname.endsWith('.ts.net') && url.protocol === 'https:')
)
const browser = await chromium.launch({
  args: ['--disable-webgl', '--disable-features=WebGPU', '--autoplay-policy=no-user-gesture-required'],
})
const button = (p, name) => p.getByRole('button', { name, exact: true })
const wait = (p, phase) => p.locator('.phone-call[data-phase="' + phase + '"]').waitFor({ timeout: 35000 })
const live = (p) => p.locator('.pc-picture[data-live="true"]').waitFor({ timeout: 35000 })
const greeting = 'Say hello in two words.'

async function firstGuestVoice(page, guest) {
  // Submit at the first reservation. A fast fit can also win this race.
  await wait(page, 'Ready')
  const input = page.getByRole('textbox', { name: 'Message Remy' })
  await input.fill(greeting)
  const poster = await page.locator('.pc-picture[data-live="false"] img[src^="data:"]').isVisible()
  await input.press('Enter')
  await wait(page, 'Speaking')
  assert(guest.id && guest.asked >= guest.ready && guest.received >= guest.asked)
  const clip = guest.clip
  assert.equal(clip.id, guest.id)
  assert.equal(clip.seq, 0)
  assert.equal(clip.offset, 0)
  assert.equal(clip.rate, 24000)
  assert(clip.text.trim())
  const pcm = Buffer.from(clip.pcm, 'base64')
  assert.equal(pcm.toString('base64'), clip.pcm)
  assert(pcm.length >= 480 && pcm.length % 2 === 0)
  let peak = 0
  for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
  assert(peak > 256, 'Expected audible speech from the first guest reservation')
  await wait(page, 'Ready')
  return poster
}

async function run(mode) {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  })
  const errors = []
  const frames = []
  const pictures = new Set()
  const guest = { poses: new Set(), samples: [] }
  const handoff = Promise.withResolvers()
  let meta,
    speech = 0,
    count = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname)
  })
  await page.route('**/*', (route) => {
    const { origin: target, pathname } = new URL(route.request().url())
    if (
      target === origin &&
      route.request().method() === 'GET' &&
      !/^\/pocket|\.(bin|onnx|wasm|face)$/.test(pathname)
    )
      return route.continue()
    errors.push('Unexpected phone fetch')
    return route.abort()
  })
  page.on('websocket', (ws) => {
    assert.equal(ws.url(), origin.replace(/^http/, 'ws') + '/session')
    let uploaded = false
    ws.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return
      const request = JSON.parse(payload)
      if (request.op === 'boot') {
        count++
        meta = request.profile
        uploaded = mode === 'photo' && !!meta?.photo
        if (uploaded) guest.boot = performance.now()
      }
      if (uploaded && request.op === 'ask' && request.text === greeting) guest.asked = performance.now()
    })
    ws.on('framereceived', ({ payload }) => {
      if (Buffer.isBuffer(payload)) {
        const header = JSON.parse(payload.subarray(0, payload.indexOf(10)))
        if (uploaded && header.source === 'mesh') {
          guest.first ??= performance.now()
          if (header.id && header.id === guest.id) {
            guest.poses.add(payload.length)
            guest.samples.push(header.sample)
          }
        } else if (uploaded) handoff.resolve(performance.now())
        // Only the original wave turn can satisfy the animation checks.
        if (header.id && header.id !== guest.id) {
          frames.push(header)
          pictures.add(payload.length)
        }
        return
      }
      const packet = JSON.parse(payload)
      if (uploaded && packet.event === 'ready' && !guest.id) {
        guest.id = packet.id
        guest.ready = performance.now()
      }
      if (packet.event !== 'speech') return
      if (uploaded && packet.id === guest.id) {
        guest.received ??= performance.now()
        guest.clip ??= packet
      } else speech++
    })
  })
  const snapshot = (tag) =>
    process.env.CALL_PROOF && page.screenshot({ path: process.env.CALL_PROOF + '/' + tag + '.png' })
  try {
    await page.goto(origin + '/call?presenter=' + (mode === 'flash' ? 'mara' : 'jane'))
    await wait(page, 'Ready')
    await button(page, 'All avatars and settings').click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    if (mode === 'flash') await button(dialog, 'FlashHead').click()
    else if (mode === 'body') await button(dialog, 'Full body').click()
    else if (mode === 'photo') {
      await dialog
        .locator('input[type=file]')
        .setInputFiles(fileURLToPath(new URL('../apps/web/src/presenter/cast/ari.jpg', import.meta.url)))
      const consent = dialog.getByRole('checkbox').first()
      await dialog.locator('.pc-profile img[src^="data:"]').waitFor()
      assert(await button(dialog, 'Start call').isDisabled())
      await consent.check()
      await dialog.locator('input[type=text]').fill('Remy')
      await dialog.locator('textarea').fill('I like cooking.')
      await dialog.locator('select').first().selectOption('john')
    } else {
      await dialog.locator('.pc-gallery summary').click()
      await dialog.locator('.pc-gallery img').first().waitFor()
      assert((await dialog.locator('.pc-gallery button').count()) >= 15)
      await page.waitForTimeout(400)
      await snapshot('Picker')
      await button(dialog, mode).click()
      await dialog.locator('.pc-profile img[src^="data:"]').waitFor()
    }
    await button(dialog, 'Start call').click()
    await dialog.waitFor({ state: 'detached' })
    if (mode === 'photo') {
      const [poster, firstLive] = await Promise.all([
        firstGuestVoice(page, guest),
        live(page).then(() => performance.now()),
      ])
      if (rig) {
        assert(guest.first && guest.poses.size >= 3, 'Missing animated first reply on the guest mesh')
        assert(guest.samples.every((v,i) => v >= 0 && (i === 0 || v > guest.samples[i-1])))
        const pocket = await Promise.race([handoff.promise, new Promise((_,reject) =>
          setTimeout(()=>reject(Error('Pocket never took over')),25000).unref())])
        console.log({ firstMeshMs: Math.round(guest.first - guest.boot), poses:guest.poses.size, pocketMs:Math.round(pocket-guest.boot) })
      }
      console.log({
        mode,
        posterAtAsk: poster,
        readyMs: Math.round(guest.ready - guest.boot),
        firstVoiceMs: Math.round(guest.received - guest.boot),
        replyMs: Math.round(guest.received - guest.asked),
        firstLiveMs: Math.round(firstLive - guest.boot),
      })
    } else {
      await wait(page, 'Ready')
      if (mode !== 'flash' && mode !== 'body') await live(page)
    }
    assert.equal(count, 2)
    if (mode === 'flash' || mode === 'body') assert(meta[mode])
    else assert(meta.photo && meta.displayName === (mode === 'photo' ? 'Remy' : mode))
    if (mode === 'photo') assert(meta.voice === 'john' && meta.memory === 'I like cooking.')
    assert(!page.url().includes('Remy'))
    await page.getByRole('textbox').fill('Wave and say hello in one sentence.')
    await button(page, 'Send message').click()
    await wait(page, 'Speaking')
    await page.waitForTimeout(700)
    await snapshot(mode)
    await wait(page, 'Ready')
    await button(page, 'End call').click()
    const flash = frames.filter((f) => f.source === 'flash').length
    console.log({ mode, speech, frames: frames.length, flash, errors })
    assert.deepEqual(errors, [])
    assert(speech > 0 && pictures.size > 2)
    assert(frames.every((f, i) => !i || f.sample > frames[i - 1].sample))
    if (mode === 'flash') assert(flash > 2)
    if (rig && mode === 'photo') assert(frames.every(f=>f.source !== 'mesh'), 'Expected Pocket speech after handoff')
  } catch (error) {
    console.error(mode, errors, (await page.locator('body').innerText()).slice(-340))
    throw error
  } finally {
    await page.close()
  }
}
try {
  for (const mode of modes.length ? modes : ['flash', 'body', 'photo', 'Nia']) await run(mode)
} finally {
  await browser.close()
}

// Run with node demo/check-voice.mjs [offline-editor.html] after pnpm build.
// The local cutout and synthetic vowel bands require no personal media.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
const context = await browser.newContext({
  offline: true,
  viewport: { width: 1360, height: 850 },
})
const issues = []
context.on('request', (request) => {
  if (!/^(file|blob|data):/.test(request.url())) issues.push(request.url())
})
context.on('weberror', (e) => issues.push(e.error().message))
const page = await context.newPage()
const locator = (id) => page.locator('#' + id)
const click = (id) => locator(id).click()
const sampleRate = 24000
const frames = sampleRate * 4
const name = 'private-test-voice.wav'
function speech() {
  const bytes = Buffer.alloc(44 + 2 * frames)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  for (const offset of [20, 22]) bytes.writeUInt16LE(1, offset)
  bytes.writeUInt32LE(sampleRate, 24)
  bytes.writeUInt32LE(2 * sampleRate, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(2 * frames, 40)
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate,
      phase = 2 * Math.PI * t
    if (t % 2 > 1) continue
    const [a, b] = t < 2 ? [800, 1320] : [340, 900]
    bytes.writeInt16LE(Math.round(8500 * (Math.sin(a * phase) + Math.sin(b * phase))), 44 + 2 * i)
  }
  return { name, mimeType: 'audio/wav', buffer: bytes }
}

async function download(tab, id) {
  const pending = tab.waitForEvent('download', { timeout: 60000 })
  await tab.locator('#' + id).click()
  const download = await pending
  const path = await download.path()
  if (!download.suggestedFilename().endsWith('.html')) return path
  await download.saveAs(path + '.html')
  return path + '.html'
}

async function preview(tab, id) {
  const player = tab.locator('#' + id)
  await player.waitFor()
  await player.evaluate((a) => a.play())
  await tab.waitForFunction((id) => document.getElementById(id).currentTime > 0.1, id)
  await player.evaluate((a) => {
    a.pause()
    a.currentTime = 2.4
  })
  await tab.waitForFunction((id) => {
    const a = document.getElementById(id)
    return a.paused && !a.seeking && Math.abs(a.currentTime - 2.4) < 0.02
  }, id)
}

async function verifyFile(path, photo) {
  const bytes = await readFile(path)
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  const clip = json.animations.find((a) => a.name === 'Voice')
  assert.ok(clip)
  assert.ok(!bytes.includes(name))
  assert.ok(!bytes.includes(speech().buffer.subarray(44, 2048)))
  const target = photo ? 'CapturedFace' : 'Expression'
  const track = clip.channels.find(
    (c) => c.target.path === 'weights' && json.nodes[c.target.node].name === target,
  )
  assert.ok(track)
  const time = json.accessors[clip.samplers[track.sampler].input]
  assert.ok(time.count > 100 && Math.abs(time.max[0] - 4) < 0.002)
  return bytes
}

async function live(photo, embed) {
  if (!photo) await click('export')
  const optIn = locator(photo ? 'capture-embed' : 'voice-embed')
  assert.equal(await optIn.isChecked(), false)
  if (embed) await optIn.check()
  const file = await download(page, photo ? 'capture-live' : 'cloth-html')
  const viewer = await context.newPage()
  try {
    await viewer.goto(pathToFileURL(file).href)
    await viewer.locator('#motion option', { hasText: 'Voice' }).waitFor({ state: 'attached' })
    assert.equal(await viewer.locator('#voice').evaluate((a) => !!a.src), embed)
    if (embed) {
      await preview(viewer, 'voice')
      await viewer.locator('#motion').selectOption({ label: 'Walk' })
      assert.equal(await viewer.locator('#voice').isVisible(), false)
      await verifyFile(await download(viewer, 'save'), photo)
    } else {
      await viewer.locator('#motion').selectOption({ label: 'Voice' })
      assert.equal(await viewer.locator('#voice').isVisible(), false)
    }
  } finally {
    await viewer.close()
  }
}

try {
  const url = process.argv[2]
    ? pathToFileURL(resolve(process.argv[2]))
    : new URL('../dist/index.html', import.meta.url)
  await page.goto(url.href)
  await page.locator('#speech summary').click()
  await locator('voice-file').setInputFiles(speech())
  await preview(page, 'voice-audio')
  await click('export')
  await verifyFile(await download(page, 'animated'), false)
  for (const embed of [false, true]) await live(false, embed)
  await click('voice-clear')
  assert.equal(await locator('voice-audio').evaluate((a) => a.hidden && !a.src), true)
  console.log('Original voice, GLB and both live exports passed.')
  const input = await page.evaluate(() => {
    const image = document.createElement('canvas')
    image.width = 283
    image.height = 420
    const ctx = image.getContext('2d')
    ctx.fillStyle = '#795432'
    for (const rect of [
      [119, 22, 45, 60],
      [104, 76, 75, 160],
      [105, 220, 29, 178],
      [149, 220, 29, 178],
      [63, 83, 20, 141],
      [200, 83, 20, 141],
      [63, 78, 157, 32],
    ])
      ctx.fillRect(...rect)
    return image.toDataURL().split(',')[1]
  })
  await click('bases')
  await click('photo-start')
  await locator('capture-mask').selectOption('plain')
  await locator('capture-input').setInputFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(input, 'base64'),
  })
  await click('capture-create')
  await locator('capture-voice').waitFor({ timeout: 60000 })
  await locator('capture-voice').setInputFiles(speech())
  await preview(page, 'capture-audio')
  assert.equal(await locator('capture-clip').inputValue(), 'Voice')
  const editable = await verifyFile(await download(page, 'capture-save'), true)
  for (const embed of [false, true]) await live(true, embed)
  await click('capture-remove-voice')
  assert.equal(await locator('capture-audio').evaluate((a) => a.hidden && !a.src), true)
  assert.equal(await page.locator('#capture-clip option[value="Voice"]').count(), 0)
  await click('capture-redo')
  await locator('capture-project').setInputFiles({
    name: 'test.glb',
    mimeType: 'model/gltf-binary',
    buffer: editable,
  })
  await locator('capture-clip').selectOption('Voice')
  assert.equal(await locator('capture-audio').isVisible(), false)
  await click('capture-remove-voice')
  assert.deepEqual(issues, [])
  console.log('Photo voice, editable GLB, both live exports and offline checks passed.')
} finally {
  await browser.close()
}

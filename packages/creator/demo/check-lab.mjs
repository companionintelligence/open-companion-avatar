// Run after build. Optional arguments are output directory and a local SnapHead sample.
import { speech } from './testSpeech.mjs'
import { chromium } from 'playwright'
import process from 'node:process'
import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const out = resolve(process.argv[2] ?? 'dist/proof')
await mkdir(out + '/Preview', { recursive: true })
const browser = await chromium.launch({
  args: [
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
})
const page = await browser.newPage({
  viewport: { width: 1360, height: 900 },
  offline: true,
  reducedMotion: 'reduce',
})
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('XNNPACK')) {
    errors.push(m.text())
    console.error(m.text().slice(0, 340))
  }
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url())
})
page.setDefaultTimeout(90000)
const find = (id) => page.locator('#lab-' + id)
async function ready() {
  await page.waitForFunction(() => document.querySelector('#lab-fields')?.disabled === false)
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  )
}
async function click(id) {
  await find(id).click()
  await ready()
}
async function save(control, name) {
  const [file] = await Promise.all([page.waitForEvent('download'), find(control).click()])
  await file.saveAs(out + '/' + name)
  await file.delete()
  console.log(name)
  await ready()
}
try {
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.getByText('Leila', { exact: true }).first().click()
  await click('open')
  await click('fill')
  await page.screenshot({ path: out + '/Preview/Lab.png' })
  if (process.argv[3]) {
    await find('glb').setInputFiles(process.argv[3])
    await ready()
    const status = await find('status').innerText()
    console.log(status)
    assert.match(status, /SnapHead reference/)
    assert.deepEqual(await find('canvas').evaluate((c) => [c.width, c.height]), [1320, 880])
    await click('model')
  }
  await click('save')
  assert.equal(
    await page.locator('#lab-items .labTile').count(),
    1,
    await find('status').textContent(),
  )
  await click('assets')
  await find('foot').selectOption('dress')
  await ready()
  for (const kind of ['hair', 'outfit', 'shoes', 'pose']) {
    await find('kind').selectOption(kind)
    await click('saveItem')
    assert.equal(
      await page.locator('#lab-items .labTile').count(),
      1,
      kind + ' ' + (await find('status').textContent()),
    )
  }
  await click('cards')
  for (const [layout, width, height] of [
    ['classic', 1600, 1200],
    ['studio', 1800, 1200],
    ['lineup', 1920, 1080],
    ['outfit', 1800, 1200],
    ['render', 1080, 1440],
  ]) {
    await find('layout').selectOption(layout)
    await ready()
    await save('png', 'Preview/' + layout + '.png')
    const bytes = await readFile(out + '/Preview/' + layout + '.png')
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [width, height])
    if (layout === 'outfit') {
      // Both isolated mannequins must include the garment, not just shoes.
      const visible = await find('canvas').evaluate((c) =>
        [1120, 1365].map((x) => {
          const pixels = c.getContext('2d').getImageData(x - 26, 335, 52, 90).data
          return pixels.filter((v, i) => i % 4 === 1 && v < 210).length
        }),
      )
      assert(
        visible.every((n) => n > 1200),
        'Missing garment on isolated outfit views',
      )
    }
  }
  await click('print')
  await click('motion')
  await find('seconds').fill('4')
  await click('generate')
  console.log(await find('status').textContent(), await find('take').textContent())
  assert.equal(await find('bake').isEnabled(), true)
  await click('play')
  await page.screenshot({ path: out + '/Preview/Motion.png' })
  const line = speech()
  await find('faceLayer').selectOption('check')
  await find('audio').setInputFiles(line)
  await ready()
  assert.match(await find('mix').innerText(), /Motion .* Expressions .* Speech/)
  assert.equal(await find('includeSpeech').inputValue(), 'silent')
  await click('play')
  await click('play')
  await find('wind').fill('0.75')
  await save('bake', 'Performance.glb')
  await find('includeSpeech').selectOption('live')
  await save('live', 'Performance-live.html')
  const glb = await readFile(out + '/Performance.glb')
  const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString())
  const clip = doc.animations.find((a) => a.name === 'Performance')
  assert(clip)
  assert(!glb.includes(line.name) && !glb.includes(line.buffer))
  assert.equal(doc.scenes[doc.scene].extras.companionCloth.breeze, 75)
  assert(
    clip.channels.some(
      (c) => doc.nodes[c.target.node].name === 'Hips' && c.target.path === 'translation',
    ),
  )
  assert(
    clip.channels.some(
      (c) => doc.nodes[c.target.node].name === 'Head' && c.target.path === 'rotation',
    ),
  )
  const garment = clip.channels.find(
    (c) => doc.nodes[c.target.node].name === 'Wolf3D_Outfit_Top' && c.target.path === 'weights',
  )
  assert(doc.accessors[clip.samplers[garment.sampler].input].count >= 65)
  const animated = clip.channels
    .filter((c) => c.target.path === 'weights')
    .map((c) => doc.nodes[c.target.node].name)
  console.log('Animated shapes', animated)
  assert(animated.includes('Wolf3D_Outfit_Top'))
  assert(animated.length >= 3)
  await click('profile')
  await click('lang')
  await page.setViewportSize({ width: 388, height: 810 })
  await ready()
  await page.screenshot({ path: out + '/Preview/Phone.png' })
  assert(
    await page.evaluate(() =>
      ['#characterLab', '#lab-fields', '.labBar'].every((s) => {
        const el = document.querySelector(s)
        return el.scrollWidth <= el.clientWidth + 1
      }),
    ),
  )
  await click('lang')
  await find('exit').click()
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.reload()
  await click('open')
  assert.equal(await page.locator('#lab-items .labTile').count(), 1)
  await find('images').setInputFiles(
    fileURLToPath(new URL('./portraits/human-mei.webp', import.meta.url)),
  )
  await ready()
  await click('match')
  console.log(await find('status').textContent())
  assert.match(await find('status').textContent(), /Estimated style/)
  await page.goto(pathToFileURL(out + '/Performance-live.html').href)
  await page.waitForFunction(() =>
    document.querySelector('#motion')?.selectedOptions[0]?.textContent.includes('Performance'),
  )
  assert.equal(await page.locator('#wind').inputValue(), '15')
  assert.equal(await page.locator('#voice').isVisible(), true)
  assert.deepEqual(errors, [])
  console.log('Passed offline')
} catch (error) {
  console.error(
    await find('status')
      .textContent({ timeout: 400 })
      .catch(() => null),
  )
  await page.screenshot({ path: out + '/Preview/Failure.png' })
  throw error
} finally {
  await browser.close()
}

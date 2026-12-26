// Run against a local museum web build. Uses the existing Quest 3 IWER fixture, never a hardware session.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { installIwer, stubController } from './check-june-xr.mjs'

const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173').origin
assert(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const browser = await chromium.launch({
  args: ['--enable-gpu', '--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])]
})
try {
  for (const [year, style, exhibit] of [
    ['1960s', 'bob', 'tape'],
    ['1970s', 'pony', 'altair'],
    ['1980s', 'waves', 'amiga'],
    ['1990s', 'pony', 'imac']
  ]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(70000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))
    await installIwer(page)
    await page.addInitScript(() => {
      localStorage.setItem('ci_avatar_onboarded', 'true')
      const scenes = []
      function listen(dev) {
        dev?.addEventListener('observe', ({ detail }) => {
          if (detail.isScene) scenes.push(detail)
        })
      }
      let tools = window.__THREE_DEVTOOLS__
      listen(tools)
      Object.defineProperty(window, '__THREE_DEVTOOLS__', {
        configurable: true,
        get: () => tools,
        set: (d) => {
          tools = d
          listen(d)
        }
      })
      // A larger BufferAttribute.version alone can mean we uploaded the same
      // frozen mesh every frame. Sample tip centre lines in head-local space.
      const playing = new Set()
      const play = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = play.apply(this, args)
        if (this.buffer?.duration > 0.35) {
          playing.add(this)
          this.addEventListener('ended', () => playing.delete(this), { once: true })
        }
        return result
      }
      window.watchTour = (name) => {
        const scene = scenes.find((s) => s.__r3f?.root).__r3f.root.getState().scene
        const joint = scene.getObjectByName('Bip01_Head')
        const local = scene.getObjectByName('June / ' + name).geometry.attributes.position.array
        const initial = local.slice()
        const here = joint.position.clone()
        const start = joint.getWorldPosition(here).clone()
        let face
        scene.traverseVisible((o) => {
          if (o.material?.name === 'f007_head') face = o
        })
        const shapes = Object.entries(face.morphTargetDictionary)
          .filter(([key]) => /^(?:AA_VI_\d+_|viseme_)(?!sil)/i.test(key))
          .map(([, index]) => index)
        if (!shapes.length) throw new Error('Missing speech shapes')
        const tour = (window.tour = { distance: 0, lag: 0, voiced: 0 })
        const timer = setInterval(() => {
          tour.distance = Math.max(tour.distance, joint.getWorldPosition(here).distanceTo(start))
          // Each card has sixteen pairs of xyz vertices.
          for (let i = 90; i < local.length; i += 96) {
            let squared = 0
            for (let j = i; j < i + 3; j++) {
              squared += ((local[j] + local[j + 3] - initial[j] - initial[j + 3]) / 2) ** 2
            }
            tour.lag = Math.max(tour.lag, Math.sqrt(squared))
          }
          if (playing.size && shapes.some((k) => face.morphTargetInfluences[k] > 0.05)) tour.voiced++
        }, 50)
        window.stopWatching = () => clearInterval(timer)
      }
      window.june = () => {
        const active = scenes.find((s) => s.__r3f?.root)?.__r3f.root.getState().scene
        const hair = [],
          faces = []
        active?.traverseVisible((o) => {
          if (o.name.startsWith('June / '))
            hair.push([o.name.slice(7), o.geometry.attributes.position.version])
          if (['f007_head', 'f007_opacity'].includes(o.material?.name))
            faces.push(new Set(o.geometry.index.array).size)
        })
        return { hair, faces }
      }
    })
    await page.route('**/*', (r) => {
      const u = new URL(r.request().url())
      if (u.hostname === 'cdn.jsdelivr.net') return stubController(r, u.pathname)
      return u.origin === origin || !u.protocol.startsWith('http') ? r.continue() : r.abort()
    })
    await page.goto(origin + '/?env=museum-' + year)
    const press = (name) => page.getByRole('button', { name, exact: true }).first().click()
    const select = page.getByLabel('June’s hairstyle')
    const ready = (st) =>
      page.waitForFunction((key) => {
        const { hair, faces } = window.june()
        return hair.length === 1 && hair[0][0] === key && hair[0][1] > 1 && faces.length === 2
      }, st)
    await ready('bob')
    if (year === '1960s') {
      await page.setViewportSize({ width: 390, height: 844 })
      await press('Breeze')
      assert.equal(await page.getByRole('button', { name: 'Breeze' }).getAttribute('aria-pressed'), 'false')
      await press('Breeze')
      const active = await page.evaluate(() => window.june())
      await select.selectOption('original')
      await page.waitForFunction(() => !window.june().hair.length)
      const full = await page.evaluate(() => window.june())
      assert(full.faces.every((v, i) => v > active.faces[i]))
      assert.equal(await page.getByRole('button', { name: 'Breeze' }).count(), 0)
      console.log('Original and alternate vertex counts', full.faces, active.faces)
      await page.setViewportSize({ width: 1100, height: 900 })
    }
    await select.selectOption(style)
    await ready(style)
    const start = await page.evaluate(() => window.june().hair[0][1])
    await press('Show Controls')
    await page.waitForFunction(() => window.visitor.ready())
    await press('Enter VR')
    await page.waitForFunction(() => window.visitor.label('hide'))
    await page.waitForFunction((t) => window.june().hair[0]?.[1] > t + 4, start)
    const id = 'use-' + exhibit
    await page.waitForFunction(() => !window.visitor.has('stop'))
    await page.evaluate(() => window.visitor.push('show'))
    await page.waitForFunction((k) => window.visitor.has(k), id)
    await page.evaluate((name) => window.watchTour(name), style)
    const before = await page.evaluate((k) => window.visitor.label(k), id)
    await page.evaluate((k) => window.visitor.push(k), id)
    await page.waitForFunction(
      ([k, v]) => window.visitor.label(k) && window.visitor.label(k) !== v,
      [id, before]
    )
    assert.equal(await page.evaluate(() => window.june().hair[0][0]), style)
    console.log(year, style, before, '→', await page.evaluate((k) => window.visitor.label(k), id))
    await page.waitForFunction(() => !window.visitor.has('stop'))
    const explain = 'show-' + exhibit
    if (!(await page.evaluate((key) => window.visitor.has(key), explain)))
      await page.evaluate(() => window.visitor.push('show'))
    await page.waitForFunction((key) => window.visitor.has(key), explain)
    await page.evaluate(() => {
      window.tour.voiced = 0
    })
    await page.evaluate((key) => window.visitor.push(key), explain)
    await page.waitForFunction(() => window.tour.voiced >= 4, null, { timeout: 15000 })
    const tour = await page.evaluate(() => {
      window.stopWatching()
      return window.tour
    })
    assert(tour.distance > 1, 'June did not walk to the exhibit')
    assert(tour.lag > 0.002 && tour.lag < 0.5, 'Frozen or unstable hair')
    console.log('Walk, local hair displacement and voiced samples', tour)
    await page.evaluate(() => window.visitor.push('leave'))
    await page.waitForFunction(() => window.visitor.visits().at(-1).ended)
    assert.equal(await page.evaluate(() => window.visitor.mics()), 0)
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}

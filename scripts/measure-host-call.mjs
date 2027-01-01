// Real host and call UI, with the microphone replaced by the bundled question.
// The Web Audio schedule is measurable in CI. Actual speaker latency is not.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const origin = process.argv[2]
const url = new URL(origin)
assert.equal(url.origin, origin)
assert(
  (url.protocol === 'https:' && url.hostname.endsWith('.ts.net')) ||
    (url.protocol === 'http:' && url.hostname === '127.0.0.1')
)
const runs = Number(process.argv[3] ?? 5)
assert(Number.isInteger(runs) && runs > 0 && runs <= 30)
const clip = readFileSync(new URL('../assets/voices/jane/4e04b031.mp3', import.meta.url)).toString('base64')
const browser = await chromium.launch({
  args: [
    '--disable-webgl',
    '--disable-features=WebGPU',
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream',
  ],
})
try {
  for (let i = 0; i < runs; i++) {
    if (i) await delay(8000)
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
    })
    await page.addInitScript((clip) => {
      const now = () => performance.now()
      const marks = (window.measurements = { previews: 0 })
      const send = WebSocket.prototype.send
      WebSocket.prototype.send = function (data) {
        if (typeof data === 'string') {
          const { op } = JSON.parse(data)
          if (op === 'preview') marks.previews++
          if (op === 'confirm') marks.confirm = now()
        }
        return send.call(this, data)
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (at, ...args) {
        const samples = this.buffer?.getChannelData(0)
        const onset = samples?.findIndex((x) => Math.abs(x) > 160 / 32768)
        if (this.buffer?.sampleRate === 24000 && onset >= 0 && marks.end) {
          marks.onset ??= now() + Math.max(0, at - this.context.currentTime) * 1000 + onset / 24
        }
        return start.call(this, at, ...args)
      }
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext({ sampleRate: 48000 })
        await ctx.resume()
        const dest = ctx.createMediaStreamDestination()
        const sound = await ctx.decodeAudioData(Uint8Array.from(atob(clip), (x) => x.charCodeAt(0)).buffer)
        window.ask = () => {
          const source = ctx.createBufferSource()
          source.buffer = sound
          source.connect(dest)
          const last = sound.getChannelData(0).findLastIndex((x) => Math.abs(x) > 0.01)
          marks.end = now() + 200 + last / 48
          source.start(ctx.currentTime + 0.2)
        }
        return dest.stream
      }
    }, clip)
    let heard,
      frames = 0
    page.on('websocket', (ws) => {
      assert.equal(ws.url(), origin.replace(/^http/, 'ws') + '/session')
      ws.on('framereceived', ({ payload }) => {
        const p = Buffer.isBuffer(payload)
          ? { event: 'portrait', ...JSON.parse(payload.subarray(0, payload.indexOf(10))) }
          : JSON.parse(payload)
        if (p.event === 'heard') heard = p.text
        if (p.event === 'portrait' && p.id) frames++
      })
    })
    const wait = (phase) =>
      page.locator('.phone-call[data-phase="' + phase + '"]').waitFor({ timeout: 30000 })
    await page.goto(origin + '/call?presenter=mara')
    await wait('Ready')
    const ready = Math.round(await page.evaluate(() => performance.now()))
    await page.getByRole('button', { name: 'Hands free', exact: true }).click()
    await wait('Listening')
    await page.evaluate(() => window.ask())
    await wait('Speaking')
    await page.waitForTimeout(380)
    const { previews, confirm, end, onset } = await page.evaluate(() => window.measurements)
    assert.match(heard, /designer/i)
    assert.match(heard, /begin/i)
    assert(frames > 2 && onset > end)
    console.log(
      JSON.stringify({
        ready,
        previews,
        confirm: Math.round(confirm - end),
        afterConfirm: Math.round(onset - confirm),
        total: Math.round(onset - end),
      })
    )
    await page.getByRole('button', { name: 'End call' }).click()
    await page.close()
  }
} finally {
  await browser.close()
}

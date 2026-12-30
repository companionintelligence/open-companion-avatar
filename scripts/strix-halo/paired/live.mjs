// Optional local cast. Only binary WebM goes to stdout. No input is automated.
// node live.mjs | uv run replay.py -
import { chromium } from 'playwright'
import { randomBytes } from 'node:crypto'

const target = 'http://127.0.0.1:54747/?presenter=sasha&latency=voice'
const nonce = randomBytes(24).toString('hex')
const browser = await chromium.launch({ channel: 'chrome', headless: false })
let closed = false
async function close(reason) {
  if (closed) return
  closed = true
  if (reason) console.error(reason)
  // Disconnect the viewer even if closing the browser profile takes time.
  process.stdout.end()
  await browser.close().catch(() => {})
}
process.stdout.on('error', () => close('Viewer disconnected.'))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => close())

try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  let entered = false
  page.on('close', () => close())
  page.on('crash', () => close('Presenter stopped.'))
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    if (entered || frame.url() !== target) return void close('Cast ended on navigation.')
    entered = true
  })
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== new URL(target).origin || (req.isNavigationRequest() && (entered || url.href !== target))) {
      await route.abort()
      if (req.isNavigationRequest()) await close('Cast ended on navigation.')
      return
    }
    await route.continue()
  })
  await page.exposeBinding('writeHaloChunk', async ({ frame }, key, data) => {
    if (closed || key !== nonce || frame !== page.mainFrame() || frame.url() !== target) return false
    if (typeof data !== 'string' || !data || data.length > 2_800_000) {
      void close('Stopped. No compatible local stream or output cannot keep up.')
      return false
    }
    // Backpressure reaches the recorder via the binding promise.
    return new Promise((done) => process.stdout.write(Buffer.from(data, 'base64'), err => done(!err)))
  })
  await page.addInitScript(({ target, nonce }) => {
    if (window !== window.top || location.href !== target) return
    const trusted = () => location.href === target &&
      document.head?.querySelector('meta[name="avatar-live-presenter"][content="enabled"]') &&
      document.head.querySelector('meta[name="avatar-strix-halo"][content="sasha"]')
    const analyse = AnalyserNode.prototype.connect
    const attach = AudioBufferSourceNode.prototype.connect
    let analyser, audio, silence, canvas, stream, recorder, stopped = false
    let pending = 0, chain = Promise.resolve()
    const finish = () => {
      if (stopped) return
      stopped = true
      delete AnalyserNode.prototype.connect
      delete AudioBufferSourceNode.prototype.connect
      if (recorder?.state === 'recording') recorder.stop()
      silence?.stop()
      stream?.getTracks().forEach(track => track.stop())
      void window.writeHaloChunk(nonce, null).catch(() => {})
    }
    addEventListener('pagehide', finish, { once: true })
    AnalyserNode.prototype.connect = function (to, ...args) {
      const result = analyse.call(this, to, ...args)
      if (trusted() && to === this.context.destination && this.context.sampleRate === 48000 &&
          (!analyser || (!recorder && analyser.context.state === 'closed'))) {
        analyser = this
        audio = this.context.createMediaStreamDestination()
      }
      return result
    }
    // Mirror only the presenter's mono 24 kHz decoded speech buffers. Never
    // capture the tab, destination mix, microphone or recognition graph.
    AudioBufferSourceNode.prototype.connect = function (to, ...args) {
      const result = attach.call(this, to, ...args)
      if (audio && to === analyser && trusted() && this.buffer?.sampleRate === 24000 &&
          this.buffer.numberOfChannels === 1) attach.call(this, audio)
      return result
    }
    const timer = setInterval(() => {
      if (stopped) return clearInterval(timer)
      if (recorder) {
        if (!trusted() || !canvas.isConnected || analyser.context.state === 'closed') finish()
        return
      }
      canvas = document.querySelector('main.presenter .pr-local canvas')
      if (!audio || analyser.context.state !== 'running' || !trusted() || !canvas || canvas.width < 32 || canvas.height < 32) return
      try {
        // Chrome holds video clusters until it sees the first audio packet. Give
        // the isolated reply track a running clock while the visitor is talking.
        silence = analyser.context.createConstantSource()
        silence.offset.value = 0
        silence.connect(audio)
        silence.start()
        stream = canvas.captureStream(25)
        stream.addTrack(audio.stream.getAudioTracks()[0])
        recorder = new MediaRecorder(stream, {
          mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 3_000_000,
        })
        recorder.onerror = finish
        recorder.ondataavailable = ({ data }) => {
          if (stopped || !data.size) return
          if (++pending > 6 || data.size > 2_000_000) return finish()
          chain = chain.then(async () => {
            if (stopped) return
            const bytes = new Uint8Array(await data.arrayBuffer())
            let text = ''
            for (let i = 0; i < bytes.length; i += 16384)
              text += String.fromCharCode(...bytes.subarray(i, i + 16384))
            if (!await window.writeHaloChunk(nonce, btoa(text))) finish()
            pending--
          }).catch(finish)
        }
        recorder.start(120)
      } catch { finish() }
    }, 100)
    setTimeout(() => { if (!audio || !trusted()) finish() }, 45000)
  }, { target, nonce })
  await page.goto(target, { waitUntil: 'domcontentloaded' })
  await page.locator('main.presenter .pr-local canvas').first().waitFor({ timeout: 45000 })
  console.error('Casting Sasha and her replies. Use the normal presenter controls. Close the tab to stop.')
} catch {
  if (!closed) {
    process.exitCode = 1
    await close('Could not start the private Halo presenter.')
  }
}

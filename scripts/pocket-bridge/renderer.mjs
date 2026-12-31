// Browser side of the private bridge. All model and worker assets are local.
const ROOT = '/pocket-sdk/'
const RATE = 24000
const epoch = () => performance.timeOrigin + performance.now()

function bytes(encoded) {
  if (typeof encoded !== 'string' || !encoded.length) throw Error('Expected base64 data')
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded)
  return Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0))
}

function decode(encoded) {
  if (encoded?.length > (RATE * 2 * 60 * 4) / 3) throw Error('PCM exceeds one minute')
  const raw = bytes(encoded)
  if (!raw.byteLength || raw.byteLength % 2) throw Error('Incomplete PCM sample')
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const samples = new Float32Array(raw.byteLength / 2)
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768
  return samples
}

// AudioContext.currentTime measures sample rendering, not the output clock.
function outputTime(context, position) {
  const stamp = context.getOutputTimestamp?.()
  if (stamp?.performanceTime && Math.abs(performance.now() - stamp.performanceTime) < 500) {
    return performance.timeOrigin + stamp.performanceTime + 1000 * (position - stamp.contextTime)
  }
  return epoch() + 1000 * (position - context.currentTime + context.baseLatency + (context.outputLatency || 0))
}

// Pocket plans motion in 40 ms steps, allowing 15% extra compute time
// and at least two future steps. Include one more for its worker handoff.
// The initial plan has per-step timings before a moving average exists.
// Bound the lead even if a stalled GPU reports a multi-second planning cost.
function motionLead(stats) {
  const cost = stats?.cost || Object.values(stats?.steps ?? {}).reduce((total, ms) => total + ms, 0)
  return Math.min(360, Math.max(200, 120 + 40 * Math.ceil((cost * 1.15) / 40)))
}

export async function create(host, { frame, audio, status = () => {}, output }) {
  const sdk = await import('/pocket-sdk/pocket-avatar.js')
  sdk.useAssets(ROOT, false)
  const picture = document.createElement('canvas')
  picture.width = picture.height = 512
  const paint = picture.getContext('2d', { alpha: false })
  let actor, selected, current, vision, brain, timer
  let generation = 0,
    captureId = 0,
    disposed = false
  // Let the output clock settle during the initial GPU and model setup.
  // No microphone, speaker samples or model prompts are needed.
  let context, tap
  function sound() {
    if (context) return context
    const next = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE })
    try {
      // Optional QA tap, e.g. a MediaStreamAudioDestinationNode. Only the
      // caller that supplied it decides whether to record its own stream.
      tap = output?.(next)
      if (tap && tap.context !== next) throw Error('Audio tap needs the playback context')
      return (context = next)
    } catch (error) {
      void next.close().catch(() => {})
      throw error
    }
  }
  let queue = Promise.resolve()

  // One in-flight sentence or question. Invalidating a generation also drops
  // work that had not started when stop was requested.
  function enqueue(work) {
    const ticket = generation
    const job = queue.then(() => {
      if (disposed) throw Error('Renderer closed')
      if (ticket === generation) return work(ticket)
    })
    queue = job.catch(() => {})
    return job
  }

  async function capture() {
    const ticket = ++captureId
    let canvas = host.shadowRoot?.querySelector('canvas')
    if (!canvas) throw Error('No WebGPU portrait canvas')
    const until = performance.now() + 5000
    let next = performance.now()
    let started = false,
      ready = false
    async function tick() {
      if (disposed || ticket !== captureId) return
      // Pocket can restart its worker and replace the canvas during a
      // session. Never keep encoding the detached worker's last frame.
      const active = host.shadowRoot?.querySelector('canvas')
      if (active && active !== canvas) {
        canvas = active
        started = false
      }
      const now = epoch()
      paint.drawImage(canvas, 0, 0, 512, 512)
      if (!started && !paint.getImageData(250, 250, 12, 12).data.some((v, i) => i % 4 !== 3 && v > 4)) {
        // Initial selection already has a retry loop. Keep polling when
        // the replacement worker isn't painted yet.
        if (ready) timer = setTimeout(() => tick().catch(() => status('Capture failed')), 40)
        return
      }
      started = ready = true
      // Bound backpressure to one JPEG while the host is busy.
      await frame(picture.toDataURL('image/jpeg', 0.85).split(',')[1], now)
      if (disposed || ticket !== captureId) return
      next = Math.max(next + 40, performance.now())
      timer = setTimeout(
        () => {
          tick().catch(() => {
            if (ticket !== captureId || disposed) return
            selected = undefined
            status('Capture failed')
          })
        },
        Math.max(0, next - performance.now())
      )
    }
    do {
      if (disposed || ticket !== captureId) return
      await tick()
      if (started) return
      if (performance.now() >= until) throw Error('WebGPU did not produce a portrait')
      await new Promise((resolve) => setTimeout(resolve, 16))
    } while (!started)
  }

  function select(id) {
    if (!sdk.characters.some((person) => person.id === id)) return Promise.reject(Error('Unknown character'))
    return enqueue(async () => {
      if (selected === id && actor) return
      clearTimeout(timer)
      captureId++
      selected = undefined
      try {
        if (actor) await actor.change({ character: id })
        else {
          // SDK createAvatar waits for requestAdapter() before loading any
          // files. Overlap its capability check with independent asset IO.
          actor = new sdk.Avatar(host, { thrifty: false, credit: true, label: true })
          const ready = actor.change({ character: id })
          // The context constructor may take hundreds of milliseconds.
          // Prime it once requests are in flight without delaying the JPEG.
          const prime = setTimeout(() => {
            if (disposed) return
            try {
              sound()
            } catch {
              status('Audio unavailable')
            }
          }, 80)
          const [missing] = await Promise.all([sdk.missing(false), ready]).finally(() => clearTimeout(prime))
          if (missing) throw Error('Missing WebGPU capability: ' + missing)
        }
        if (disposed) {
          actor.destroy()
          return
        }
        await capture()
        if (!disposed) selected = id
      } catch (error) {
        actor?.destroy()
        actor = undefined
        throw error
      }
    })
  }

  function play(pcmBase64, id) {
    return enqueue(async (ticket) => {
      if (!actor || !selected) throw Error('No portrait selected')
      if (!Number.isSafeInteger(id) || id < 0) throw Error('A numeric playback ID is required')
      const samples = decode(pcmBase64)
      const ctx = sound()
      if (ctx.state !== 'running') {
        void ctx.resume().catch(() => {})
        const until = performance.now() + 2000
        while (ctx.state !== 'running' && ticket === generation) {
          if (performance.now() >= until) throw Error('Audio output is suspended')
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
      }
      if (ticket !== generation) return
      const buffer = ctx.createBuffer(1, samples.length, RATE)
      buffer.copyToChannel(samples, 0)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      if (tap && tap !== ctx.destination) source.connect(tap)
      // The SDK plans lips ahead in 40 ms steps. Feed the identical PCM and
      // speaker timestamp to its public synchronization API.
      const start = ctx.currentTime + motionLead(actor.stats) / 1000
      const at = outputTime(ctx, start)
      actor.follow(samples, at)
      actor.followed()
      await new Promise((resolve, reject) => {
        let onset,
          fired = false
        const notify = (ended = false) => {
          if (fired || ticket !== generation) return
          const time = outputTime(ctx, start)
          const left = time - epoch()
          if (!ended && left > 2 && left < 500) {
            onset = setTimeout(notify, Math.ceil(left))
            return
          }
          fired = true
          try {
            audio(id, time)
          } catch (e) {
            reject(e)
          }
        }
        const finish = () => {
          clearTimeout(onset)
          source.disconnect()
          source.onended = null
          current = undefined
          resolve()
        }
        current = () => {
          source.stop()
          finish()
        }
        source.onended = () => {
          notify(true)
          finish()
        }
        try {
          source.start(start)
          onset = setTimeout(notify, Math.max(0, at - epoch()))
        } catch (error) {
          reject(error)
          finish()
        }
      })
    })
  }

  function chat(question, name, history, role) {
    return enqueue(async (ticket) => {
      if (ticket !== generation) return ''
      vision = new AbortController()
      const { signal } = vision
      try {
        // No look callback or image. Each invocation gets only its own
        // approved text context. The SDK reuses the loaded worker.
        brain = sdk.onDevice({ name, role })
        status('Loading local chat')
        await brain.load(undefined, signal)
        if (signal.aborted) return ''
        let reply = ''
        for await (const sentence of brain(question, history, signal)) {
          if (signal.aborted) return ''
          reply = (reply + ' ' + sentence).trim()
          if (reply.length >= 320) break
        }
        return reply
      } finally {
        vision = undefined
      }
    })
  }

  function ask(jpegBase64, question) {
    return enqueue(async (ticket) => {
      if (typeof question !== 'string' || !question.trim()) throw Error('Question required')
      if (typeof jpegBase64 !== 'string' || jpegBase64.length > 478000) throw Error('Expected a small JPEG')
      const raw = bytes(jpegBase64)
      if (raw.length > 350 * 1024 || raw[0] !== 255 || raw[1] !== 216) throw Error('Expected a small JPEG')
      const image = await createImageBitmap(new Blob([raw], { type: 'image/jpeg' }))
      try {
        if (image.width > 512 || image.height > 512) throw Error('Image exceeds 512 pixels')
        if (ticket !== generation) return ''
        vision = new AbortController()
        const { signal } = vision
        status('Loading local vision')
        brain = sdk.onDevice({ look: async () => createImageBitmap(image) })
        await brain.load(undefined, signal)
        if (signal.aborted) return ''
        let response = ''
        for await (const line of brain('Look at this picture. ' + question, [], signal)) response += line + ' '
        if (!response.trim() && !signal.aborted) throw Error('No local answer')
        return response.trim()
      } finally {
        image.close()
        vision = undefined
      }
    })
  }

  function stop() {
    generation++
    current?.()
    actor?.stop()
    vision?.abort()
    if (vision) brain?.end()
  }
  function destroy() {
    if (disposed) return
    disposed = true
    clearTimeout(timer)
    stop()
    brain?.end()
    actor?.destroy()
    void context?.close().catch(() => {})
  }
  return { select, play, ask, chat, stop, destroy }
}

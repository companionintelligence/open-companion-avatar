import { createElement } from 'react'
import { act, fireEvent, render } from '@testing-library/react'
import { PhoneCall } from './PhoneCall'
import { afterEach, expect, test, vi } from 'vitest'
import { isPhoneCall, PresenterSession } from './session'
import { MAX_WAIT } from './turn'

function microphone() {
  const track = { stop: vi.fn() }
  return { track, getTracks: () => [track] }
}

type Stream = ReturnType<typeof microphone>
type State = Parameters<ConstructorParameters<typeof PresenterSession>[2]>[0]

function studio(voiceFirst = false, actor: 'john' | 'mara' = 'john') {
  vi.useFakeTimers()
  vi.setSystemTime(0)
  vi.stubGlobal('requestAnimationFrame', (tick: FrameRequestCallback) =>
    window.setTimeout(() => tick(performance.now()), 10),
  )
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id))
  const stream = microphone()
  const getUserMedia = vi.fn(() => Promise.resolve(stream))
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })

  class Socket {
    static current: Socket
    onopen!: () => void
    onclose!: () => void
    onmessage!: (event: { data: string | ArrayBuffer }) => void
    send = vi.fn<(payload: string | Int16Array) => void>()
    close = vi.fn()
    constructor(url: string) {
      expect(url).toBe((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/session')
      Socket.current = this
    }
    receive(data: object) {
      this.onmessage({ data: JSON.stringify(data) })
    }
  }
  vi.stubGlobal('WebSocket', Socket)

  const inputs: Input[] = []
  class Input {
    port = { onmessage: (_event: { data: unknown }) => {}, postMessage: vi.fn() }
    connect = vi.fn()
    disconnect = vi.fn()
    constructor() {
      inputs.push(this)
    }
  }
  vi.stubGlobal('AudioWorkletNode', Input)

  const contexts: Audio[] = []
  const starts: number[] = []
  const stop = vi.fn()
  class Audio {
    destination = {}
    audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) }
    resume = vi.fn().mockResolvedValue(undefined)
    close = vi.fn().mockResolvedValue(undefined)
    createAnalyser = () => ({ connect: vi.fn() })
    createMediaStreamSource = () => ({ connect: vi.fn() })
    constructor() {
      contexts.push(this)
    }
    get currentTime() {
      return Date.now() / 1000
    }
    createBuffer(_: number, samples: number, rate: number) {
      return { duration: samples / rate, getChannelData: () => new Float32Array(samples) }
    }
    createBufferSource() {
      return { connect: vi.fn(), disconnect: vi.fn(), stop, start: (time: number) => starts.push(time) }
    }
  }
  vi.stubGlobal('AudioContext', Audio)

  const changes: State[] = []
  const canvas = document.createElement('canvas')
  const portrait = document.createElement('canvas')
  const session = new PresenterSession(actor, canvas, (s) => changes.push(s), portrait, voiceFirst)
  const socket = Socket.current
  socket.onopen()
  const state = () => changes.at(-1)
  const controls = () =>
    socket.send.mock.calls.flatMap(([data]) => (typeof data === 'string' ? [JSON.parse(data)] : []))
  const packets = () => socket.send.mock.calls.flatMap(([data]) => (typeof data === 'string' ? [] : [data]))
  function ready(renderer = 'gaussian') {
    socket.receive({ event: 'intro', via: 'pool' })
    socket.receive({ event: 'ready', id: 'one', renderer })
    expect(state()?.phase).toBe('Ready')
  }
  function delayPermission() {
    let grant!: (stream: Stream) => void
    getUserMedia.mockImplementationOnce(
      () =>
        new Promise<Stream>((resolve) => {
          grant = resolve
        }),
    )
    return (mic: Stream) => grant(mic)
  }
  async function submit() {
    await session.listen()
    const { port } = inputs.at(-1)!
    expect(state()?.phase).toBe('Listening')
    session.sendMic()
    expect(port.postMessage).toHaveBeenCalledWith('finish')
    expect(state()?.phase).toBe('Thinking')
    const pcm = new Int16Array(16000).fill(23)
    port.onmessage({ data: pcm })
    return pcm
  }
  return {
    canvas,
    portrait,
    session,
    socket,
    latestSocket: () => Socket.current,
    state,
    ready,
    submit,
    controls,
    packets,
    stream,
    getUserMedia,
    delayPermission,
    inputs,
    contexts,
    changes,
    stop,
    starts,
  }
}

const phrase = {
  event: 'speech',
  text: 'Hello.',
  rate: 24000,
  seq: 0,
  offset: 0,
  pcm: btoa('\0'.repeat(4800)),
  timings: { visemes: ['aa'], vtimes: [0], vdurations: [100] },
}

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('one cached silent portrait persists across turns without entering the live frame or audio clock', async () => {
  const s = studio()
  const still = vi.fn()
  const live = vi.fn()
  Object.defineProperty(s.portrait, 'getContext', { value: () => ({ drawImage: still }) })
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage: live }) })
  const frames = Array.from({ length: 4 }, () => ({ width: 448, height: 448, close: vi.fn() }))
  let decoded = 0
  vi.stubGlobal('createImageBitmap', async () => frames[decoded++])
  s.ready('both')
  const packet = { event: 'idle', id: 'one', seq: 0, pts_ms: 0, jpeg: 'AQ==' }
  s.socket.receive({ ...packet, id: 'prior' })
  for (let seq = 0; seq < 32; seq++) s.socket.receive({ ...packet, seq, pts_ms: seq * 40 })
  await vi.advanceTimersByTimeAsync(1)
  expect(decoded).toBe(1)
  expect(still).toHaveBeenCalledWith(frames[0], 0, 0)
  expect(frames[0].close).toHaveBeenCalledOnce()
  expect(s.state()).toMatchObject({ phase: 'Ready', idle: true, video: false })
  await s.submit()
  expect(s.state()).toMatchObject({ phase: 'Thinking', idle: true, video: false })
  expect(s.starts).toHaveLength(0)
  expect(live).not.toHaveBeenCalled()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  for (let seq = 0; seq < 3; seq++) s.socket.receive({ ...packet, event: 'frame', seq, pts_ms: 40 * seq })
  s.socket.receive({ event: 'end', id: 'one', frames: 3 })
  await vi.advanceTimersByTimeAsync(5)
  expect(live).toHaveBeenCalledWith(frames[1], 0, 0)
  expect(s.state()?.video).toBe(true)
  expect(s.starts).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(250)
  expect(s.state()).toMatchObject({ phase: 'Ready', idle: true, video: false })
  await s.submit()
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'both' })
  s.socket.receive({ ...packet, id: 'two' })
  await vi.advanceTimersByTimeAsync(1)
  expect(still).toHaveBeenCalledOnce()
  expect(decoded).toBe(4)
  s.session.close()
  for (const frame of frames) expect(frame.close).toHaveBeenCalledOnce()
})

test('bad idle data and a late idle decode cannot interrupt fallback speech', async () => {
  const s = studio()
  const still = vi.fn()
  Object.defineProperty(s.portrait, 'getContext', { value: () => ({ drawImage: still }) })
  const bitmap = { width: 448, height: 448, close: vi.fn() }
  let finish!: () => void
  vi.stubGlobal('createImageBitmap', async () => {
    await new Promise<void>((resolve) => (finish = resolve))
    return bitmap
  })
  s.ready('both')
  const packet = { event: 'idle', id: 'one', seq: 0, pts_ms: 0, jpeg: 'AQ==' }
  s.socket.receive({ ...packet, jpeg: '!' })
  s.socket.receive(packet)
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  s.socket.receive({ event: 'end', id: 'one', frames: 0 })
  finish()
  await vi.advanceTimersByTimeAsync(55)
  expect(s.state()).toMatchObject({ phase: 'Speaking', idle: false, video: false })
  expect(s.starts).toEqual([0.025])
  expect(still).not.toHaveBeenCalled()
  expect(bitmap.close).toHaveBeenCalledOnce()
  s.session.close()
})

test('Gaussian playback uses the voice clock and waits for a fresh turn id before forwarding follow-up PCM', async () => {
  const s = studio()
  expect(s.controls()).toEqual([
    expect.objectContaining({ op: 'boot', name: 'john', flash: true, progressive: true }),
  ])
  s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
  await s.session.listen()
  expect(s.getUserMedia).not.toHaveBeenCalled()
  s.socket.receive({ event: 'intro', via: 'pool' })
  const first = await s.submit()
  expect(s.packets()).toEqual([first])
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  s.socket.receive({ event: 'heard', text: 'Question' })
  expect(s.state()?.caption).toBe('Question')
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  expect(s.starts).toEqual([0.025])
  vi.advanceTimersByTime(40)
  expect(s.session.active).toBe(0)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: false, caption: 'Hello.' })
  expect(s.session.speech().actions.getSpeechTimings()).toMatchObject({ revision: 1, visemes: ['aa'] })
  vi.advanceTimersByTime(100)
  expect(s.state()?.phase).toBe('Ready')
  expect(s.session.active).toBeUndefined()

  s.getUserMedia.mockResolvedValueOnce(microphone())
  const second = await s.submit()
  expect(s.controls().slice(1)).toEqual([{ op: 'next' }])
  expect(s.packets()).toHaveLength(1)
  s.socket.receive({ event: 'end', id: 'one', frames: 0 })
  expect(s.packets()).toHaveLength(1)
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
  expect(s.packets()[1]).toBe(second)
  s.socket.receive({ ...phrase, text: 'Welcome back.' })
  s.socket.receive({ event: 'spoken' })
  vi.advanceTimersByTime(40)
  expect(s.session.speech().actions.getCurrentSpeechInfo().text).toBe('Welcome back.')
  expect(s.session.speech().actions.getSpeechTimings()?.revision).toBe(2)
  vi.advanceTimersByTime(100)
  expect(s.state()?.phase).toBe('Ready')
  s.session.close()
})

test.each(['discard', 'timeout'])(
  '%s releases the microphone and ignores any delayed worklet data',
  async (reason) => {
    const s = studio()
    s.ready()
    await s.session.listen()
    if (reason === 'discard') s.session.discard()
    else vi.advanceTimersByTime(19000)
    expect(s.state()?.phase).toBe('Ready')
    expect(s.stream.track.stop).toHaveBeenCalledOnce()
    expect(s.inputs[0].disconnect).toHaveBeenCalledOnce()
    expect(s.contexts[1].close).toHaveBeenCalledOnce()
    s.inputs[0].port.onmessage({ data: new Int16Array(16000) })
    s.session.sendMic()
    expect(s.packets()).toHaveLength(0)
    expect(s.controls()).toHaveLength(1)
    s.session.close()
  },
)

test.each(['discard', 'close'] as const)(
  'a slow permission grant cannot reopen the mic after %s',
  async (action) => {
    const s = studio()
    s.ready()
    const grant = s.delayPermission()
    const opening = s.session.listen()
    await s.session.listen()
    expect(s.getUserMedia).toHaveBeenCalledOnce()
    expect(s.state()?.phase).toBe('Opening mic')
    s.session[action]()
    const count = s.changes.length
    grant(s.stream)
    await opening
    expect(s.stream.track.stop).toHaveBeenCalledOnce()
    expect(s.inputs).toHaveLength(0)
    expect(s.packets()).toHaveLength(0)
    expect(s.changes).toHaveLength(count)
    if (action === 'discard') expect(s.state()?.phase).toBe('Ready')
    s.session.close()
  },
)

test('closing during capture is idempotent and suppresses callbacks, socket events and deadlines', async () => {
  const s = studio()
  s.ready()
  await s.session.listen()
  const count = s.changes.length
  s.session.close()
  s.session.close()
  s.socket.onclose()
  s.socket.receive(phrase)
  s.inputs[0].port.onmessage({ data: new Int16Array(16000) })
  vi.advanceTimersByTime(60000)
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  for (const ctx of s.contexts) expect(ctx.close).toHaveBeenCalledOnce()
  expect(s.socket.close).toHaveBeenCalledOnce()
  expect(s.changes).toHaveLength(count)
  expect(s.packets()).toHaveLength(0)
  expect(s.starts).toHaveLength(0)
})

test('waiting for frame zero is bounded even if the service never sends a frame', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  vi.advanceTimersByTime(400)
  s.socket.receive(phrase)
  vi.advanceTimersByTime(MAX_WAIT - 1)
  expect(s.starts).toHaveLength(0)
  vi.advanceTimersByTime(1)
  expect(s.starts).toHaveLength(1)
  expect(s.starts[0]).toBeCloseTo(0.4 + MAX_WAIT / 1000 + 0.025)
  s.socket.receive({ event: 'spoken' })
  vi.advanceTimersByTime(40)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: false })
  s.socket.receive({ event: 'end', id: 'one', frames: 0 })
  vi.advanceTimersByTime(110)
  expect(s.state()?.phase).toBe('Ready')
  s.session.close()
})

test('an explicit empty video stream falls back immediately without missing audio', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  s.socket.receive({ event: 'end', id: 'one', frames: 0 })
  expect(s.starts).toEqual([0.025])
  vi.advanceTimersByTime(40)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: false })
  vi.advanceTimersByTime(MAX_WAIT)
  expect(s.state()).toMatchObject({ phase: 'Ready', video: false })
  expect(s.starts).toHaveLength(1)
  s.session.close()
})

test.each([true, false])(
  'a split opening block gets a single bounded grace interval, remaining frames = %s',
  async (resume) => {
    const s = studio()
    const drawImage = vi.fn()
    Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
    const frames = Array.from({ length: 3 }, () => ({ width: 448, height: 448, close: vi.fn() }))
    let decoded = 0
    vi.stubGlobal('createImageBitmap', async () => frames[decoded++])
    const frame = (seq: number) =>
      s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: 40 * seq, jpeg: 'AQ==' })
    s.ready('both')
    await s.submit()
    s.socket.receive(phrase)
    s.socket.receive({ event: 'spoken' })
    vi.advanceTimersByTime(638)
    frame(0)
    await vi.advanceTimersByTimeAsync(238)
    expect(s.starts).toHaveLength(0)
    if (resume) {
      frame(1)
      await vi.advanceTimersByTimeAsync(25)
      frame(2)
      await vi.advanceTimersByTimeAsync(5)
      expect(s.state()).toMatchObject({ phase: 'Thinking', video: true })
      expect(drawImage).toHaveBeenCalledWith(frames[0], 0, 0)
      expect(s.starts[0]).toBeCloseTo(0.946)
    } else {
      await vi.advanceTimersByTimeAsync(220)
      expect(drawImage).not.toHaveBeenCalled()
      expect(s.starts[0]).toBeCloseTo(1.075)
      expect(s.state()).toMatchObject({ phase: 'Speaking', video: false })
    }
    expect(s.starts).toHaveLength(1)
    s.session.close()
  },
)

test.each([
  [false, 1538, 1625],
  [true, 1100, 1185],
  [false, 2120, 2145],
])('limits extra video wait after a slow response (hands free %s, speech at %i ms)', async (handsFree, delay, scheduled) => {
  const s = studio()
  s.ready('both')
  if (handsFree) {
    await s.session.listen(true)
    const { port } = s.inputs[0]
    port.onmessage({ data: 'onset' })
    port.onmessage({ data: new Int16Array(16000) })
  } else await s.submit()
  vi.advanceTimersByTime(delay)
  s.socket.receive(phrase)
  vi.advanceTimersByTime(scheduled - 25 - delay)
  expect(s.starts).toHaveLength(1)
  expect(s.starts[0]).toBeCloseTo(scheduled / 1000)
  expect(s.state()?.video).toBe(false)
})

// Captured intervals from Send, rounded to the nearest millisecond. A third
// JPEG is deliberately withheld to exercise pressure at the old 1.6 s cutoff.
test.each([
  [1122, 1782, 1790],
  [1174, 1639, 1647],
  [1171, 1628, 1635],
])('the live stream opens on frame zero when PCM arrives at %i ms', async (pcm, first, second) => {
  const s = studio()
  const drawImage = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
  const frames = Array.from({ length: 2 }, () => ({ width: 448, height: 448, close: vi.fn() }))
  let seq = 0
  vi.stubGlobal('createImageBitmap', async () => frames[seq++])
  const frame = (seq: number) =>
    s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: 40 * seq, jpeg: 'AQ==' })
  s.ready('both')
  await s.submit()
  vi.advanceTimersByTime(pcm)
  s.socket.receive(phrase)
  vi.advanceTimersByTime(first - pcm)
  frame(0)
  await vi.advanceTimersByTimeAsync(second - first)
  expect(s.starts).toHaveLength(0)
  frame(1)
  await vi.advanceTimersByTimeAsync(1)
  // A pair outside the final 150 ms still waits for the next packet.
  if (!s.starts.length) await vi.advanceTimersByTimeAsync(1830 - second)
  expect(s.state()).toMatchObject({ phase: 'Thinking', video: true })
  expect(drawImage.mock.calls.map(([bitmap]) => bitmap)).toEqual([frames[0]])
  expect(s.starts).toHaveLength(1)
  expect(s.starts[0] - s.contexts[0].currentTime).toBeGreaterThan(0.04)
  expect(s.starts[0]).toBeLessThanOrEqual(1.876)
  s.session.close()
})

test('a slow output route consumes the opening extension before speech is scheduled', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  Object.assign(s.contexts[0], { baseLatency: 0.025, outputLatency: 0.2 })
  vi.advanceTimersByTime(1170)
  s.socket.receive(phrase)
  vi.advanceTimersByTime(459)
  expect(s.starts).toEqual([])
  vi.advanceTimersByTime(1)
  expect(s.starts[0]).toBeCloseTo(1.655)
  expect(s.state()?.video).toBe(false)
  s.session.close()
})

test('a Hub turn inside the budget paints frame zero before scheduling speech and plays subsequent audio continuously', async () => {
  const s = studio()
  const drawImage = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
  const frames = Array.from({ length: 5 }, (_, seq) => ({ seq, width: 448, height: 448, close: vi.fn() }))
  let decoded = 0
  let finish!: () => void
  vi.stubGlobal('createImageBitmap', async () => {
    const frame = frames[decoded++]
    if (frame.seq === 1) await new Promise<void>((resolve) => (finish = resolve))
    return frame
  })
  s.ready('both')
  await s.submit()
  vi.advanceTimersByTime(1000)
  s.socket.receive(phrase)
  vi.advanceTimersByTime(520)
  s.socket.receive({ ...phrase, seq: 1, offset: 2400, text: 'Next.' })
  s.socket.receive({ event: 'spoken' })
  for (const { seq } of frames)
    s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: seq * 40, jpeg: 'AQ==' })
  s.socket.receive({ event: 'end', id: 'one', frames: frames.length })
  await vi.advanceTimersByTimeAsync(15)
  expect(s.starts).toHaveLength(0)
  expect(drawImage).not.toHaveBeenCalled()
  finish()
  await vi.advanceTimersByTimeAsync(1)
  expect(s.state()).toMatchObject({ phase: 'Thinking', video: true })
  expect(drawImage.mock.calls.map(([frame]) => frame.seq)).toEqual([0])
  expect(s.starts[0] - s.contexts[0].currentTime).toBeGreaterThan(0.03)
  expect(s.starts[1]).toBeCloseTo(s.starts[0] + 0.1)
  expect(s.session.active).toBeUndefined()
  await vi.advanceTimersByTimeAsync(320)
  expect(drawImage.mock.calls.map(([frame]) => frame.seq)).toEqual([0, 1, 2, 3, 4])
  expect(s.state()).toMatchObject({ phase: 'Ready', video: false })
  for (const bitmap of frames) expect(bitmap.close).toHaveBeenCalledOnce()
  s.session.close()
})

test('a reset during visible preroll stops audio and releases every queued image', async () => {
  const s = studio()
  const drawImage = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
  const frames = Array.from({ length: 3 }, () => ({ width: 448, height: 448, close: vi.fn() }))
  let decoded = 0
  vi.stubGlobal('createImageBitmap', async () => frames[decoded++])
  s.ready('both')
  await s.submit()
  s.socket.receive(phrase)
  for (const seq of frames.keys())
    s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: seq * 40, jpeg: 'AQ==' })
  await vi.advanceTimersByTimeAsync(10)
  expect(s.state()).toMatchObject({ phase: 'Thinking', video: true })
  expect(s.starts).toEqual([0.15])
  expect(s.session.active).toBeUndefined()
  s.session.close()
  await vi.advanceTimersByTimeAsync(30000)
  expect(s.contexts[0].close).toHaveBeenCalledOnce()
  expect(s.changes.some((state) => state.phase === 'Speaking')).toBe(false)
  expect(drawImage).toHaveBeenCalledOnce()
  for (const bitmap of frames) expect(bitmap.close).toHaveBeenCalledOnce()
})

test.each([false, true])(
  'a partial last frame has a bounded display interval with stalled decode = %s',
  async (stall) => {
    const s = studio()
    const drawImage = vi.fn()
    Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
    const frames = Array.from({ length: 4 }, (_, seq) => ({ seq, width: 448, height: 448, close: vi.fn() }))
    let decoded = 0
    let finish!: () => void
    vi.stubGlobal('createImageBitmap', async () => {
      const frame = frames[decoded++]
      if (stall && frame.seq === 3) await new Promise<void>((resolve) => (finish = resolve))
      return frame
    })
    s.ready('both')
    await s.submit()
    // The last 25 Hz frame overlaps the voice by just one sample.
    s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(2 * (3 * 960 + 1))) })
    s.socket.receive({ event: 'spoken' })
    for (const { seq } of frames)
      s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: seq * 40, jpeg: 'AQ==' })
    s.socket.receive({ event: 'end', id: 'one', frames: frames.length })
    await vi.advanceTimersByTimeAsync(180)
    expect(s.starts).toEqual([0.045])
    expect(s.session.active).toBeUndefined()
    expect(s.state()).toMatchObject({ phase: 'Speaking', video: true })
    const draws = () => drawImage.mock.calls.map(([frame]) => frame.seq)
    expect(draws()).toEqual(stall ? [0, 1, 2] : [0, 1, 2, 3])
    await vi.advanceTimersByTimeAsync(80)
    expect(s.state()).toMatchObject({ phase: 'Ready', video: false })
    if (stall) finish()
    await vi.advanceTimersByTimeAsync(10)
    expect(draws()).toEqual(stall ? [0, 1, 2] : [0, 1, 2, 3])
    for (const bitmap of frames) expect(bitmap.close).toHaveBeenCalledOnce()
    s.session.close()
  },
)

test('stopping while the first picture decodes cancels the delayed voice and releases the image', async () => {
  const s = studio()
  const bitmap = { width: 448, height: 448, close: vi.fn() }
  let finish!: () => void
  vi.stubGlobal('createImageBitmap', async () => {
    await new Promise<void>((resolve) => (finish = resolve))
    return bitmap
  })
  s.ready('both')
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'frame', id: 'one', seq: 0, pts_ms: 0, jpeg: 'AQ==' })
  s.session.close()
  finish()
  await vi.advanceTimersByTimeAsync(30000)
  expect(s.starts).toHaveLength(0)
  expect(bitmap.close).toHaveBeenCalledOnce()
  expect(s.contexts[0].close).toHaveBeenCalledOnce()
})

test('a superseded permission request cannot replace a newer microphone', async () => {
  const s = studio()
  s.ready()
  const grant = s.delayPermission()
  const firstAttempt = s.session.listen()
  s.session.discard()
  await s.session.listen()
  const stale = microphone()
  grant(stale)
  await firstAttempt
  expect(stale.track.stop).toHaveBeenCalledOnce()
  expect(s.stream.track.stop).not.toHaveBeenCalled()
  expect(s.state()?.phase).toBe('Listening')
  expect(s.inputs).toHaveLength(1)
  s.session.discard()
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  expect(s.packets()).toHaveLength(0)
  s.session.close()
})

test('denying permission releases the recorder and allows an explicit retry', async () => {
  const s = studio()
  s.ready()
  s.getUserMedia.mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'))
  await s.session.listen()
  expect(s.state()).toMatchObject({ phase: 'Ready', error: expect.stringMatching(/microphone/i) })
  expect(s.contexts[1].close).toHaveBeenCalledOnce()
  expect(s.inputs).toHaveLength(0)
  expect(s.packets()).toHaveLength(0)
  await s.session.listen()
  expect(s.state()).toMatchObject({ phase: 'Listening', error: '' })
  s.session.close()
})

test('a missing follow-up handshake times out without leaking the buffered question', async () => {
  const s = studio()
  s.ready()
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  vi.advanceTimersByTime(140)
  s.getUserMedia.mockResolvedValueOnce(microphone())
  await s.submit()
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  vi.advanceTimersByTime(30000)
  expect(s.state()?.phase).toBe('Offline')
  expect(s.socket.close).toHaveBeenCalledOnce()
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
  expect(s.packets()).toHaveLength(1)
})

test('refuses a non-pool session before microphone access', async () => {
  const s = studio()
  s.socket.receive({ event: 'intro', via: 'direct' })
  s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
  await s.session.listen()
  expect(s.state()?.phase).toBe('Offline')
  expect(s.socket.close).toHaveBeenCalledOnce()
  expect(s.getUserMedia).not.toHaveBeenCalled()
  expect(s.packets()).toHaveLength(0)
})

test.each([3999, 320001])('rejects a capture of %i samples without sending it', async (count) => {
  const s = studio()
  s.ready()
  await s.session.listen()
  s.session.sendMic()
  s.inputs[0].port.onmessage({ data: new Int16Array(count) })
  expect(s.state()).toMatchObject({ phase: 'Ready', error: expect.stringMatching(/question/i) })
  expect(s.packets()).toHaveLength(0)
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  s.session.close()
})

test('a malformed speech offset fails safely when the first frame times out', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  s.socket.receive({ ...phrase, offset: 1 })
  expect(() => vi.advanceTimersByTime(MAX_WAIT + 20)).not.toThrow()
  expect(s.state()?.phase).toBe('Offline')
  expect(s.socket.close).toHaveBeenCalledOnce()
  expect(s.starts).toHaveLength(0)
  expect(s.session.active).toBeUndefined()
})

test('late video joins an active Gaussian turn only after twelve frames and is released on close', async () => {
  const s = studio()
  const drawImage = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
  const frames = Array.from({ length: 12 }, () => ({ width: 64, height: 64, close: vi.fn() }))
  let decoded = 0
  vi.stubGlobal('createImageBitmap', async () => frames[decoded++])
  s.ready('both')
  await s.submit()
  s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(24000)) })
  vi.advanceTimersByTime(MAX_WAIT + 40)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: false })
  const frame = (seq: number) =>
    s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: 40 * seq, jpeg: 'AQ==', aperture: 0.1 })
  for (let i = 0; i < 11; i++) frame(i)
  await vi.advanceTimersByTimeAsync(10)
  expect(drawImage).not.toHaveBeenCalled()
  frame(11)
  await vi.advanceTimersByTimeAsync(10)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: true })
  expect(drawImage).toHaveBeenCalledWith(frames[0], 0, 0)
  expect(s.starts).toHaveLength(1)
  s.session.close()
  for (const bitmap of frames) expect(bitmap.close).toHaveBeenCalledOnce()
})

test.each(['pool', 'direct', 'dedicated'])('only an explicitly configured worker can use %s', async (via) => {
  const enable = document.createElement('meta')
  enable.name = 'avatar-live-presenter'
  enable.content = 'enabled'
  const route = document.createElement('meta')
  route.name = 'avatar-inference'
  route.content = 'dedicated'
  vi.stubGlobal('location', new URL('http://127.0.0.1:53535/?presenter=john'))
  document.head.append(enable, route)
  try {
    const s = studio()
    s.socket.receive({ event: 'intro', via })
    s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
    expect(s.state()?.phase).toBe(via === 'dedicated' ? 'Ready' : 'Offline')
    if (via === 'dedicated') {
      s.socket.receive({ event: 'intro', via: 'pool' })
      expect(s.state()?.phase).toBe('Offline')
    }
    expect(s.getUserMedia).not.toHaveBeenCalled()
    s.session.close()
  } finally {
    enable.remove()
    route.remove()
  }
})

test('a stalled decoder cannot block later images or replay old frames once audio has moved on', async () => {
  const s = studio()
  const drawImage = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
  const frames = Array.from({ length: 43 }, (_, seq) => ({ seq, width: 448, height: 448, close: vi.fn() }))
  let decoded = 0
  let finish!: () => void
  vi.stubGlobal('createImageBitmap', async () => {
    const frame = frames[decoded++]
    if (frame.seq === 8) await new Promise<void>((resolve) => (finish = resolve))
    return frame
  })
  s.ready('both')
  await s.submit()
  s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(96000)) })
  s.socket.receive({ event: 'spoken' })
  for (const frame of frames)
    s.socket.receive({ event: 'frame', id: 'one', seq: frame.seq, pts_ms: 40 * frame.seq, jpeg: 'AQ==' })
  await vi.advanceTimersByTimeAsync(365)
  expect(s.starts).toEqual([0.045])
  expect(s.state()?.video).toBe(true)
  await vi.advanceTimersByTimeAsync(140)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: false })
  expect(drawImage.mock.lastCall?.[0].seq).toBe(7)
  const beforeRecovery = drawImage.mock.calls.length
  await vi.advanceTimersByTimeAsync(250)
  expect(s.state()?.video).toBe(true)
  expect(drawImage.mock.calls[beforeRecovery][0].seq).toBe(16)
  finish()
  await vi.advanceTimersByTimeAsync(260)
  expect(frames[8].close).toHaveBeenCalledOnce()
  const draws = drawImage.mock.calls.map(([frame]) => frame.seq)
  expect(draws).toEqual([...new Set(draws)].sort((a, b) => a - b))
  expect(draws).not.toContain(8)
  expect(s.starts).toEqual([0.045])
  s.session.close()
  for (const frame of frames) expect(frame.close).toHaveBeenCalledOnce()
})

test.each(['before', 'after'] as const)(
  'a prepared turn survives a discard %s its renderer handshake without forwarding voice',
  async (discard) => {
    const s = studio()
    s.ready()
    await s.submit()
    s.socket.receive(phrase)
    s.socket.receive({ event: 'spoken' })
    vi.advanceTimersByTime(140)
    s.getUserMedia.mockResolvedValueOnce(microphone())
    await s.session.listen()
    const stale = s.inputs.at(-1)!
    expect(s.controls().slice(1)).toEqual([{ op: 'next' }])
    expect(s.packets()).toHaveLength(1)
    if (discard === 'before') s.session.discard()
    s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
    if (discard === 'after') {
      expect(s.state()?.phase).toBe('Listening')
      s.session.discard()
    }
    expect(s.state()?.phase).toBe('Ready')
    stale.port.onmessage({ data: new Int16Array(16000) })
    expect(s.packets()).toHaveLength(1)
    s.getUserMedia.mockResolvedValueOnce(microphone())
    const submitted = await s.submit()
    expect(s.packets()[1]).toBe(submitted)
    expect(s.controls().slice(1)).toEqual([{ op: 'next' }])
    s.session.close()
  },
)

test('the renderer can be ready while listening but receives no audio until Send', async () => {
  const s = studio()
  s.ready()
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  vi.advanceTimersByTime(140)
  s.getUserMedia.mockResolvedValueOnce(microphone())
  await s.session.listen()
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'both' })
  expect(s.state()?.phase).toBe('Listening')
  expect(s.packets()).toHaveLength(1)
  vi.advanceTimersByTime(4500)
  s.session.sendMic()
  const data = new Int16Array(16000)
  s.inputs.at(-1)!.port.onmessage({ data })
  expect(s.packets()[1]).toBe(data)
  expect(s.state()?.phase).toBe('Thinking')
  s.session.close()
})

test.each(['listening', 'submitted', 'discarded'] as const)(
  'late images do not lock the next microphone while its turn is %s',
  async (when) => {
    const s = studio()
    const decode = vi.fn()
    vi.stubGlobal('createImageBitmap', decode)
    s.ready('both')
    await s.submit()
    s.socket.receive(phrase)
    s.socket.receive({ event: 'spoken' })
    await vi.advanceTimersByTimeAsync(MAX_WAIT + 245)
    expect(s.state()).toMatchObject({ phase: 'Ready', video: false })
    s.getUserMedia.mockResolvedValueOnce(microphone())
    const next = when === 'submitted' ? await s.submit() : await s.session.listen()
    if (when === 'discarded') s.session.discard()
    s.socket.receive({ event: 'frame', id: 'one', seq: 0, pts_ms: 0, jpeg: 'AQ==' })
    expect(decode).not.toHaveBeenCalled()
    expect(s.controls()).toHaveLength(1)
    expect(s.packets()).toHaveLength(1)
    s.socket.receive({ event: 'end', id: 'one', frames: 1 })
    if (when === 'discarded') {
      expect(s.controls()).toHaveLength(1)
      expect(s.state()?.phase).toBe('Ready')
    } else {
      expect(s.controls().slice(1)).toEqual([{ op: 'next' }])
      expect(s.packets()).toHaveLength(1)
      s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
      if (when === 'submitted') {
        expect(s.packets()[1]).toBe(next)
        expect(s.state()?.phase).toBe('Thinking')
      } else {
        expect(s.packets()).toHaveLength(1)
        expect(s.state()?.phase).toBe('Listening')
      }
    }
    expect(s.starts).toHaveLength(1)
    s.session.close()
  },
)

test('a missing stream end still expires when the next microphone is discarded', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  await vi.advanceTimersByTimeAsync(MAX_WAIT + 245)
  s.getUserMedia.mockResolvedValueOnce(microphone())
  await s.session.listen()
  s.session.discard()
  expect(s.state()?.phase).toBe('Ready')
  vi.advanceTimersByTime(30000)
  expect(s.state()?.phase).toBe('Offline')
  expect(s.packets()).toHaveLength(1)
})

test('finishing a late video while the audio worklet flushes preserves the send deadline', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  await vi.advanceTimersByTimeAsync(MAX_WAIT + 245)
  s.getUserMedia.mockResolvedValueOnce(microphone())
  await s.session.listen()
  s.session.sendMic()
  s.socket.receive({ event: 'end', id: 'one', frames: 0 })
  s.inputs.at(-1)!.port.onmessage({ data: new Int16Array(16000) })
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  vi.advanceTimersByTime(30000)
  expect(s.state()?.phase).toBe('Offline')
  expect(s.packets()).toHaveLength(1)
})

test.each([false, true])(
  'slow animation callbacks get a foreground-only paint check, hidden %s',
  async (hidden) => {
    const s = studio()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
    vi.stubGlobal('requestAnimationFrame', (tick: FrameRequestCallback) =>
      window.setTimeout(() => tick(performance.now()), 64),
    )
    const drawImage = vi.fn()
    Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
    let decoded = 0
    vi.stubGlobal('createImageBitmap', async () => ({
      seq: decoded++,
      width: 448,
      height: 448,
      close: vi.fn(),
    }))
    s.ready('both')
    await s.submit()
    s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(48000)) })
    s.socket.receive({ event: 'spoken' })
    for (let seq = 0; seq < 25; seq++)
      s.socket.receive({ event: 'frame', id: 'one', seq, pts_ms: 40 * seq, jpeg: 'AQ==' })
    s.socket.receive({ event: 'end', id: 'one', frames: 25 })
    await vi.advanceTimersByTimeAsync(60)
    expect(s.state()?.phase).toBe(hidden ? 'Thinking' : 'Speaking')
    await vi.advanceTimersByTimeAsync(1150)
    const draws = drawImage.mock.calls.map(([frame]) => frame.seq)
    if (hidden) expect(draws.length).toBeLessThan(25)
    else expect(draws).toEqual(Array.from({ length: 25 }, (_, n) => n))
    expect(s.starts).toEqual([0.045])
    expect(s.state()?.phase).toBe('Ready')
    s.session.close()
    expect(vi.getTimerCount()).toBe(0)
    vi.restoreAllMocks()
  },
)

test('interrupt cancels every source before the next question and uses the negotiated server acknowledgement', async () => {
  const s = studio()
  s.socket.receive({ event: 'intro', via: 'pool', canInterrupt: true })
  s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ ...phrase, seq: 1, offset: 2400 })
  vi.advanceTimersByTime(75)
  expect(s.state()?.phase).toBe('Speaking')
  s.session.interrupt()
  expect(s.stop).toHaveBeenCalledTimes(2)
  expect(s.state()).toMatchObject({ phase: 'Ready', video: false, caption: '' })
  expect(s.controls().at(-1)).toMatchObject({ op: 'interrupt', id: 'one', heardSamples: 1200 })
  expect(s.getUserMedia).toHaveBeenCalledTimes(1)
  const next = await s.submit()
  s.socket.receive({ event: 'spoken' })
  s.socket.receive({ event: 'interrupted', id: 'stale' })
  expect(s.packets()).toHaveLength(1)
  s.socket.receive({ event: 'interrupted', id: 'one' })
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
  expect(s.packets().at(-1)).toBe(next)
  s.socket.receive({ ...phrase, id: 'one' })
  expect(s.starts).toHaveLength(2)
  s.socket.receive({ ...phrase, id: 'two' })
  expect(s.starts).toHaveLength(3)
  s.session.close()
})
test('legacy renderer drains an interrupted reply while the next microphone is already open', async () => {
  const s = studio()
  s.ready('both')
  await s.submit()
  s.session.interrupt()
  await s.session.listen()
  expect(s.state()?.phase).toBe('Listening')
  s.socket.receive(phrase)
  s.socket.receive({ event: 'frame', id: 'one', seq: 0, pts_ms: 0 })
  s.socket.receive({ event: 'spoken' })
  expect(s.controls()).toHaveLength(1)
  s.socket.receive({ event: 'end', frames: 1, id: 'one' })
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  expect(s.starts).toHaveLength(0)
  s.session.close()
})
test('hands free is explicit, detects barge-in, and stops capturing on discard', async () => {
  const s = studio()
  s.ready()
  expect(s.getUserMedia).not.toHaveBeenCalled()
  await s.session.listen(true)
  const { port } = s.inputs[0]
  expect(s.state()).toMatchObject({ phase: 'Listening', handsFree: true })
  port.onmessage({ data: 'onset' })
  port.onmessage({ data: new Int16Array(16000) })
  expect(s.state()?.phase).toBe('Thinking')
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  vi.advanceTimersByTime(50)
  expect(s.state()?.phase).toBe('Speaking')
  expect(port.postMessage).toHaveBeenCalledWith('playing')
  port.onmessage({ data: 'onset' })
  expect(s.state()?.phase).toBe('Listening')
  expect(s.stop).toHaveBeenCalledOnce()
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.session.discard()
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  expect(s.state()).toMatchObject({ phase: 'Ready', handsFree: false })
  port.onmessage({ data: new Int16Array(16000) })
  expect(s.packets()).toHaveLength(1)
  s.session.close()
})
test('interrupting before the capture worklet flushes drops unsent audio', async () => {
  const s = studio()
  s.ready()
  await s.session.listen()
  s.session.sendMic()
  s.session.interrupt()
  s.inputs[0].port.onmessage({ data: new Int16Array(8000) })
  expect(s.packets()).toHaveLength(0)
  expect(s.state()?.phase).toBe('Ready')
  await s.submit()
  expect(s.controls()).toHaveLength(1)
  expect(s.packets()).toHaveLength(1)
  s.session.close()
})

test('a Hub request id on spoken completes the current renderer turn', async () => {
  const s = studio()
  s.ready()
  await s.submit()
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken', id: 'hub-request' })
  vi.advanceTimersByTime(170)
  expect(s.state()?.phase).toBe('Ready')
  s.session.close()
})
test('interrupted legacy audio drains through the Hub completion id', async () => {
  const s = studio()
  s.ready()
  await s.submit()
  s.session.interrupt()
  await s.session.listen()
  s.socket.receive({ event: 'spoken', id: 'hub-request' })
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.session.close()
})


test.each([false, true])('voice priority releases the first phrase before video and preserves interruption (hands free %s)', async (auto) => {
  const s = studio(true)
  s.ready('both')
  if (auto) {
    await s.session.listen(true)
    s.inputs[0].port.onmessage({ data: 'onset' })
    s.inputs[0].port.onmessage({ data: new Int16Array(16000) })
  } else await s.submit()
  vi.advanceTimersByTime(580)
  s.socket.receive(phrase)
  expect(s.starts).toEqual([0.605])
  await vi.advanceTimersByTimeAsync(60)
  expect(s.state()).toMatchObject({ phase: 'Speaking', video: false })
  s.session.interrupt()
  expect(s.stop).toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1200)
  expect(s.starts).toHaveLength(1)
  s.session.close()
})

function callHost() {
  vi.stubGlobal('location', new URL('https://private.example:15443/call?presenter=mara'))
  const marker = document.createElement('meta')
  marker.name = 'avatar-phone-call'
  marker.content = 'enabled'
  document.head.append(marker)
  return marker
}

function call(pauseRecognition = false, localDraft = false) {
  const marker = callHost()
  try {
    const s = studio(false, 'mara')
    s.socket.receive({ event: 'intro', via: 'dedicated', canInterrupt: true, pauseRecognition, localDraft })
    s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
    expect(s.state()?.phase).toBe('Ready')
    return s
  } finally {
    marker.remove()
  }
}

test('the phone stream requires the dedicated route, private marker and secure transport', () => {
  const marker = callHost()
  try {
    expect(isPhoneCall()).toBe(true)
    const s = studio()
    s.socket.receive({ event: 'intro', via: 'pool' })
    expect(s.state()?.phase).toBe('Offline')
    vi.stubGlobal('location', new URL('https://private.example/?presenter=mara&call=1'))
    expect(isPhoneCall()).toBe(false)
    vi.stubGlobal('location', new URL('http://private.example/call'))
    expect(isPhoneCall()).toBe(false)
  } finally {
    marker.remove()
  }
  vi.stubGlobal('location', new URL('https://private.example/call?presenter=mara'))
  expect(isPhoneCall()).toBe(false)
})

test('picker visits stay in memory only until the call is ended and cannot boot a stale socket', () => {
  const first = call()
  const visit = first.controls()[0].visit
  expect(visit).toMatch(/^[a-f\d-]{36}$/)
  Object.assign(first.socket, { readyState: 1 })
  first.session.park()
  first.socket.onopen()
  expect(first.controls().map((m) => m.op)).toEqual(['boot', 'park'])
  expect(first.socket.close).toHaveBeenCalledOnce()
  const second = call()
  expect(second.controls()[0].visit).toBe(visit)
  second.session.close()
  const next = call()
  expect(next.controls()[0].visit).not.toBe(visit)
  next.session.close()
})

test('phone text resumes audio without microphone access and queues behind a fresh reservation', async () => {
  const s = call()
  expect(s.controls()[0]).toMatchObject({ op: 'boot', name: 'mara' })
  s.session.ask('  ')
  s.session.ask('x'.repeat(501))
  expect(s.controls()).toHaveLength(1)
  s.session.ask(' Hello! ')
  s.session.ask('Repeated tap')
  expect(s.state()?.phase).toBe('Thinking')
  expect(s.contexts[0].resume).toHaveBeenCalledOnce()
  expect(s.getUserMedia).not.toHaveBeenCalled()
  expect(s.controls().slice(1)).toEqual([{ op: 'ask', text: 'Hello!' }])
  s.socket.receive(phrase)
  s.socket.receive({ event: 'spoken' })
  await vi.advanceTimersByTimeAsync(150)
  s.session.ask('How are you?')
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
  expect(s.controls().at(-1)).toEqual({ op: 'ask', text: 'How are you?' })
  s.session.interrupt()
  s.session.ask('New turn')
  expect(s.controls().at(-1)).toMatchObject({ op: 'interrupt', id: 'two' })
  s.socket.receive({ event: 'interrupted', id: 'two' })
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.socket.receive({ event: 'ready', id: 'three', renderer: 'gaussian' })
  expect(s.controls().at(-1)).toEqual({ op: 'ask', text: 'New turn' })
  s.session.close()
})

test('other presenter modes never send a text turn', () => {
  const s = studio()
  s.ready()
  s.session.ask('hello')
  expect(s.controls()).toHaveLength(1)
  expect(s.state()?.phase).toBe('Ready')
  s.session.close()
})

test('an empty recording releases the turn and hands free can listen again', async () => {
  const s = call()
  await s.session.listen(true)
  const port = s.inputs[0].port
  port.onmessage({ data: new Int16Array(16000) })
  s.socket.receive({ event: 'unheard', id: 'one' })
  expect(s.state()).toMatchObject({ phase: 'Listening', handsFree: true })
  expect(port.postMessage).toHaveBeenCalledWith('clear')
  expect(s.controls().at(-1)).toEqual({ op: 'next' })
  s.session.discard()
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
  await s.submit()
  s.socket.receive({ event: 'unheard', id: 'two' })
  expect(s.state()?.phase).toBe('Ready')
  expect(s.state()?.error).toMatch(/hear/)
  s.session.close()
})

test('the phone canvas decodes at most one portrait at a time and keeps only the newest pending frame', async () => {
  const s = call()
  const drawImage = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage }) })
  const decoded: number[] = []
  const close = vi.fn()
  let finish!: () => void
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    const width = blob.size
    decoded.push(width)
    await new Promise<void>((resolve) => (finish = resolve))
    return { width, height: width, close }
  })
  const packet = (length: number) => s.socket.receive({ event: 'portrait', jpeg: btoa('A'.repeat(length)) })
  packet(401)
  packet(402)
  packet(403)
  expect(decoded).toEqual([401])
  s.session.ask('hi')
  s.socket.receive(phrase)
  expect(s.starts).toHaveLength(1)
  finish()
  await vi.advanceTimersByTimeAsync(1)
  expect(decoded).toEqual([401, 403])
  finish()
  await vi.advanceTimersByTimeAsync(1)
  expect(s.canvas.width).toEqual(403)
  expect(s.state()?.idle).toBe(true)
  packet(404)
  packet(405)
  s.session.close()
  finish()
  await vi.advanceTimersByTimeAsync(1)
  expect(drawImage).toHaveBeenCalledTimes(2)
  expect(decoded).toEqual([401, 403, 404])
  expect(close).toHaveBeenCalledTimes(3)
})

test('host timeout ends an open microphone and shows a safe notice instead of server content', async () => {
  const s = call()
  await s.session.listen(true)
  s.socket.receive({ event: 'failure', code: 'idle', text: 'untrusted message' })
  expect(s.state()).toMatchObject({ phase: 'Offline', handsFree: false })
  expect(s.state()?.error).toMatch(/inactivity/)
  expect(s.state()?.error).not.toContain('untrusted')
  expect(s.stream.track.stop).toHaveBeenCalledOnce()
  expect(s.socket.close).toHaveBeenCalledOnce()
})

test('a hands-free phone call can pause between questions without a premature microphone timeout', async () => {
  const s = call()
  await s.session.listen(true)
  vi.advanceTimersByTime(21000)
  expect(s.state()).toMatchObject({ phase: 'Listening', handsFree: true })
  s.inputs[0].port.onmessage({ data: new Int16Array(16000) })
  expect(s.state()?.phase).toBe('Thinking')
  s.socket.receive({ event: 'failure', code: 'idle' })
  expect(s.state()).toMatchObject({ phase: 'Offline', handsFree: false })
  expect(s.stream.track.stop).toHaveBeenCalled()
})

function timedPhone() {
  const s = call()
  const draw = vi.fn()
  Object.defineProperty(s.canvas, 'getContext', { value: () => ({ drawImage: draw }) })
  const close = vi.fn()
  const decode = vi.fn(async (blob: Blob) => ({ width: blob.size, height: 384, close }))
  vi.stubGlobal('createImageBitmap', decode)
  const frame = (width: number, sample?: number, id = 'one') =>
    s.socket.receive({
      event: 'portrait',
      jpeg: btoa('a'.repeat(width)),
      ...(sample === undefined ? {} : { sample, id }),
    })
  const draws = () => draw.mock.calls.map(([image]) => image.width)
  return { ...s, frame, decode, draws, close }
}

test('phone pictures follow audible samples through an output delay and a late second phrase', async () => {
  const s = timedPhone()
  Object.assign(s.contexts[0], { baseLatency: 0.005, outputLatency: 0.04 })
  s.session.ask('Hello')
  s.frame(301, 0)
  s.frame(302, 1200)
  await vi.advanceTimersByTimeAsync(100)
  expect(s.draws()).toEqual([])
  s.socket.receive(phrase)
  expect(s.starts).toEqual([0.125])
  await vi.advanceTimersByTimeAsync(66)
  expect(s.draws()).toEqual([])
  await vi.advanceTimersByTimeAsync(12)
  expect(s.draws()).toEqual([301])
  await vi.advanceTimersByTimeAsync(60)
  expect(s.draws()).toEqual([301, 302])
  // The second phrase starts after a network gap. Its picture must not be
  // exposed in the gap, even though its sample index is already known.
  s.frame(303, 2400)
  await vi.advanceTimersByTimeAsync(230)
  expect(s.draws()).toEqual([301, 302])
  s.socket.receive({ ...phrase, offset: 2400, seq: 1 })
  s.socket.receive({ event: 'spoken' })
  s.frame(304)
  await vi.advanceTimersByTimeAsync(54)
  expect(s.draws()).toEqual([301, 302])
  await vi.advanceTimersByTimeAsync(90)
  expect(s.draws()).toEqual([301, 302, 303])
  expect(s.state()?.phase).toBe('Speaking')
  await vi.advanceTimersByTimeAsync(30)
  expect(s.draws()).toEqual([301, 302, 303, 304])
  expect(s.state()?.phase).toBe('Ready')
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(s.decode.mock.calls.length)
})

test('phone playout skips stale, invalid and reordered timestamps and seeks to the newest due image', async () => {
  const s = timedPhone()
  s.session.ask('Hello')
  s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(48000)) })
  s.frame(300, -1)
  s.frame(301, 0, 'other')
  s.frame(302, 1.2)
  s.frame(303, 60 * 24000)
  await vi.advanceTimersByTimeAsync(450)
  s.frame(304, 0)
  s.frame(305, 9100)
  s.frame(306, 9800)
  s.frame(307, 9700)
  s.frame(308, 9800)
  await vi.advanceTimersByTimeAsync(12)
  expect(s.draws()).toEqual([306])
  s.frame(309, 12000)
  await vi.advanceTimersByTimeAsync(70)
  expect(s.draws()).toEqual([306, 309])
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(s.decode.mock.calls.length)
})

test('phone barge-in cancels queued frames and rejects late decodes from the old turn', async () => {
  const s = timedPhone()
  await s.session.listen(true)
  const port = s.inputs[0].port
  port.onmessage({ data: new Int16Array(16000) })
  s.socket.receive(phrase)
  s.frame(331, 0)
  s.frame(332, 2000)
  await vi.advanceTimersByTimeAsync(40)
  expect(s.draws()).toEqual([331])
  let resolve!: () => void
  s.decode.mockImplementationOnce(async (blob) => {
    await new Promise<void>((done) => (resolve = done))
    return { width: blob.size, height: 384, close: s.close }
  })
  s.frame(333, 2200)
  port.onmessage({ data: 'onset' })
  expect(s.state()?.phase).toBe('Listening')
  s.socket.receive({ event: 'interrupted', id: 'one' })
  s.socket.receive({ event: 'ready', id: 'two', renderer: 'gaussian' })
  port.onmessage({ data: new Int16Array(16000) })
  s.socket.receive({ ...phrase, id: 'two' })
  s.frame(334, 0, 'one')
  s.frame(335, 0, 'two')
  resolve()
  await vi.advanceTimersByTimeAsync(60)
  expect(s.draws()).toEqual([331, 335])
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(s.decode.mock.calls.length)
})

test('phone output timestamps govern both the lips and how much of an interrupted answer was heard', async () => {
  const s = timedPhone()
  Object.assign(s.contexts[0], {
    outputLatency: 0.01,
    getOutputTimestamp: () => ({
      contextTime: Date.now() / 1000 - 0.12,
      performanceTime: performance.now() - 10,
    }),
  })
  await vi.advanceTimersByTimeAsync(600)
  s.session.ask('Hello')
  s.socket.receive(phrase)
  s.frame(310, 0)
  s.frame(311, 960)
  await vi.advanceTimersByTimeAsync(130)
  expect(s.draws()).toEqual([])
  await vi.advanceTimersByTimeAsync(20)
  expect(s.draws()).toEqual([310])
  s.session.interrupt()
  expect(s.controls().at(-1)).toEqual({ op: 'interrupt', id: 'one', heardSamples: 360 })
  s.session.close()
})

test('a damaged timed picture never blocks a later mouth pose or the voice', async () => {
  const s = timedPhone()
  s.session.ask('Hello')
  s.socket.receive(phrase)
  s.decode.mockRejectedValueOnce(new Error('broken'))
  s.frame(400, 0)
  s.frame(401, 600)
  await vi.advanceTimersByTimeAsync(65)
  expect(s.draws()).toEqual([401])
  expect(s.state()?.phase).toBe('Speaking')
  s.session.close()
})

test('the phone bounds pending images even when playback has not started', async () => {
  const s = timedPhone()
  s.session.ask('Hello')
  for (let i = 0; i < 32; i++) {
    s.frame(300 + i, i * 800)
    await vi.advanceTimersByTimeAsync(1)
  }
  expect(s.draws()).toEqual([])
  expect(s.decode).toHaveBeenCalledTimes(32)
  expect(s.close).toHaveBeenCalledTimes(20)
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(32)
})

test('only a negotiated phone call confirms an identical snapshot without uploading twice', async () => {
  const s = call(true)
  await s.session.listen(true)
  const port = s.inputs[0].port
  const preview = new Int16Array(16000).fill(123)
  port.onmessage({ data: { preview } })
  expect(s.state()?.phase).toBe('Listening')
  expect(s.controls().at(-1)).toEqual({ op: 'preview', id: 'one', seq: 1 })
  port.onmessage({ data: preview.slice() })
  expect(s.state()?.phase).toBe('Thinking')
  expect(s.controls().at(-1)).toEqual({ op: 'confirm', id: 'one', seq: 1 })
  expect(s.packets()).toHaveLength(1)
  s.session.close()
})

test('stop hands free forgets the preview and older hosts still get only the final clip', async () => {
  for (const canPreview of [false, true]) {
    const s = call(canPreview)
    await s.session.listen(true)
    const port = s.inputs[0].port
    port.onmessage({ data: { preview: new Int16Array(12000) } })
    expect(s.packets()).toHaveLength(canPreview ? 1 : 0)
    s.session.discard()
    expect(s.controls().at(-1)?.op).toEqual(canPreview ? 'forget' : 'boot')
    s.session.close()
  }
})

test('the phone retains the opening mouth pose on high latency output', async () => {
  const s = timedPhone()
  Object.assign(s.contexts[0], { outputLatency: 0.48 })
  s.session.ask('Hi')
  s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(48000)) })
  for (let i = 0; i < 16; i++) {
    s.frame(300 + i, i * 800)
    await vi.advanceTimersByTimeAsync(32)
  }
  expect(s.draws()).toEqual([300])
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(16)
})

test('a valid slightly future device timestamp can be interpolated back to what is playing', async () => {
  const s = timedPhone()
  Object.assign(s.contexts[0], {
    outputLatency: 0.01,
    getOutputTimestamp: () => ({
      contextTime: Date.now() / 1000 - 0.1,
      performanceTime: performance.now() + 20,
    }),
  })
  await vi.advanceTimersByTimeAsync(500)
  s.session.ask('Hi')
  s.socket.receive(phrase)
  s.frame(301, 0)
  await vi.advanceTimersByTimeAsync(140)
  expect(s.draws()).toEqual([])
  await vi.advanceTimersByTimeAsync(20)
  expect(s.draws()).toEqual([301])
  s.session.close()
})

test('negotiated local drafts are revoked immediately on resumed speech', async () => {
  const s = call(true, true)
  await s.session.listen(true)
  const port = s.inputs[0].port
  const preview = new Int16Array(16000).fill(15)
  expect(port.postMessage).toHaveBeenCalledWith('draft')
  port.onmessage({ data: { preview } })
  expect(s.controls().at(-1)).toEqual({ op: 'preview', id: 'one', seq: 1, draft: true })
  port.onmessage({ data: 'resume' })
  expect(s.controls().at(-1)).toEqual({ op: 'forget', id: 'one', seq: 1 })
  expect(s.state()?.phase).toBe('Listening')
  port.onmessage({ data: preview.slice() })
  expect(s.packets()).toHaveLength(2)
  s.session.close()
})

test('a binary portrait keeps its own playback position, skips corrupt and retired pictures', async () => {
  const s = timedPhone()
  expect(s.controls()[0]).toMatchObject({ binaryPortraits: true })
  const raw = (meta: string, width: number) => {
    const bytes = new Uint8Array(meta.length + width)
    bytes.set(new TextEncoder().encode(meta))
    s.socket.onmessage({ data: bytes.buffer })
  }
  raw('{}\n', 301)
  await vi.advanceTimersByTimeAsync(20)
  expect(s.draws()).toEqual([301])
  s.session.ask('Hello')
  raw('invalid\n', 302)
  raw('{"id":"old","sample":0}\n', 303)
  raw('{"id":"one","sample":720}\n', 304)
  s.socket.receive(phrase)
  await vi.advanceTimersByTimeAsync(52)
  expect(s.draws()).toEqual([301])
  await vi.advanceTimersByTimeAsync(22)
  expect(s.draws()).toEqual([301, 304])
  expect(s.decode).toHaveBeenCalledTimes(2)
  s.session.close()
})

test('a late closing pose can paint in a network gap without showing the next two prefetched poses', async () => {
  const s = timedPhone()
  Object.assign(s.contexts[0], { outputLatency: 0.04 })
  s.session.ask('Hi')
  s.socket.receive(phrase)
  s.frame(301, 0)
  await vi.advanceTimersByTimeAsync(130)
  expect(s.draws()).toEqual([301])
  let finish!: () => void
  s.decode.mockImplementationOnce(async (blob) => {
    await new Promise<void>((done) => (finish = done))
    return { width: blob.size, height: 384, close: s.close }
  })
  s.frame(302, 1920)
  s.frame(303, 2400)
  s.frame(304, 3360)
  await vi.advanceTimersByTimeAsync(60)
  // The last sample was heard at 165 ms. Decode finishes 25 ms later.
  finish()
  await vi.advanceTimersByTimeAsync(20)
  expect(s.draws()).toEqual([301, 302])
  await vi.advanceTimersByTimeAsync(200)
  s.socket.receive({ ...phrase, seq: 1, offset: 2400 })
  expect(s.starts[1]).toBeCloseTo(0.422)
  await vi.advanceTimersByTimeAsync(50)
  expect(s.draws()).toEqual([301, 302])
  await vi.advanceTimersByTimeAsync(10)
  expect(s.draws()).toEqual([301, 302, 303])
  await vi.advanceTimersByTimeAsync(40)
  expect(s.draws()).toEqual([301, 302, 303, 304])
  s.session.interrupt()
  expect(s.controls().at(-1)).toEqual({ op: 'interrupt', id: 'one', heardSamples: 3552 })
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(4)
})

test('an obsolete pose cannot reappear when speech resumes after a long gap', async () => {
  const s = timedPhone()
  s.session.ask('Hi')
  s.socket.receive(phrase)
  s.frame(301, 0)
  await vi.advanceTimersByTimeAsync(400)
  s.frame(302, 1920)
  await vi.advanceTimersByTimeAsync(40)
  s.socket.receive({ ...phrase, seq: 1, offset: 2400 })
  // Another old JPEG misses the last paint before the next phrase starts.
  await vi.advanceTimersByTimeAsync(11)
  s.frame(303, 2399)
  await vi.advanceTimersByTimeAsync(40)
  expect(s.draws()).toEqual([301])
  s.session.close()
  expect(s.close).toHaveBeenCalledTimes(3)
})

test('a device timestamp anchored at sample zero still governs playback and interruptions', async () => {
  const s = timedPhone()
  await vi.advanceTimersByTimeAsync(100)
  Object.assign(s.contexts[0], {
    outputLatency: 0.015,
    getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 100 }),
  })
  s.session.ask('Hi')
  s.socket.receive(phrase)
  s.frame(301, 0)
  await vi.advanceTimersByTimeAsync(100)
  expect(s.draws()).toEqual([])
  await vi.advanceTimersByTimeAsync(40)
  expect(s.draws()).toEqual([301])
  s.session.interrupt()
  expect(s.controls().at(-1)).toEqual({ op: 'interrupt', id: 'one', heardSamples: 360 })
  s.session.close()
})

test.each(['unavailable', 'all-zero'])('%s device timestamps fall back to output latency', async (mode) => {
  const s = timedPhone()
  Object.assign(s.contexts[0], {
    outputLatency: 0.05,
    getOutputTimestamp: () => {
      if (mode === 'unavailable') throw new DOMException('Output changed', 'InvalidStateError')
      return { contextTime: 0, performanceTime: 0 }
    },
  })
  s.session.ask('Hi')
  s.socket.receive(phrase)
  s.frame(301, 0)
  await vi.advanceTimersByTimeAsync(70)
  expect(s.draws()).toEqual([])
  await vi.advanceTimersByTimeAsync(10)
  expect(s.draws()).toEqual([301])
  expect(s.state()?.phase).toBe('Speaking')
  s.session.close()
})

test.each(['hangup', 'pagehide', 'unmount', 'failed startup'])(
  'a new visit after %s without a live socket',
  (action) => {
    const originalPath = location.pathname + location.search
    const originalTitle = document.title
    const marker = callHost()
    const s = studio()
    s.session.close()
    const boot = () => {
      const socket = s.latestSocket()
      socket.onopen()
      return JSON.parse(socket.send.mock.calls[0][0] as string).visit
    }
    let page = render(createElement(PhoneCall))
    const click = (name: string) => fireEvent.click(page.getByRole('button', { name }))
    try {
      const visit = boot()
      expect(visit).toBeTruthy()
      click('Jane')
      expect(boot()).toBe(visit)
      if (action === 'failed startup') {
        const audio = AudioContext
        vi.stubGlobal(
          'AudioContext',
          class {
            constructor() {
              throw Error('No audio')
            }
          },
        )
        try {
          click('John')
          act(() => vi.advanceTimersByTime(200))
        } finally {
          vi.stubGlobal('AudioContext', audio)
        }
      } else {
        click('John')
        if (action === 'hangup') click('End call')
        if (action === 'pagehide') fireEvent(window, new Event('pagehide'))
        if (action === 'unmount') {
          page.unmount()
          page = render(createElement(PhoneCall))
        }
      }
      if (action !== 'unmount') click('Reconnect')
      const next = boot()
      expect(next).toBeTruthy()
      expect(next).not.toBe(visit)
    } finally {
      page.unmount()
      marker.remove()
      history.replaceState(null, '', originalPath)
      document.title = originalTitle
    }
  },
)

test('forward a completion hint only while its exact local draft is active', async () => {
  const s = call(true, true)
  await s.session.listen(true)
  const port = s.inputs[0].port
  port.onmessage({ data: { preview: new Int16Array(16000) } })
  const hint = { event: 'endpoint', id: 'one', seq: 1 }
  s.socket.receive({ ...hint, seq: 2 })
  s.socket.receive({ ...hint, id: 'stale' })
  expect(port.postMessage).not.toHaveBeenCalledWith({ completed: 16000 })
  s.socket.receive(hint)
  expect(port.postMessage).toHaveBeenCalledWith({ completed: 16000 })
  s.socket.receive({ ...hint, question: true })
  expect(port.postMessage).toHaveBeenCalledWith({ completed: 16000, question: true })
  port.onmessage({ data: 'resume' })
  port.postMessage.mockClear()
  s.socket.receive(hint)
  expect(port.postMessage).not.toHaveBeenCalled()
  expect(s.state()?.phase).toBe('Listening')
})

test('phone Gaussian calls can use the short Web Audio queue while Pocket retains its capture lead', () => {
  const marker = callHost()
  try {
    for (const actor of ['john', 'mara'] as const) {
      const s = studio(false, actor)
      s.socket.receive({ event: 'intro', via: 'dedicated', pauseRecognition: true, localDraft: true })
      s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
      s.session.ask('Hello')
      s.socket.receive(phrase)
      expect(s.starts).toEqual([actor === 'john' ? 0.012 : 0.025])
      s.session.close()
    }
  } finally {
    marker.remove()
  }
})

test('optional phone reply timing includes the actual quiet interval and scheduled onset, without telemetry', async () => {
  const marker = callHost()
  try {
    vi.stubGlobal('location', new URL('https://private.example:15443/call?presenter=mara&timing=1'))
    const s = studio(false, 'mara')
    s.socket.receive({ event: 'intro', via: 'dedicated', pauseRecognition: true, localDraft: true })
    s.socket.receive({ event: 'ready', id: 'one', renderer: 'gaussian' })
    await s.session.listen(true)
    const port = s.inputs[0].port
    expect(port.postMessage).toHaveBeenCalledWith('measure')
    const recording = new Int16Array(20000)
    port.onmessage({ data: { preview: recording } })
    port.onmessage({ data: { recording, quiet: 5120 } })
    await vi.advanceTimersByTimeAsync(50)
    s.socket.receive({ ...phrase, pcm: btoa('\0'.repeat(480) + '\x01'.repeat(4320)) })
    expect(s.state()?.replyMs).toBe(405) // 320 quiet + 50 transit + 25 scheduled + 10 onset
    expect(s.controls().at(-1)).toEqual({ op: 'confirm', id: 'one', seq: 1 })
    s.session.close()
  } finally {
    marker.remove()
  }
})

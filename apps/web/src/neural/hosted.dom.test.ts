import { afterEach, expect, it, vi } from 'vitest'
import type { SpeechClip } from './pocket'
import { flashStart, openHosted } from './hosted'

const warm = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../ensemble/voices', () => ({ voice: async () => new ArrayBuffer(4), warmVoices: warm }))

class Socket extends EventTarget {
  static OPEN = 1
  static latest: Socket
  readyState = Socket.OPEN
  onmessage?: (e: { data: string | ArrayBuffer }) => void
  onclose?: () => void
  send = vi.fn<(data: string | Int16Array) => void>()
  constructor() {
    super()
    Socket.latest = this
  }
  close() {
    if (this.readyState !== Socket.OPEN) return
    this.readyState = 3
    this.onclose?.()
    this.dispatchEvent(new Event('close'))
  }
  async sendPicture(op: string, id?: string, index?: number, appendable?: boolean) {
    this.onmessage?.({ data: JSON.stringify({ op, id, index, appendable }) })
    this.onmessage?.({ data: new ArrayBuffer(4) })
    await Promise.resolve()
    await Promise.resolve()
  }
}

async function setup(following?: SpeechClip, appendable = true) {
  const drawImage = vi.fn()
  const frame = { close: vi.fn(), width: 512 }
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => frame)
  )
  vi.stubGlobal('WebSocket', Socket)
  const source = { start: vi.fn(), connect: vi.fn(), onended: () => {} }
  const samples = new Float32Array(96_000).fill(0.1)
  samples[38_400] = 0.25
  const buffer = { duration: 4, sampleRate: 24_000, length: samples.length, getChannelData: () => samples }
  const context = {
    resume: vi.fn(),
    decodeAudioData: async () => buffer,
    createBufferSource: () => source,
    currentTime: 0,
    close: vi.fn()
  }
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        return context
      }
    }
  )
  let paint = () => {}
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    paint = fn
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    paint = () => {}
  })
  const tick = (ms: number) => {
    context.currentTime = ms / 1000
    paint()
  }
  const element = document.createElement('div')
  const renderer = vi.fn()
  const animate = vi.fn()
  const face = await openHosted(
    element,
    {
      build: following ? 'flashhead-rocm-384' : 'flashhead-cuda-512',
      head: 'sasha',
      status: vi.fn(),
      animate,
      renderer
    },
    new AbortController().signal
  )
  expect(warm).toHaveBeenCalledWith({ people: [{ voice: 'Imogen' }] })
  const canvas = element.querySelector('canvas')!
  Object.defineProperty(canvas, 'getContext', { value: () => ({ drawImage }) })
  const socket = Socket.latest
  if (following) await socket.sendPicture('ready', undefined, undefined, appendable)
  const speak = face.speak('Where are the books?', undefined, following)
  await vi.waitFor(() => expect(source.start).toHaveBeenCalledTimes(1))
  return { face, canvas, socket, speak, source, context, frame, tick, drawImage, renderer, animate }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('starts speech before host readiness, joins in sync, recovers after a stall and stops without replay', async () => {
  const { face, canvas, socket, speak, source, context, frame, tick, drawImage, renderer, animate } = await setup()
  try {
    expect(renderer).toHaveBeenLastCalledWith('Gaussian · connecting')
    expect(animate).toHaveBeenCalledWith(expect.objectContaining({ lips: expect.any(Object) }))
    expect(socket.send).not.toHaveBeenCalled()
    expect(canvas.hidden).toBe(true)
    await socket.sendPicture('ready')
    expect(drawImage).not.toHaveBeenCalled()
    tick(400)
    const header = JSON.parse(socket.send.mock.calls[0][0] as string)
    expect(header).toMatchObject({ op: 'speech', samples: 57_600 })
    expect((socket.send.mock.calls[1][0] as Int16Array)[0]).toBe(8192)
    const picture = (index: number) => socket.sendPicture('frame', header.id, index)
    await picture(0)
    tick(1600)
    expect(canvas.hidden).toBe(true) // one stray frame
    await picture(1)
    await picture(2)
    tick(1615)
    expect(canvas.hidden).toBe(false)
    expect(renderer).toHaveBeenLastCalledWith('FlashHead')
    tick(1770)
    expect(canvas.hidden).toBe(true)
    expect(frame.close).toHaveBeenCalledTimes(3)
    for (let index = 10; index <= 30; index++) await picture(index)
    tick(1999)
    expect(canvas.hidden).toBe(true)
    tick(2002)
    expect(canvas.hidden).toBe(false)
    face.stop()
    expect(canvas.hidden).toBe(true)
    expect(animate).toHaveBeenLastCalledWith(null)
    expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({ op: 'stop', id: header.id }))
    await speak
    await picture(13)
    tick(2120)
    expect(canvas.hidden).toBe(true)
    expect(context.close).toHaveBeenCalledOnce()
    expect(source.start).toHaveBeenCalledOnce()
  } finally {
    face.destroy()
  }
})

it('stays Gaussian through partial blocks after a drop, then rejoins on the current picture', async () => {
  const { face, canvas, socket, speak, source, tick, renderer, drawImage } = await setup()
  try {
    await socket.sendPicture('ready')
    tick(0)
    const { id } = JSON.parse(socket.send.mock.calls[0][0] as string)
    const picture = (index: number) => socket.sendPicture('frame', id, index)
    for (const n of [0, 1, 2]) await picture(n)
    tick(1200)
    expect(canvas.hidden).toBe(false)
    tick(1366) // Last available picture at 1280 ms has expired.
    expect(canvas.hidden).toBe(true)
    for (let i = 5; i < 19; i++) await picture(i)
    tick(1400)
    expect(canvas.hidden).toBe(true) // 560 ms would switch back for barely half a block.
    for (let i = 20; i < 40; i++) await picture(i)
    tick(1480)
    expect(canvas.hidden).toBe(true) // Enough frames by count but frame 19 is missing.
    expect(drawImage).toHaveBeenCalledOnce()
    await picture(19)
    tick(1520)
    expect(canvas.hidden).toBe(false)
    expect(renderer.mock.calls.filter(([state]) => state === 'FlashHead')).toHaveLength(2)
    expect(source.start).toHaveBeenCalledOnce()
    face.stop()
    await speak
  } finally {
    face.destroy()
  }
})

it('carries recovery across a speech clip boundary and accepts a fully buffered short tail', async () => {
  const audio = new ArrayBuffer(8)
  const { face, canvas, socket, source, speak, tick } = await setup({ wav: Promise.resolve(audio) })
  try {
    await vi.waitFor(() => expect(socket.send).toHaveBeenCalledTimes(4))
    const { id } = JSON.parse(socket.send.mock.calls[0][0] as string)
    for (const n of [0, 1, 2, 70, 71, 72]) await socket.sendPicture('frame', id, n)
    tick(1200)
    expect(canvas.hidden).toBe(false)
    tick(3990)
    expect(canvas.hidden).toBe(true)
    source.onended()
    await speak
    const second = face.speak('On the shelf.', audio)
    await vi.waitFor(() => expect(source.start).toHaveBeenCalledTimes(2))
    expect(canvas.hidden).toBe(true)
    for (let i = 155; i < 170; i++) await socket.sendPicture('frame', id, i)
    tick(7390) // 600 ms left, all 15 remaining frames in hand.
    expect(canvas.hidden).toBe(false)
    source.onended()
    await second
    expect(canvas.hidden).toBe(true)
  } finally {
    face.destroy()
  }
})

it('continues the same audio when the host closes, even with fresh pictures queued', async () => {
  const { face, canvas, socket, speak, source, context, tick, renderer } = await setup()
  try {
    await socket.sendPicture('ready')
    tick(0)
    const { id } = JSON.parse(socket.send.mock.calls[0][0] as string)
    for (let index = 0; index < 7; index++) await socket.sendPicture('frame', id, index)
    tick(1205)
    expect(canvas.hidden).toBe(false)
    socket.close()
    tick(1245)
    expect(canvas.hidden).toBe(true)
    expect(renderer).toHaveBeenLastCalledWith('Gaussian · offline')
    expect(context.close).not.toHaveBeenCalled()
    source.onended()
    await speak
    expect(source.start).toHaveBeenCalledOnce()
    expect(context.close).toHaveBeenCalledOnce()
  } finally {
    face.destroy()
  }
})

it('does not flash back into video for the last syllable after a gap', async () => {
  const { face, canvas, socket, speak, tick } = await setup()
  try {
    await socket.sendPicture('ready')
    tick(0)
    const { id } = JSON.parse(socket.send.mock.calls[0][0] as string)
    for (const index of [0, 1, 2, 62, 63, 64]) await socket.sendPicture('frame', id, index)
    tick(1200)
    expect(canvas.hidden).toBe(false)
    tick(3300)
    expect(canvas.hidden).toBe(true)
    tick(3680)
    expect(canvas.hidden).toBe(true)
    face.stop()
    await speak
  } finally {
    face.destroy()
  }
})

it('keeps very short lines local and never exceeds the 30 second wire limit', () => {
  expect(flashStart(0, 24_000, 1200)).toBeUndefined()
  expect(flashStart(0, 24_000 * 34, 1200)).toBeUndefined()
  expect(flashStart(2800, 24_000 * 34, 1200)).toBe(100)
})

it('keeps one picture clock across clips and never waits for the second WAV', async () => {
  let resume!: (audio: ArrayBuffer) => void
  const wav = new Promise<ArrayBuffer>((resolve) => { resume = resolve })
  const { socket, source, face, speak, tick, canvas, drawImage } = await setup({ wav })
  try {
    expect(socket.send).toHaveBeenCalledTimes(2)
    const { id, more } = JSON.parse(socket.send.mock.calls[0][0] as string)
    expect(more).toBe(true)
    const audio = new ArrayBuffer(12)
    resume(audio)
    await vi.waitFor(() => expect(socket.send).toHaveBeenCalledTimes(4))
    expect(JSON.parse(socket.send.mock.calls[2][0] as string)).toEqual({ op: 'append', id, samples: 96000, more: false })
    // The first 1.2 seconds of the opening are local. Frame 70 must appear
    // exactly at the start of clip two on the original 25 Hz grid.
    for (const n of [0, 1, 2, 69, 70, 71, 72]) await socket.sendPicture('frame', id, n)
    tick(1200)
    tick(1212)
    expect(drawImage).toHaveBeenCalledOnce()
    tick(3960)
    source.onended()
    await speak
    expect(canvas.hidden).toBe(false)
    const second = face.speak('On the shelf.', audio)
    await vi.waitFor(() => expect(source.start).toHaveBeenCalledTimes(2))
    expect(canvas.hidden).toBe(false)
    expect(socket.send).toHaveBeenCalledTimes(4)
    source.onended()
    await second
    expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({ op: 'stop', id }))
    expect(canvas.hidden).toBe(true)
  } finally {
    face.destroy()
  }
})

it('drops a pending continuation on interruption without sending its generated audio', async () => {
  let resume!: (audio: ArrayBuffer) => void
  const wav = new Promise<ArrayBuffer>((resolve) => { resume = resolve })
  const { socket, face, speak, canvas } = await setup({ wav })
  try {
    face.stop()
    resume(new ArrayBuffer(16))
    await speak
    expect(socket.send.mock.calls.filter(([data]) => typeof data !== 'string')).toHaveLength(1)
    expect(canvas.hidden).toBe(true)
  } finally {
    face.destroy()
  }
})

it('keeps the next WAV playable after loss of a prefetched video stream', async () => {
  const audio = new ArrayBuffer(8)
  const { socket, source, face, speak, canvas } = await setup({ wav: Promise.resolve(audio) })
  try {
    await vi.waitFor(() => expect(socket.send).toHaveBeenCalledTimes(4))
    socket.close()
    source.onended()
    await speak
    const second = face.speak('Try the second floor.', audio)
    await vi.waitFor(() => expect(source.start).toHaveBeenCalledTimes(2))
    expect(canvas.hidden).toBe(true)
    expect(socket.send).toHaveBeenCalledTimes(4)
    source.onended()
    await second
  } finally {
    face.destroy()
  }
})

it('never appends to a legacy host or keeps its final picture past the line', async () => {
  const audio = new ArrayBuffer(8)
  const { socket, source, face, speak, canvas } = await setup({ wav: Promise.resolve(audio) }, false)
  try {
    expect(socket.send).toHaveBeenCalledTimes(2)
    expect(JSON.parse(socket.send.mock.calls[0][0] as string)).toMatchObject({ op: 'speech', more: false })
    source.onended()
    await speak
    expect(canvas.hidden).toBe(true)
    expect(socket.send).toHaveBeenCalledTimes(3)
    expect(JSON.parse(socket.send.mock.calls[2][0] as string)).toMatchObject({ op: 'stop' })
  } finally {
    face.destroy()
  }
})

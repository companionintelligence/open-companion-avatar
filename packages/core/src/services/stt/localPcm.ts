export const RATE = 16000
const loaded = new WeakMap<AudioContext, Promise<void>>()

export function loadMicrophone(context: AudioContext) {
  let ready = loaded.get(context)
  if (!ready) {
    ready = context.audioWorklet.addModule(new URL('./june-mic.worklet.js?no-inline', import.meta.url))
    loaded.set(context, ready)
    ready.catch(() => loaded.delete(context))
  }
  return ready
}

// Common capture rates can go straight to Whisper without creating and
// scheduling a second Web Audio graph on the critical path after release.
// 7 kHz Blackman-windowed sinc. Each phase is normalized for unity DC gain.
const filters = new Map<number, Float32Array[]>()
const radius = 48
function kernels(rate: number) {
  let bank = filters.get(rate)
  if (!bank) {
    // 44,100 / 16,000 = 441 / 160. At 48 kHz every sample is on phase zero.
    const phases = rate === 44100 ? 160 : 1
    bank = Array.from({ length: phases }, (_, phase) => {
      const taps = new Float32Array(2 * radius + 1)
      let sum = 0
      for (let i = 0; i < taps.length; i++) {
        const x = i - radius - phase / phases
        const t = Math.PI * x / radius
        const window = Math.abs(x) > radius ? 0 : .42 + .5 * Math.cos(t) + .08 * Math.cos(2 * t)
        const angle = 2 * Math.PI * 7000 * x / rate
        sum += taps[i] = window * (angle === 0 ? 1 : Math.sin(angle) / angle)
      }
      for (let i = 0; i < taps.length; i++) taps[i] /= sum
      return taps
    })
    filters.set(rate, bank)
  }
  return bank
}

function downsample(frames: Float32Array[], count: number, rate: number) {
  const bank = kernels(rate)
  const source = new Float32Array(count + 2 * radius)
  let index = radius
  for (const frame of frames) {
    source.set(frame, index)
    index += frame.length
  }
  const step = rate === 44100 ? 441 : 3
  const out = new Float32Array(Math.round(count * RATE / rate))
  for (let i = 0; i < out.length; i++) {
    const pos = i * step
    const offset = Math.floor(pos / bank.length)
    const taps = bank[pos % bank.length]
    let sum = 0
    for (let j = 0; j < taps.length; j++) sum += source[offset + j] * taps[j]
    out[i] = sum
  }
  return out.buffer
}

export async function voicePCM(frames: Float32Array[], rate: number): Promise<ArrayBuffer> {
  const count = frames.reduce((n, frame) => n + frame.length, 0)
  if (count < rate / 8) throw new Error('Please speak a little longer')
  // Some mobile capture paths already provide the exact rate Whisper accepts.
  // Preserve channel samples in a new buffer without a second audio graph.
  if (rate === RATE) {
    const pcm = new Float32Array(count)
    let pos = 0
    for (const frame of frames) {
      pcm.set(frame, pos)
      pos += frame.length
    }
    return pcm.buffer
  }
  if (rate === 48000 || rate === 44100) return downsample(frames, count, rate)
  const converter = new OfflineAudioContext(1, Math.round((count * RATE) / rate), RATE)
  const source = converter.createBufferSource()
  source.buffer = converter.createBuffer(1, count, rate)
  const mono = source.buffer.getChannelData(0)
  let offset = 0
  for (const frame of frames) {
    mono.set(frame, offset)
    offset += frame.length
  }
  source.connect(converter.destination)
  source.start()
  const result = await converter.startRendering()
  return result.getChannelData(0).slice().buffer
}

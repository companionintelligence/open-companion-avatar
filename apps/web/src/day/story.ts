import type { Phoneme } from '../live/stage.mjs'

export const recordings = [
  {
    question: 'How do you find your way around my room?',
    reply:
      'In your own room your device tells me where the floor and the furniture are, and where you and your hands are.',
    answerAudio: 'voices/june/d3b40f14.mp3'
  },
  { question: 'Walk around the table with me.', reply: 'I’m right with you.', answerAudio: 'voices/june/a8ae6c8a.mp3' },
  {
    question: 'What’s on the wall behind you?',
    reply: 'Those reels hold magnetic tape.',
    answerAudio: 'environments/bay07/june-00.mp3'
  },
  {
    question: 'What changes when a drive is working?',
    reply: 'Listen for the higher whir when a tape drive starts to spin.',
    answerAudio: 'environments/bay07/june-05.mp3'
  }
]

export type Turn = (typeof recordings)[number] & { questionAudio?: string; gapMs?: number }
const media = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,90}\.(wav|mp3)$/
const line = (x: unknown) => typeof x === 'string' && x.trim().length > 0 && x.length < 1200
export function parseTurns(data: unknown): Turn[] {
  if (!Array.isArray(data) || data.length !== 4) throw Error('Four turns required')
  return data.map(({ question, reply, questionAudio, answerAudio, gapMs }) => {
    if (
      !line(question) ||
      !line(reply) ||
      typeof questionAudio !== 'string' ||
      !media.test(questionAudio) ||
      typeof answerAudio !== 'string' ||
      !media.test(answerAudio) ||
      !Number.isFinite(gapMs) ||
      gapMs < 0 ||
      gapMs > 60000
    )
      throw Error('Invalid replay turn')
    return { question, reply, questionAudio, answerAudio, gapMs }
  })
}

// No phoneme alignment is available for external takes. A gated articulation
// envelope follows the actual speaker's onsets and silences, in audio time.
export function articulation(samples: Float32Array, rate: number, text: string) {
  const ipa: Phoneme[] = []
  const vowels = text.toLowerCase().match(/[aeiou]/g) ?? ['ə']
  const hop = Math.round(rate * 0.055)
  for (let i = 0; i < samples.length; i += hop) {
    let sum = 0
    for (let j = i; j < Math.min(i + hop, samples.length); j++) sum += samples[j] ** 2
    const rms = Math.sqrt(sum / hop)
    if (rms < 0.011) continue
    const vowel = vowels[Math.floor((i / samples.length) * vowels.length)]
    ipa.push([i / rate, rms > 0.083 ? vowel : rms > 0.038 ? 'ə' : 'h', hop / rate])
  }
  return ipa
}

export const inventory = [
  { name: 'Sofa', x: 0, z: -1.77, w: 2.62, d: 0.86 },
  { name: 'Table', x: 0, z: 0, w: 1.15, d: 0.64 },
  { name: 'Lamp', x: 1.83, z: -1.8, w: 0.46, d: 0.46 },
  { name: 'Chair', x: 2, z: -0.35, w: 0.84, d: 0.82 }
]
export const route = [
  [-1.18, -0.38],
  [-1.13, 0.48],
  [-0.83, 0.86],
  [-0.48, 0.93],
  [0.7, 0.93],
  [1.04, 0.84],
  [1.24, 0.66]
]
export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const lengths = route.slice(1).map(([x, z], i) => Math.hypot(x - route[i][0], z - route[i][1]))
export const total = lengths.reduce((a, b) => a + b, 0)

export function position(distance: number) {
  let s = Math.max(0, distance)
  for (const [i, l] of lengths.entries()) {
    if (s <= l) {
      const [x, z] = route[i]
      return [x + ((route[i + 1][0] - x) * s) / l, z + ((route[i + 1][1] - z) * s) / l]
    }
    s -= l
  }
  return route[route.length - 1].slice()
}

export function caption(line: string, t: number, seconds: number) {
  const chunks = line.match(/.{1,68}(?:\s+|$)|\S+\s*/g) ?? [line]
  let n = 0
  const offset = clamp(t / seconds) * line.length
  return (chunks.find((text) => (n += text.length) > offset) ?? chunks[chunks.length - 1]).trim()
}

export const bookmark = 'companion.day.v1'
export function recall(storage: Pick<Storage, 'getItem'>) {
  const saved = storage.getItem(bookmark)
  return saved && /^[0-3]$/.test(saved) ? Number(saved) : null
}

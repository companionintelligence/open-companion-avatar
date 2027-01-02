import type { AudioLipSyncState } from '@ci-avatar/core'
import type { LineTimings } from '@ci-avatar/core/components/duet'
import { lipsyncPreProcessText, lipsyncWordsToVisemes } from '@ci-avatar/core/components/neural'
import { VISEME_TO_ARKIT } from '@ci-avatar/engine'

type Clip = Pick<AudioBuffer, 'getChannelData' | 'duration' | 'sampleRate'>
const quiet = { energy: 0, lowBand: 0, midBand: 0, highBand: 0, isSpeaking: false }
const stepMs = 10
const peakEnergy = 0.45

// Analyse once on the rendering host. The 500 Hz and 2.5 kHz splits follow
// AudioLipSync. Running filters cross window boundaries so each paint can
// jump straight to the correct sound even after a dropped frame.
function envelope(buffer: Clip) {
  const data = buffer.getChannelData(0)
  const width = Math.max(1, Math.round((buffer.sampleRate * stepMs) / 1000))
  const pole = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / buffer.sampleRate)
  const a = pole(500),
    b = pole(2500)
  const frames: AudioLipSyncState[] = []
  let low = 0,
    voiced = 0,
    peak = 0
  for (let start = 0; start < data.length; start += width) {
    const end = Math.min(start + width, data.length)
    let power = 0,
      bass = 0,
      middle = 0,
      hiss = 0
    for (let i = start; i < end; i++) {
      const x = data[i]
      low += a * (x - low)
      voiced += b * (x - voiced)
      power += x * x
      bass += low ** 2
      middle += (voiced - low) ** 2
      hiss += (x - voiced) ** 2
    }
    const rms = Math.sqrt(power / (end - start))
    peak = Math.max(peak, rms)
    const sum = bass + middle + hiss || 1
    frames.push({
      energy: rms,
      lowBand: bass / sum,
      midBand: middle / sum,
      highBand: hiss / sum,
      isSpeaking: false,
    })
  }
  for (const frame of frames) {
    frame.isSpeaking = frame.energy > Math.max(0.0005, peak * 0.025)
    // The Gaussian rig scales energy up by 2.2 before applying jaw gain.
    frame.energy = frame.isSpeaking ? peakEnergy * Math.sqrt(frame.energy / peak) : 0
  }
  // A 10 ms bin can contain less than one pitch cycle on a low voice.
  // Centre a short triangular filter on the existing sample clock so the
  // jaw follows syllables instead of waveform phase. Don't fill a stop.
  let previous = 0
  for (let i = 0; i < frames.length; i++) {
    const current = frames[i].energy
    const next = frames[i + 1]?.energy
    if (previous && current && next) frames[i].energy = (previous + 2 * current + next) / 4
    previous = current
  }
  return frames
}

// Phonon does not expose phoneme timestamps. Fit the English pronunciation to
// the waveform with a monotone path. Each 10 ms step stays on its current
// sound or advances one. A duration prior discourages drifting onto the wrong
// syllable. Closures favor energy minima, sibilants favor high-band noise.
function align(text: string, frames: AudioLipSyncState[]) {
  const phones = lipsyncWordsToVisemes(lipsyncPreProcessText(text))
  if (!phones || phones.visemes.length > frames.length)
    return frames.map((f) => (f.highBand > 0.45 ? 'SS' : 'aa'))
  const { visemes, durations } = phones
  const scale = frames.length / durations.reduce((a, b) => a + b, 0)
  const previous = new Float64Array(frames.length).fill(Infinity)
  const path: Uint8Array[] = []
  let center = 0
  for (let j = 0; j < visemes.length; j++) {
    const v = visemes[j]
    const vowel = ['aa', 'E', 'I', 'O', 'U'].includes(v)
    const fricative = ['SS', 'CH', 'FF'].includes(v)
    const width = durations[j] * scale
    center += width / 2
    const change = new Uint8Array(frames.length)
    const cost = new Float64Array(frames.length).fill(Infinity)
    for (let i = j; i <= frames.length - visemes.length + j; i++) {
      const { energy, highBand } = frames[i]
      const level = energy / peakEnergy
      const mismatch = v === 'PP' ? level : fricative ? 1 - highBand : vowel ? 1 - level + highBand : 0.35
      const stay = i ? cost[i - 1] : 0
      const advance = i ? previous[i - 1] : Infinity
      change[i] = Number(advance < stay)
      cost[i] = Math.min(advance, stay) + mismatch + 0.2 * ((i + 0.5 - center) / width) ** 2
    }
    path.push(change)
    previous.set(cost)
    center += width / 2
  }
  const result: string[] = []
  for (let i = frames.length - 1, j = visemes.length - 1; i >= 0; i--) {
    result[i] = visemes[j]
    j -= path[j][i]
  }
  return result
}

function estimate(text: string, frames: AudioLipSyncState[], duration: number): Required<LineTimings> {
  // Remove long rests before alignment, leaving short stops in the signal.
  const rest = new Uint8Array(frames.length)
  for (let i = 0; i < frames.length; ) {
    if (frames[i].isSpeaking) {
      i++
      continue
    }
    const from = i
    while (i < frames.length && !frames[i].isSpeaking) i++
    if (!from || i === frames.length || i - from >= 8) rest.fill(1, from, i)
  }
  const shapes = align(
    text,
    frames.filter((_, i) => !rest[i])
  )
  const visemes: string[] = [],
    vtimes: number[] = []
  for (let i = 0, next = 0; i < frames.length; i++) {
    const shape = rest[i] ? 'sil' : shapes[next++]
    if (visemes.at(-1) === shape) continue
    visemes.push(shape)
    vtimes.push(i * stepMs)
  }
  const vdurations = vtimes.map((t, i) => (vtimes[i + 1] ?? duration) - t)
  return { words: [], wtimes: [], wdurations: [], visemes, vtimes, vdurations }
}

function valid(t: LineTimings | undefined, duration: number): t is Required<LineTimings> {
  const { visemes, vtimes, vdurations } = t ?? {}
  return (
    !!visemes?.length &&
    visemes.length === vtimes?.length &&
    visemes.length === vdurations?.length &&
    visemes.every(
      (v, i) =>
        Object.hasOwn(VISEME_TO_ARKIT, v) &&
        vtimes[i] >= 0 &&
        (!i || vtimes[i] >= vtimes[i - 1]) &&
        vdurations[i] > 0 &&
        vtimes[i] + vdurations[i] <= duration + 1
    )
  )
}

export function measureLips(text: string, buffer: Clip, supplied?: LineTimings) {
  const frames = envelope(buffer)
  const duration = buffer.duration * 1000
  const cues =
    valid(supplied, duration) && frames.some((f) => f.isSpeaking)
      ? supplied
      : estimate(text, frames, duration)
  return {
    // A fresh speech start resets the rig's per-utterance revision counter.
    timings: { ...cues, revision: 1 },
    sample: (seconds: number) =>
      seconds >= 0 && seconds < buffer.duration
        ? (frames[Math.floor((seconds * 1000) / stepMs)] ?? quiet)
        : quiet,
  }
}

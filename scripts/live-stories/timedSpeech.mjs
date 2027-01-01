import { soundOf } from '../voices/audio.mjs'
import { timingsOf } from '../voices/visemes.mjs'

/**
 * Translate the local speech.py worker's trimmed Kokoro utterance to the
 * same timed PCM consumed by the web app. Retain the signed offset of the
 * first phoneme. Trimming can put it before the first retained sample.
 */
export function timedSpeech({ pcm, ipa, rate, openingSample }) {
  if (
    rate !== 24000 ||
    typeof pcm !== 'string' ||
    pcm.length > 7680000 ||
    !Array.isArray(ipa) ||
    !ipa.length ||
    ipa.length > 4096
  )
    throw Error('Invalid local speech')
  const bytes = Buffer.from(pcm, 'base64')
  if (!bytes.length || bytes.length % 2) throw Error('Incomplete speech frame')
  const frames = bytes.length / 2
  const samples = new Float32Array(frames)
  for (let i = 0; i < frames; i++) samples[i] = bytes.readInt16LE(i * 2) / 32768
  const { end, pauses } = soundOf(samples)
  if (!Number.isFinite(end)) throw Error('Silent speech')
  const length = Math.floor((frames * 1000) / rate)
  let cursor
  const phonemes = []
  for (const [time, phone, duration] of ipa) {
    if (
      !Number.isFinite(time) ||
      typeof phone !== 'string' ||
      phone.length !== 1 ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 120 ||
      (cursor !== undefined && Math.abs(time - cursor) > 0.00021)
    )
      throw Error('Misaligned phoneme clock')
    // ONNX emits fractional frames. Its starts and durations are rounded
    // independently to 0.1 ms. Anchor each boundary to avoid cumulative drift.
    if (cursor !== undefined) {
      const previous = phonemes.at(-1)
      previous[1] += (time - cursor) * 40
      if (previous[1] <= 0) throw Error('Reversed phoneme clock')
    }
    cursor = time + duration
    phonemes.push([phone, duration * 40])
  }
  // The worker reports a continuous phoneme stream. Leave the word track
  // empty instead of pretending normalized speech maps to the input tokens.
  const timings = timingsOf(
    { lead: ipa[0][0] * 40, words: [['', phonemes]] },
    { end: Math.min(length, end), length, pauses }
  )
  if (!timings.visemes.some((shape) => shape !== 'sil')) throw Error('Missing mouth shapes')
  // Some call voices begin the first fricative well before the predicted
  // lip cue. Extend only the opening pose back to sustained speech, never
  // slide the later phonemes or carry a pose across a long silent gap.
  const { visemes, vtimes, vdurations } = timings
  if (
    visemes[0] === 'sil' &&
    Number.isSafeInteger(openingSample) &&
    openingSample >= 0 &&
    openingSample < Math.min(frames, 2880)
  ) {
    const at = Math.round(openingSample / 24)
    const lag = vtimes[1] - at
    if (lag >= 15 && lag <= 100) {
      vtimes[1] = at
      vdurations[1] += lag
      vdurations[0] = at
      if (!at) {
        visemes.shift()
        vtimes.shift()
        vdurations.shift()
      }
    }
  }
  const header = Buffer.from(JSON.stringify({ rate, frames, timings }) + '\n')
  if (header.length > 65536) throw Error('Oversize speech header')
  return { header, bytes, timings }
}

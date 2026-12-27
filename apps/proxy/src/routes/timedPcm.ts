import { decodeTimedWave } from '../upstreams/timedWave.js'
import { startMotion } from './faceMotion.js'
import type { TtsTimedAudio } from '../upstreams/headtts.js'

export const TIMED_PCM = 'audio/vnd.ci.timed-pcm'
const HEADER_BYTES = 44

// Binary is an explicit opt-in. Browser defaults (*/*) and legacy clients expect JSON.
function pcmPreference(accept: string) {
  let motion = false
  let pcm = 0
  let json = 0
  for (const item of accept.toLowerCase().split(',')) {
    const [type, ...params] = item.split(';').map(value => value.trim())
    const weight = params.find(p => p.startsWith('q='))
    const q = weight === undefined ? 1 : Number(weight.slice(2))
    if (!(q > 0 && q <= 1)) continue
    if (type === TIMED_PCM && q >= pcm) {
      motion = params.includes('face=arkit52-v1') || (q === pcm && motion)
      pcm = q
    }
    if (type === 'application/json') json = Math.max(json, q)
  }
  return { enabled: pcm > 0 && pcm >= json, motion }
}

// Only trim the overlap between a labelled pause and verified near-zero PCM.
// Keep 25 ms of lead-in for quiet initial consonants. Never touch the JSON path.
function speechLead(wav: Buffer, rate: number, track: TtsTimedAudio['timings']) {
  const { visemes, vtimes, vdurations, wtimes } = track
  const original = { skip: 0, timings: track }
  if (
    process.env.APP_TRIM_TIMED_SILENCE !== 'true' ||
    visemes?.[0] !== 'sil' || visemes.length < 2 || !vtimes || !vdurations || !wtimes ||
    vtimes[0] !== 0 || vdurations[0] < 50 ||
    vtimes.some((at, i) => i > 0 && at < vdurations[0]) ||
    wtimes.some(at => at < vdurations[0])
  ) return original

  const limit = Math.floor(rate * Math.min(300, vdurations[0]) / 1000)
  if (HEADER_BYTES + limit * 2 >= wav.length) return original
  let quiet = 0
  while (quiet < limit && Math.abs(wav.readInt16LE(HEADER_BYTES + quiet * 2)) <= 4) quiet++
  const keep = Math.ceil(rate * 0.025)
  const skip = quiet - keep
  if (skip < keep) return original
  const elapsed = skip * 1000 / rate
  return {
    skip,
    timings: {
      ...track,
      wtimes: wtimes.map(at => at - elapsed),
      vtimes: vtimes.map((at, i) => i === 0 ? 0 : at - elapsed),
      vdurations: [vdurations[0] - elapsed, ...vdurations.slice(1)]
    }
  }
}

/**
 * The sidecar returns a complete utterance. Send its timings as one UTF-8 line
 * and expose the original sample bytes directly, without another base64 hop.
 * Unknown WAV layouts stay on the browser's existing decodeAudioData path.
 */
export function timedPcmStream(result: TtsTimedAudio, accept = ''): ReadableStream<Uint8Array> | null {
  const preference = pcmPreference(accept)
  if (!preference.enabled || result.contentType !== 'audio/wav') return null
  const decoded = decodeTimedWave(result)
  if (!decoded) return null
  const { wav, rate, frames } = decoded
  const { skip, timings } = speechLead(wav, rate, result.timings)
  const pcm = wav.subarray(HEADER_BYTES + skip * 2)
  // Never pass through capabilities supplied by an upstream voice model.
  const meta = { rate, frames: frames - skip, timings: { ...timings, faceId: undefined as string | undefined } }
  let header = Buffer.from(JSON.stringify(meta) + '\n')
  if (header.length + 48 <= 64 * 1024 && preference.motion) {
    try {
      meta.timings.faceId = startMotion(pcm, rate)
      if (meta.timings.faceId) header = Buffer.from(JSON.stringify(meta) + '\n')
    } catch {
      // Local worker configuration must not prevent the response from being spoken.
    }
  }
  if (header.length > 64 * 1024) return null
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(header)
      controller.enqueue(pcm)
      controller.close()
    }
  })
}

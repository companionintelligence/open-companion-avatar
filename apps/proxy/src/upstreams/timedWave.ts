import type { TtsTimedAudio } from './headtts.js'

const HEADER_BYTES = 44
const MAX_SECONDS = 120
const MAX_RATE = 48000
const MAX_BASE64 = 4 * Math.ceil((HEADER_BYTES + MAX_SECONDS * MAX_RATE * 2) / 3)

// The web player requires complete cues. If an older sidecar omits one
// timing column, preserve its audio via the existing JSON playback path.
function completeTrack(items?: string[], starts?: number[], lengths?: number[]): boolean {
  if (!items) return starts === undefined && lengths === undefined
  return [starts, lengths].every(
    (values) =>
      values?.length === items.length && values.every((value) => Number.isFinite(value) && value >= 0)
  )
}

export function decodeTimedWave(result: TtsTimedAudio) {
  const { words, wtimes, wdurations, visemes, vtimes, vdurations } = result.timings
  if (!completeTrack(words, wtimes, wdurations) || !completeTrack(visemes, vtimes, vdurations)) return null
  const encoded = result.audioBase64
  if (encoded.length > MAX_BASE64 || encoded.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(encoded)) return null
  const wav = Buffer.from(encoded, 'base64')
  if (wav.length <= HEADER_BYTES || wav.length !== Buffer.byteLength(encoded, 'base64')) return null
  const rate = wav.readUInt32LE(24)
  const dataBytes = wav.length - HEADER_BYTES
  const frames = dataBytes / 2
  if (
    wav.toString('latin1', 0, 4) !== 'RIFF' ||
    wav.readUInt32LE(4) !== wav.length - 8 ||
    wav.toString('latin1', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    rate < 8000 ||
    rate > MAX_RATE ||
    wav.readUInt32LE(28) !== rate * 2 ||
    wav.readUInt16LE(32) !== 2 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('latin1', 36, 40) !== 'data' ||
    wav.readUInt32LE(40) !== dataBytes ||
    !Number.isInteger(frames) ||
    frames > rate * MAX_SECONDS
  )
    return null

  return { wav, frames, rate, samples: wav.subarray(HEADER_BYTES) }
}

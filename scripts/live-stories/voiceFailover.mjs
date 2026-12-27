import { audiblePcm, completeTranscript, firstVoice } from '../../apps/proxy/src/upstreams/voiceRace.ts'

/** Submit only finalized, explicitly sent audio to the local decoders. */
export function recognize(primary, backup, signal) {
  return firstVoice(signal, primary, backup, completeTranscript)
}

function voiceReady(row) {
  if (row?.rate !== 24000 || typeof row.pcm !== 'string' || row.pcm.length > 7680000) return false
  const samples = Buffer.from(row.pcm, 'base64')
  return samples.toString('base64') === row.pcm && audiblePcm(samples)
}

/** Keep the winning clip, timings and any worker metadata together. */
export function synthesize(primary, backup, signal, hedgeMs = 75) {
  return firstVoice(signal, primary, backup, voiceReady, hedgeMs)
}

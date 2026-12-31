import { convertPocketAudio } from './pocketAudio'

// This worker receives the local synthesizer output only. It cannot open the mic.
self.onmessage = ({ data }: MessageEvent<{ id: number; encoded: string }>) => {
  let wave: ArrayBuffer | undefined
  try { wave = convertPocketAudio(data.encoded) } catch { /* Invalid PCM has no playable result. */ }
  self.postMessage({ id: data.id, wave }, { transfer: wave ? [wave] : [] })
}

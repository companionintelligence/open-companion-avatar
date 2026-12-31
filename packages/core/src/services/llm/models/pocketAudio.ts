import { atSpeed } from '../../tts/tempo'

/** The audio conversion is identical in a worker and in legacy / non-Android shells. */
export function convertPocketAudio(encoded: string) {
  if (!encoded || encoded.length > 2560000) return
  const raw = atob(encoded)
  if (!raw.length || raw.length % 2 || raw.length > 1920000) return
  // Trim only trailing silence, retaining 60 ms for unvoiced consonants.
  // Set the base tempo of the bundled voices before the user's speed control.
  const native = new Float32Array(raw.length / 2)
  let stop = native.length
  for (let i = 0; i < native.length; ++i) {
    const lo = raw.charCodeAt(i * 2)
    const hi = raw.charCodeAt(i * 2 + 1)
    native[i] = ((lo | (hi << 8)) << 16 >> 16) / 32768
  }
  while (stop && Math.abs(native[stop - 1]) < 0.002) --stop
  if (!stop) return
  const source = native.subarray(0, Math.min(native.length, stop + 960))
  const samples = source.length >= 8000 ? atSpeed(source, 16000, 1.2) : source
  const wave = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(wave)
  const bytes = new Uint8Array(wave)
  const put = (offset: number, label: string) => bytes.set(new TextEncoder().encode(label), offset)
  put(0, 'RIFF')
  view.setUint32(4, wave.byteLength - 8, true)
  put(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  put(36, 'data')
  view.setUint32(40, wave.byteLength - 44, true)
  for (let i = 0; i < samples.length; ++i) view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), true)
  return wave
}

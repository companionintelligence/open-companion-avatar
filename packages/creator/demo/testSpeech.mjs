import { Buffer } from 'node:buffer'

const sampleRate = 24000
const frames = sampleRate * 4
export const name = 'private-test-voice.wav'
export function speech() {
  const bytes = Buffer.alloc(44 + 2 * frames)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  for (const offset of [20, 22]) bytes.writeUInt16LE(1, offset)
  bytes.writeUInt32LE(sampleRate, 24)
  bytes.writeUInt32LE(2 * sampleRate, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(2 * frames, 40)
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate,
      phase = 2 * Math.PI * t
    if (t % 2 > 1) continue
    const [a, b] = t < 2 ? [800, 1320] : [340, 900]
    bytes.writeInt16LE(Math.round(8500 * (Math.sin(a * phase) + Math.sin(b * phase))), 44 + 2 * i)
  }
  return { name, mimeType: 'audio/wav', buffer: bytes }
}

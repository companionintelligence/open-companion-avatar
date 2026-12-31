import { type Object3D } from 'three'
import { analyzeVoice, bindVoiceClip } from '../src/humanVoice'

// Encode the decoded, downmixed PCM from scratch. The live file can play
// without the source codec, filename, cover art or other input metadata.
function wave(samples: Float32Array, rate: number) {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const data = new DataView(buffer)
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) data.setUint8(offset + i, text.charCodeAt(i))
  }
  tag(0, 'RIFF')
  data.setUint32(4, buffer.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, 1, true)
  data.setUint32(24, rate, true)
  data.setUint32(28, rate * 2, true)
  data.setUint16(32, 2, true)
  data.setUint16(34, 16, true)
  tag(36, 'data')
  data.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++)
    data.setInt16(44 + 2 * i, Math.round(32767 * Math.max(-1, Math.min(1, samples[i]))), true)
  return buffer
}

export async function decodeVoice(file: File) {
  if (!file.size || file.size > 24 * 1024 * 1024) throw Error('Choose an audio file up to 24 MB.')
  let audio: AudioBuffer
  try {
    const decoder = new OfflineAudioContext(1, 1, 24000)
    audio = await decoder.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw Error('Cannot decode this audio. Try a WAV file.')
  }
  if (!audio.length || audio.duration > 60) throw Error('Choose up to 60 seconds of speech.')
  const mono = new Float32Array(audio.length)
  for (let i = 0; i < audio.numberOfChannels; i++) {
    const channel = audio.getChannelData(i)
    for (let j = 0; j < mono.length; j++) mono[j] += channel[j] / audio.numberOfChannels
  }
  const timing = analyzeVoice(mono, audio.sampleRate)
  return { samples: mono, sampleRate: audio.sampleRate, timing, wav: wave(mono, audio.sampleRate) }
}

// Keep the audio and animation clocks identical without time-stretching
// speech. Pad the end with silence if a gesture continues after the line.
export function timedWave(voice: Awaited<ReturnType<typeof decodeVoice>>, duration: number) {
  if (duration <= voice.timing.duration) return voice.wav
  const samples = new Float32Array(Math.ceil(duration * voice.sampleRate))
  samples.set(voice.samples)
  return wave(samples, voice.sampleRate)
}

export async function fitVoice(model: Object3D, file: File) {
  const { timing, wav } = await decodeVoice(file)
  return { clip: bindVoiceClip(model, timing), wav }
}

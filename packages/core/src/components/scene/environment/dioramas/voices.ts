import { type Matrix4, Vector3 } from 'three'
import type { DioramaId } from '../environmentTypes'
import { voiceCue, type Part } from './director'
import type { StoryFrame } from './stories'

const banks = {
  'cinder-gate': '/assets/environments/islands/cinder-gate.mp3',
  tidewatch: '/assets/environments/islands/tidewatch.mp3',
  'aurora-post': '/assets/environments/islands/aurora-post.mp3',
  'storm-orchard': '/assets/environments/islands/storm-orchard.mp3',
  'star-ferry': '/assets/environments/islands/star-ferry.mp3'
}

// Read ahead over a small window to lead the vowel slightly with the jaw.
export function articulation(buffer: AudioBuffer, at: number) {
  const samples = buffer.getChannelData(0)
  const rate = buffer.sampleRate
  const start = Math.max(0, Math.floor((at - .019) * rate))
  const end = Math.min(samples.length, start + Math.floor(.069 * rate))
  // Short-term energy drives the jaw. A pair of low-pass filters separates
  // rounded, voiced sounds from brighter vowels and sibilant consonants.
  const low = 1 - Math.exp(-2 * Math.PI * 530 / rate)
  const mid = 1 - Math.exp(-2 * Math.PI * 2700 / rate)
  let power = 0, bass = 0, hiss = 0, a = 0, b = 0
  for (let i=start; i<end; i++) {
    const sample = samples[i]
    a += (sample-a)*low
    b += (sample-b)*mid
    power += sample*sample
    bass += a*a
    hiss += (sample-b)**2
  }
  const amplitude = Math.min(1, 8.1*Math.sqrt(power / Math.max(1,end-start)))
  const fricative = Math.min(1, 2.8*hiss/Math.max(power,1e-7))
  const round = Math.min(1, bass/Math.max(power,1e-7))
  return { amplitude, round, fricative }
}

export type Articulation = ReturnType<typeof articulation>

export function mouth(buffer: AudioBuffer, at: number) {
  return articulation(buffer,at).amplitude
}

export function castVoices(id: DioramaId, context: AudioContext) {
  const request = new AbortController()
  const loaded = new WeakMap<ArrayBuffer, AudioBuffer>()
  const pending = new WeakSet<ArrayBuffer>()
  const pan = context.createStereoPanner()
  const gain = context.createGain()
  const sourceAt = new Vector3()
  pan.connect(gain)
  gain.connect(context.destination)
  let bank: AudioBuffer | undefined
  let failed = false
  let source: AudioBufferSourceNode | undefined
  let key = ''
  let lastOffset = 0
  const stop = () => {
    source?.stop()
    source?.disconnect()
    source = undefined
  }
  const hide = () => { if (document.hidden) stop() }
  document.addEventListener('visibilitychange', hide)
  void fetch(banks[id], { signal: request.signal }).then(res => res.arrayBuffer())
    .then(data => context.decodeAudioData(data)).then(audio => { bank = audio })
    .catch(() => { failed = !request.signal.aborted })
  return {
    // Start both decoders before the visitor timer runs. Large frames during
    // decoding otherwise skip the first few words of each response.
    prepare(parts: Part[]) {
      if (failed) return true
      let ready = true
      for (const { wav } of parts) {
        if (!wav) {
          if (!bank) ready = false
          continue
        }
        if (loaded.has(wav)) continue
        ready = false
        if (pending.has(wav)) continue
        pending.add(wav)
        void context.decodeAudioData(wav.slice(0)).then(audio => loaded.set(wav, audio)).catch(() => { failed = true })
      }
      return ready
    },
    sync(frame: StoryFrame, paused: boolean, part?: Part, view?: Matrix4) {
      const { speaking, line } = frame
      const wav = part?.wav
      const clip = wav ? loaded.get(wav) : bank
      const [from, length] = wav ? [0, part.duration] : voiceCue(id, part?.cue ?? String(line.index))
      if (paused || !clip || context.state !== 'running' || speaking < 0 || speaking >= length) {
        stop()
        return !paused && clip ? { amplitude: 0, round: 0, fricative: 0 } : undefined
      }
      const identity = frame.exploring ? part?.cue ?? '' : line.turn === undefined ? 'script' + line.index : line.turn + '/' + line.reply
      if (!source || key !== identity || speaking < lastOffset - .02) {
        stop()
        key = identity
        source = context.createBufferSource()
        source.buffer = clip
        source.connect(pan)
        source.start(context.currentTime, from + speaking, length - speaking)
      }
      lastOffset = speaking
      const side = frame.speaker ? frame.b : frame.a
      // The voice follows the mouth in camera space, even after orbiting
      // behind the actors. Keep an intelligible floor for long shots.
      if (view) sourceAt.set(side.x,1.27,side.z).applyMatrix4(view)
      else sourceAt.set(side.x,0,-4)
      const distance = Math.max(1,sourceAt.length())
      pan.pan.setTargetAtTime(.78*sourceAt.x/distance,context.currentTime,.056)
      gain.gain.setTargetAtTime(Math.max(.32,Math.min(1.1,5.3/distance)),context.currentTime,.095)
      return articulation(clip, from + speaking)
    },
    get playing() { return !!source },
    get failed() { return failed },
    dispose() {
      request.abort()
      document.removeEventListener('visibilitychange', hide)
      stop()
      pan.disconnect()
      gain.disconnect()
    }
  }
}

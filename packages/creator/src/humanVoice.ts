import { AnimationClip, MathUtils, SkinnedMesh, type Object3D } from 'three'
import { humanFaceTracks, poseHumanFace, speakingFace } from './humanFaceMotion'

type Frame = Record<string, number>
const smooth = MathUtils.smoothstep

// Integrate fractional input samples over each output interval. Bound the
// analysis cost for high-rate PCM without changing the animation clock.
function downsample(input: Float32Array, step: number) {
  const output = new Float32Array(Math.ceil(input.length / step))
  for (let i = 0; i < output.length; i++) {
    const a = i * step,
      b = Math.min(input.length, (i + 1) * step)
    let sum = 0
    for (let j = Math.floor(a); j < b; j++) {
      if (!Number.isFinite(input[j])) throw Error('Invalid audio sample.')
      sum += MathUtils.clamp(input[j], -1, 1) * (Math.min(b, j + 1) - Math.max(j, a))
    }
    output[i] = b > a ? sum / (b - a) : output[i - 1]
  }
  return output
}

// Fit a short all-pole model to a Hann-windowed, pre-emphasized speech
// frame. Levinson recursion smooths over individual pitch harmonics so the
// two lower resonances can guide aperture and rounding independently of gain.
function envelope(window: Float64Array, order: number) {
  const r = new Float64Array(order + 1)
  for (let lag = 0; lag <= order; lag++)
    for (let i = lag; i < window.length; i++) r[lag] += window[i] * window[i - lag]
  let error = r[0] * 1.0002 + 1e-15
  const a = new Float64Array(order + 1)
  a[0] = 1
  const previous = new Float64Array(order + 1)
  for (let k = 1; k <= order; k++) {
    let residual = r[k]
    for (let j = 1; j < k; j++) residual += a[j] * r[k - j]
    const reflection = MathUtils.clamp(-residual / error, -0.999, 0.999)
    previous.set(a)
    for (let j = 1; j <= k; j++) a[j] += reflection * previous[k - j]
    error *= 1 - reflection * reflection
  }
  return a
}

function analyzer(rate: number) {
  const size = Math.round(rate * 0.034)
  const order = Math.round(rate / 1000) + 2
  const hann = Float64Array.from(
    { length: size },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)),
  )
  const buffer = new Float64Array(size)
  // Inspect the LPC envelope on a 40 Hz grid, up to the front-vowel band.
  const bands = Array.from({ length: 79 }, (_, i) => {
    const hz = 200 + 40 * i
    const angle = (2 * Math.PI * hz) / rate
    return { hz, cos: Math.cos(angle), sin: Math.sin(angle) }
  })
  return (samples: Float32Array, t: number) => {
    const start = Math.round(t * rate - size / 2)
    const read = (j: number) => samples[MathUtils.clamp(j, 0, samples.length - 1)]
    let mean = 0
    for (let i = 0; i < size; i++) mean += read(start + i)
    mean /= size
    let energy = 0,
      difference = 0,
      previous = read(start - 1) - mean
    for (let i = 0; i < size; i++) {
      const sample = read(start + i) - mean
      const w = hann[i]
      energy += (sample * w) ** 2
      difference += ((sample - previous) * w) ** 2
      buffer[i] = (sample - 0.96 * previous) * w
      previous = sample
    }
    const rms = Math.sqrt(energy / (size * 0.375))
    if (rms < 0.0001) return { rms, first: 0, second: 0, noise: 0 }
    // The first difference preferentially picks up aperiodic high-frequency
    // energy such as fricatives even when much quieter than adjacent vowels.
    const noise = (Math.asin(Math.min(1, Math.sqrt(difference / energy) * 0.5)) * rate) / Math.PI
    const coeff = envelope(buffer, order)
    const peaks = bands.map(({ cos, sin }) => {
      let re = 0,
        im = 0
      for (let i = order; i >= 0; i--) {
        const x = re * cos - im * sin + coeff[i]
        im = re * sin + im * cos
        re = x
      }
      return 1 / (re * re + im * im + 1e-9)
    })
    // Reject weak side lobes between strong resonances.
    const threshold = Math.max(...peaks) * 0.0003
    const candidates = bands.filter(
      (_, i) =>
        i > 0 &&
        i < peaks.length - 1 &&
        peaks[i] > threshold &&
        peaks[i] >= peaks[i - 1] &&
        peaks[i] > peaks[i + 1],
    )
    const first = candidates.find((b) => b.hz <= 1050)?.hz ?? MathUtils.clamp(noise, 300, 950)
    const second =
      candidates.find((b) => b.hz >= Math.max(first + 300, 680))?.hz ?? (first < 440 ? 970 : 1340)
    return { rms, first, second, noise }
  }
}

type Spectrum = ReturnType<ReturnType<typeof analyzer>>
// Soft associations, not phoneme recognition. Intermediate resonances blend
// adjacent targets. Quiet voiced constrictions and bursts keep lips flexible.
const vowels = [
  ['U', 340, 900],
  ['O', 525, 970],
  ['aa', 805, 1390],
  ['E', 565, 1940],
  ['I', 325, 2380],
] as const
function mouth(frame: Spectrum, floor: number, peak: number, previous: number): Frame {
  const { rms, first, second, noise } = frame
  if (rms <= floor) return {}
  const strength = Math.min(1, (rms - floor) / peak)
  const level = smooth(strength, 0, 0.055) * (0.56 + 0.44 * Math.sqrt(strength))
  const hiss = smooth(noise, 1580, 2850)
  const sharp = smooth(noise, 2700, 4200)
  const burst = smooth((rms - previous) / peak, 0.12, 0.55) * (1 - hiss) * 0.42
  const narrow =
    (1 - smooth(strength, 0.08, 0.29)) * (1 - smooth(first, 370, 570)) * (1 - hiss - burst) * 0.68
  const voiced = level * (1 - hiss - burst - narrow)
  const weights = vowels.map(([, f1, f2]) =>
    Math.exp(-0.5 * (((first - f1) / 143) ** 2 + ((second - f2) / 353) ** 2)),
  )
  const sum = weights.reduce((s, x) => s + x, 0)
  const out: Frame = {
    viseme_SS: level * hiss * sharp,
    viseme_CH: level * hiss * (1 - sharp) * 0.67,
    viseme_FF: level * hiss * (1 - sharp) * 0.33,
    viseme_DD: level * burst,
    viseme_PP: level * narrow,
  }
  vowels.forEach(([name], i) => (out['viseme_' + name] = (Math.max(0, voiced) * weights[i]) / sum))
  return out
}

function voiceFrames(samples: Float32Array, sampleRate: number, times: Float32Array) {
  const rate = Math.min(12000, sampleRate)
  const pcm = downsample(samples, sampleRate / rate)
  const measure = analyzer(rate)
  const frames = Array.from(times, (t) => measure(pcm, t))
  const energy = frames.map((f) => f.rms).sort((a, b) => a - b)
  const peak = Math.max(energy[Math.floor(energy.length * 0.94)], energy[energy.length - 1] * 0.22)
  const floor = Math.max(
    0.00012,
    peak * 0.018,
    Math.min(peak * 0.12, energy[Math.floor(energy.length * 0.1)] * 2),
  )
  const poses = frames.map((f, i) => mouth(f, floor, peak, frames[Math.max(0, i - 1)].rms))
  // Compare the new syllable against preceding speech. Make the eyebrows
  // anticipate an accent, then settle more slowly than the lips. A periodic
  // jaw oscillator cannot distinguish a held sound from a sequence of words.
  const level = frames.map((f) =>
    Math.sqrt(Math.max(0, Math.min(1, (f.rms - floor) / (peak || 1)))),
  )
  const at = (i: number) => level[MathUtils.clamp(i, 0, level.length - 1)]
  let emphasis = 0
  // Two-sided coarticulation. Lips anticipate a sound slightly, then return
  // to rest within three silent frames. No fabricated words during pauses.
  return poses.map((_, i) => {
    const blended: Frame = {}
    const kernel = [0.06, 0.14, 0.31, 0.29, 0.15, 0.05]
    kernel.forEach((w, k) => {
      const pose = poses[MathUtils.clamp(i + k - 2, 0, poses.length - 1)]
      for (const key in pose) blended[key] = (blended[key] ?? 0) + pose[key] * w
    })
    const incoming = (at(i + 3) + 2 * at(i + 5) + at(i + 7)) / 4
    const before = (at(i - 3) + at(i - 6) + at(i - 10)) / 3
    const attack = smooth(incoming - before, 0.1, 0.78)
    emphasis += (attack - emphasis) * (attack > emphasis ? 0.36 : 0.083)
    const t = times[i]
    const side = Math.sin(t * 2.54 + 1)
    const stress = emphasis * (0.83 + 0.17 * Math.sin(3.6 * t))
    const voiced = (at(i - 2) + 2 * at(i) + at(i + 2)) / 4
    blended.browInnerUp = 0.14 * voiced + 0.29 * stress
    blended.browOuterUpLeft = stress * (0.24 + 0.105 * side)
    blended.browOuterUpRight = stress * (0.24 - 0.105 * side)
    blended.cheekSquintLeft = 0.095 * voiced + 0.16 * stress
    blended.cheekSquintRight = 0.088 * voiced + 0.13 * stress
    // Crease at wide vowels and relax the corners when the mouth rounds.
    const spread = (blended.viseme_I ?? 0) + (blended.viseme_E ?? 0)
    blended.mouthDimpleLeft = spread * (0.18 + 0.035 * side)
    blended.mouthDimpleRight = spread * (0.18 - 0.035 * side)
    return blended
  })
}

/** Reusable channel samples, independent of mesh names and morph order.
 * No audio or file metadata is retained here. */
export type VoiceTiming = {
  duration: number
  times: Float32Array
  frames: Frame[]
}
export function analyzeVoice(samples: Float32Array, sampleRate: number): VoiceTiming {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000)
    throw Error('Choose audio between 8 and 192 kHz.')
  const duration = samples.length / sampleRate
  if (!samples.length || duration > 60) throw Error('Choose up to 60 seconds of speech.')
  const count = Math.ceil(duration * 50)
  const times = Float32Array.from({ length: count + 1 }, (_, i) => (i * duration) / count)
  const frames = voiceFrames(samples, sampleRate, times).map((frame, i) =>
    speakingFace(times[i], frame),
  )
  return { duration, times, frames }
}

/** Overlay on poseAvatar after the body and springs have advanced. This
 * works across edits, including different face topology and a new beard. */
export function applyVoiceFrame(scene: Object3D, timing: VoiceTiming, seconds: number) {
  const { duration, frames } = timing
  const t =
    MathUtils.clamp(Number.isFinite(seconds) ? seconds / duration : 0, 0, 1) * (frames.length - 1)
  const a = frames[Math.floor(t)],
    b = frames[Math.ceil(t)],
    fraction = t - Math.floor(t)
  const pose: Frame = {}
  for (const key in a) pose[key] = a[key] * (1 - fraction)
  for (const key in b) pose[key] = (pose[key] ?? 0) + b[key] * fraction
  poseHumanFace(scene, pose)
}

export function bindVoiceClip(
  scene: Object3D,
  timing: VoiceTiming,
  idle = scene.animations.find((a) => a.name === 'Idle'),
): AnimationClip {
  const face = scene.getObjectByName('CapturedFace') ?? scene.getObjectByName('Expression')
  if (!(face instanceof SkinnedMesh) || face.morphTargetDictionary?.viseme_aa === undefined)
    throw Error('This avatar needs a fitted face for speech.')
  const { duration, times, frames } = timing
  const tracks = humanFaceTracks(scene, 'Voice', times, frames)
  const movement = []
  if (idle && Number.isFinite(idle.duration) && idle.duration > 0) {
    for (const track of idle.tracks) {
      // Hair and cloth guides belong to their runtime controllers.
      if (!/\.(quaternion|position)$/.test(track.name) || /^(Hair|Hem_)/.test(track.name)) continue
      const stride = track.getValueSize()
      if (stride !== (track.name.endsWith('.quaternion') ? 4 : 3)) continue
      const interpolant = track.InterpolantFactoryMethodLinear()
      const loop = track.clone()
      loop.times = times
      loop.values = new Float32Array(stride * times.length)
      times.forEach((t, i) => loop.values.set(interpolant.evaluate(t % idle.duration), stride * i))
      movement.push(loop)
    }
  }
  return new AnimationClip('Voice', duration, [...movement, ...tracks])
}

/** Build a timed speech clip from decoded mono PCM. Caller owns playback and
 * any persistence of the recording. The clip only contains animation tracks. */
export function createVoiceClip(
  scene: Object3D,
  samples: Float32Array,
  sampleRate: number,
  idle?: AnimationClip,
): AnimationClip {
  return bindVoiceClip(scene, analyzeVoice(samples, sampleRate), idle)
}

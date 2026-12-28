import { MathUtils, NumberKeyframeTrack, SkinnedMesh, type Object3D } from 'three'

export const humanExpressions = [
  'Neutral',
  'Smile',
  'Blink',
  'Surprise',
  'Frown',
  'Wink',
  'Look left',
  'Look right',
  'Talk',
] as const
type Channels = Record<string, number>

function paired(values: Channels) {
  const channels: Channels = {}
  for (const [key, value] of Object.entries(values)) {
    channels[key + 'Left'] = channels[key + 'Right'] = value
  }
  return channels
}
function look(t: number): Channels {
  return t >= 0
    ? { eyeLookOutLeft: t, eyeLookInRight: t }
    : { eyeLookOutRight: -t, eyeLookInLeft: -t }
}
function words(seconds: number) {
  const syllables = [
    'PP',
    'aa',
    'nn',
    'E',
    'SS',
    'O',
    'RR',
    'I',
    'TH',
    'U',
    'kk',
    'aa',
    'DD',
    'FF',
    'CH',
    'I',
  ]
  const t = (seconds * 4) % syllables.length
  const i = Math.floor(t)
  const f = MathUtils.smoothstep(t - i, 0, 1)
  return {
    ['viseme_' + syllables[i]]: 1 - f,
    ['viseme_' + syllables[(i + 1) % syllables.length]]: f,
    browInnerUp: 0.22 + 0.15 * Math.sin(seconds * 2 * Math.PI),
    ...paired({ mouthSmile: 0.08, cheekSquint: 0.17 }),
  }
}
function expression(name: string, seconds: number): Channels {
  switch (name) {
    case 'Smile':
      return paired({
        mouthSmile: 0.96,
        cheekSquint: 0.66,
        eyeSquint: 0.3,
        browOuterUp: 0.2,
      })
    case 'Blink':
      return paired({ eyeBlink: 1 })
    case 'Surprise':
      return {
        ...paired({ eyeWide: 0.83, browOuterUp: 0.84 }),
        jawOpen: 0.55,
        mouthFunnel: 0.26,
        browInnerUp: 0.9,
      }
    case 'Frown':
      return {
        ...paired({ mouthFrown: 0.83, browDown: 0.7, eyeSquint: 0.28 }),
        browInnerUp: 0.46,
      }
    case 'Wink':
      return {
        eyeBlinkLeft: 1,
        mouthSmileLeft: 0.86,
        cheekSquintLeft: 0.82,
        browOuterUpRight: 0.52,
      }
    case 'Look left':
      return look(1)
    case 'Look right':
      return look(-1)
    case 'Talk':
      return words(seconds)
    default:
      return {}
  }
}
function performance(name: string, t: number, duration: number) {
  const phase = t / duration
  const ease = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2)
  const blink = (peak: number) => 1 - MathUtils.smoothstep(Math.abs(t - peak), 0.022, 0.113)
  const close = Math.max(blink(duration * 0.31), duration > 3 ? blink(duration * 0.848) : 0)
  const smile = ease * (name === 'Wave' ? 0.94 : 0.145)
  return {
    ...paired({
      eyeBlink: close,
      mouthSmile: smile,
      cheekSquint: smile * 0.63,
      browOuterUp: 0.34 * smile,
    }),
    ...look(Math.sin(phase * 4 * Math.PI) * 0.46 * (1 - close)),
    ...(name === 'Talk' ? words(t) : { browInnerUp: 0.08 * ease }),
  }
}
function meshes(scene: Object3D) {
  const result: SkinnedMesh[] = []
  const names = scene.getObjectByName('CapturedFace')
    ? ['CapturedFace', 'CapturedMouth']
    : ['Expression', 'Eyes', 'Brows', 'FacialHair', 'Lashes', 'Mouth']
  for (const name of names) {
    const node = scene.getObjectByName(name)
    if (node instanceof SkinnedMesh && node.morphTargetInfluences?.length) result.push(node)
  }
  return result
}
function apply(
  values: number[] | Float32Array,
  dict: Record<string, number>,
  channels: Channels,
  offset = 0,
) {
  for (const [key, index] of Object.entries(dict)) {
    // Creature muzzles have only closure and five vowel shapes. Translate
    // consonant cues to a small gape where separate teeth shapes are absent.
    const v =
      key === 'jawOpen' &&
      dict.viseme_aa !== undefined &&
      dict.viseme_DD === undefined &&
      channels.jawOpen === undefined
        ? (channels.viseme_DD ?? 0) * 0.23 +
          (channels.viseme_FF ?? 0) * 0.14 +
          (channels.viseme_CH ?? 0) * 0.21 +
          (channels.viseme_SS ?? 0) * 0.11
        : channels[key]
    values[offset + index] = Number.isFinite(v) ? MathUtils.clamp(v, 0, 1) : 0
  }
}
// Limit antagonistic targets together. Use a budget instead of attenuating
// each input again, so normalized speech and captured clips survive replay.
export function facialPose(frame: Channels) {
  const out: Channels = {}
  const lips: string[] = []
  let speech = 0
  for (const [name, weight] of Object.entries(frame)) {
    if (!Number.isFinite(weight) || weight <= 0) continue
    out[name] = Math.min(1, weight)
    if (name.startsWith('viseme_')) {
      lips.push(name)
      speech += out[name]
    }
  }
  if (speech > 1) for (const key of lips) out[key] /= speech
  const oppose = (positive: string, negative: string, limit = 1) => {
    const v = (out[positive] ?? 0) - (out[negative] ?? 0)
    out[positive] = MathUtils.clamp(v, 0, limit)
    out[negative] = MathUtils.clamp(-v, 0, limit)
  }
  for (const side of ['Left', 'Right']) {
    const open = 1 - (out['eyeBlink' + side] ?? 0)
    oppose('eyeLookOut' + side, 'eyeLookIn' + side, open)
    oppose('eyeLookUp' + side, 'eyeLookDown' + side, open)
    oppose('eyeWide' + side, 'eyeSquint' + side, open)
    out['cheekSquint' + side] = Math.min(open, out['cheekSquint' + side] ?? 0)
    oppose('mouthSmile' + side, 'mouthFrown' + side)
  }
  oppose('jawLeft', 'jawRight')
  oppose('mouthLeft', 'mouthRight')
  // Speech targets include jaw motion. Leave room for the measured jaw and
  // a lip seal even if their controls have overlapping attack and release.
  if (out.jawOpen)
    out.jawOpen = Math.min(
      out.jawOpen,
      Math.max(
        0,
        1 -
          speech -
          (out.mouthClose ?? 0) -
          0.46 * (out.mouthFunnel ?? 0) -
          0.35 * (out.tongueOut ?? 0),
      ),
    )
  return out
}

// Apply a complete frame after the body mixer. This also accepts a direct
// mapping of ARKit channels or viseme weights for live motion input.
export function poseHumanFace(scene: Object3D, name: string | Channels, seconds = 0) {
  const input = typeof name === 'string' ? expression(name, Math.max(0, seconds)) : name
  const frame = scene.userData.avatarWorkshop?.portrait ? facialPose(input) : input
  for (const mesh of meshes(scene))
    apply(mesh.morphTargetInfluences!, mesh.morphTargetDictionary!, frame)
}
export function speakingFace(t: number, frame: Channels): Channels {
  // Short glances with uneven intervals and deliberate holds. The lids lead
  // a change in focus. Sample from time so seeking never replays a gesture.
  const pulse = (x: number, rise: number, stay: number, fall: number) =>
    MathUtils.smoothstep(x, 0, rise) *
    (1 - MathUtils.smoothstep(x, rise + stay, rise + stay + fall))
  const time = t % 11.17
  const blink = (delay: number) =>
    Math.max(
      pulse(time - 1.28 - delay, 0.072, 0.036, 0.126),
      pulse(time - 4.69 - delay, 0.063, 0.029, 0.129),
      pulse(time - 7.03 - delay, 0.066, 0.023, 0.114),
      pulse(time - 10.08 - delay, 0.082, 0.046, 0.151),
    )
  const a = blink(0),
    b = blink(0.009),
    open = 1 - Math.max(a, b)
  const away =
    pulse(time - 1.35, 0.062, 0.46, 0.111) -
    pulse(time - 4.77, 0.08, 0.72, 0.15) * 0.84 +
    pulse(time - 7.13, 0.06, 0.24, 0.097) * 0.56 -
    pulse(time - 10.16, 0.09, 0.31, 0.12) * 0.83
  const down =
    open *
    (0.14 * pulse(time - 1.37, 0.077, 0.44, 0.11) + 0.27 * pulse(time - 7.13, 0.08, 0.24, 0.14))
  const up = open * 0.106 * pulse(time - 4.81, 0.08, 0.62, 0.17)
  const micro = 0.035 * Math.sin(6.83 * t) * Math.cos(0.93 * t)
  return {
    ...frame,
    ...look((0.29 * away + micro) * open),
    eyeBlinkLeft: a,
    eyeBlinkRight: b,
    eyeLookDownLeft: down,
    eyeLookDownRight: down,
    eyeLookUpLeft: up,
    eyeLookUpRight: up,
    cheekSquintLeft: (frame.cheekSquintLeft ?? 0) * open,
    cheekSquintRight: (frame.cheekSquintRight ?? 0) * open,
  }
}
export function humanFaceTracks(
  scene: Object3D,
  name: string,
  times: Float32Array,
  voice?: Channels[],
) {
  const duration = times[times.length - 1]
  const frames = voice ?? Array.from(times, (t) => performance(name, t, duration))
  return meshes(scene).map((mesh) => {
    const size = mesh.morphTargetInfluences!.length
    const values = new Float32Array(size * times.length)
    frames.forEach((frame, i) => apply(values, mesh.morphTargetDictionary!, frame, i * size))
    return new NumberKeyframeTrack(mesh.name + '.morphTargetInfluences', times, values)
  })
}

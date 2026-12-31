import {
  AnimationClip,
  Euler,
  Mesh,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  type Object3D,
} from 'three'

export type PerformanceCue = {
  from: number
  to: number
  look: number
  pitch: number
  nod: number
  shake: boolean
  smile: number
  tense: number
  surprise: number
  energy: number
}
const clamp = (a: number) => Math.min(1, Math.max(0, a))
const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const gazeCue =
  /\b(?:look\w*|glanc\w*|watch\w*|gaze\w*|turn\w* (?:his |her |their |the )?head)\s+(?:over\s+)?(?:(?:to|at|the|her|his|their|your|a|slightly|ahead|and)\s+)*(left|right|up|down|forward|camera)/

// The model often assigns the first direction it sees to the waving arm.
// Leave gaze to the head and eyes when the arms have a separate direction.
// Keep the full words in the take so the acting pass can still see both.
export function bodyCue(text: string) {
  const t = text.toLowerCase()
  if (!gestureSide(t) || !gazeCue.test(t)) return text
  const body = t
    .replace(gazeCue, '')
    .trim()
    .replace(/^,?\s*(?:and\b|while\b)?\s*|\s*(?:\band|\bwhile|,)$/g, '')
    .trim()
  return body || text
}

export function direct(text: string, from: number, to: number): PerformanceCue {
  const t = text.toLowerCase()
  const gaze = t.match(gazeCue)?.[1]
  const smile = /\b(?:smil\w*|cheer\w*|joy\w*|happ\w*|excited|friendl\w*|laugh\w*|grin\w*)\b/.test(
    t,
  )
  const tense = /\b(?:angr\w*|frown\w*|stern|furious|determined|worri\w*|sad\w*)\b/.test(t)
  const surprise = /\b(?:surpris\w*|shocked|startl\w*|amazed|gasp\w*)\b/.test(t)
  const nod = t.match(/\bnod\w*\s*(?:the |her |his |their )?(?:head )?(twice|thrice|three|two)?/)
  return {
    from,
    to,
    look: gaze === 'left' ? 0.52 : gaze === 'right' ? -0.52 : 0,
    pitch: gaze === 'up' ? -0.28 : gaze === 'down' ? 0.34 : 0,
    nod: nod
      ? ['three', 'thrice'].includes(nod[1])
        ? 3
        : ['two', 'twice'].includes(nod[1])
          ? 2
          : 1
      : 0,
    shake: /\bshak\w* (?:her |their |his |the )?head\b/.test(t),
    smile: smile ? 0.74 : tense ? 0 : /wav\w*|greet\w*|hello/.test(t) ? 0.42 : 0,
    tense: tense ? 0.6 : 0,
    surprise: surprise ? 0.72 : 0,
    energy: /quick|energetic|bouncy|excit|powerful|run\w*|sprint/.test(t)
      ? 1.35
      : /slow|tired|gentl|quiet|relax|careful/.test(t)
        ? 0.72
        : 1,
  }
}

// Keep gaze direction independent of handedness, e.g. "look left and
// wave with the right hand". Prefer the explicit body part when supplied.
export function gestureSide(text: string) {
  const explicit = text.match(
    /\b(left|right|both)(?:\s+|-)(?:hands?|handed|arms?|wrists?|fists?|palms?)\b/,
  )
  if (explicit) return explicit[1]
  return text.match(
    /\b(?:wav\w*|rais\w*|reach\w*|punch\w*|clench\w*|lift\w*)\s+(?:(?:with|the|her|his|their|your)\s+)*(left|right|both)\b/,
  )?.[1]
}

// Penalise isolated one-frame pops and slipping contacts, without penalising
// steady high speeds or a sustained acceleration. Scores are dimensionless.
export function motionQuality(joints: Float32Array, contacts: Uint8Array) {
  const frames = joints.length / 66
  if (frames < 4) return 0
  let jerk = 0,
    slips = 0,
    n = 0
  for (let f = 3; f < frames; f++) {
    for (const joint of [0, 7, 8, 15, 20, 21]) {
      const i = f * 66 + 3 * joint
      for (let k = i; k < i + 3; k++) {
        const d = joints[k] - 3 * joints[k - 66] + 3 * joints[k - 132] - joints[k - 198]
        jerk += Math.min(1, (d / 0.038) ** 2)
      }
    }
    for (let j = 0; j < 4; j++) {
      const c = f * 4 + j
      if (!contacts[c] || !contacts[c - 4]) continue
      const i = f * 66 + [7, 10, 8, 11][j] * 3
      slips += Math.min(
        1,
        Math.hypot(joints[i] - joints[i - 66], joints[i + 2] - joints[i - 64]) / 0.055,
      )
      n++
    }
  }
  return 1 - (0.65 * jerk) / (18 * (frames - 3)) - (0.35 * slips) / Math.max(1, n)
}

// The body clip owns locomotion. Add a separate acting pass to authored
// channels only. Head follows the eyes and anticipates changes in heading.
export function acting(clip: AnimationClip, root: Object3D, cues: PerformanceCue[]) {
  if (!cues.length) return clip
  const head = root.getObjectByName('Head')
  const keyed = new Set(clip.tracks.map((t) => t.name))
  const face: Mesh[] = []
  root.traverse((o) => {
    if (
      o instanceof Mesh &&
      o.morphTargetDictionary &&
      o.morphTargetInfluences?.length &&
      !keyed.has(o.name + '.morphTargetInfluences') &&
      ['eyeBlinkLeft', 'eyeLookOutRight', 'mouthSmileLeft', 'browInnerUp', 'jawOpen'].some((k) =>
        Object.hasOwn(o.morphTargetDictionary!, k),
      )
    )
      face.push(o)
  })
  if (!head) return clip
  const n = Math.ceil(clip.duration * 30) + 1
  const times = Float32Array.from({ length: n }, (_, i) => (i * clip.duration) / (n - 1))
  const rotations = new Float32Array(n * 4),
    faceTracks = face.map((m) => new Float32Array(n * m.morphTargetInfluences!.length))
  const q = new Quaternion(),
    e = new Euler()
  const pelvis = clip.tracks.find((t) => t.name === 'Hips.quaternion')
  function yaw(t: number) {
    if (!pelvis) return 0
    const frame = Math.max(
      0,
      Math.min(pelvis.times.length - 1, (t * (pelvis.times.length - 1)) / clip.duration),
    )
    const i = Math.floor(frame)
    const basis = new Quaternion().fromArray(pelvis.values, 4 * i)
    if (i + 1 < pelvis.times.length) basis.slerp(q.fromArray(pelvis.values, 4 * i + 4), frame - i)
    const dir = new Vector3(0, 0, 1).applyQuaternion(basis)
    return Math.atan2(dir.x, dir.z)
  }
  for (let i = 0; i < n; i++) {
    const t = times[i],
      c = cues.find((c) => t < c.to) ?? cues[cues.length - 1]
    const dt = t - c.from,
      span = c.to - c.from,
      p = clamp(dt / span)
    const gate = smooth(dt / 0.24) * smooth((span - dt) / 0.28)
    const eyes = smooth(dt / 0.085) * smooth((span - dt) / 0.23)
    const pulse = Math.sin(Math.PI * p) ** 2
    const anticip = yaw(t + 0.21) - yaw(t)
    const lead = Math.max(
      -0.23,
      Math.min(0.23, 0.41 * Math.atan2(Math.sin(anticip), Math.cos(anticip))),
    )
    const tilt = Math.sin(t * 2.2 + 0.4) * 0.019 * c.energy
    const nod = c.nod ? 0.23 * (1 - Math.cos(2 * Math.PI * c.nod * p)) * 0.5 : 0
    const pan = lead + c.look * gate + (c.shake ? 0.29 * Math.sin(p * 4 * Math.PI) * gate : 0)
    q.setFromEuler(
      e.set(
        tilt + c.pitch * gate + nod - 0.04 * pulse * c.surprise,
        pan + 0.022 * Math.sin(t * 1.68),
        -0.058 * Math.sin(t * 1.85) * gate * c.smile - 0.08 * pan,
      ),
    )
    q.premultiply(head.quaternion)
      .normalize()
      .toArray(rotations, i * 4)
    const glance =
      (eyes - 0.65 * gate) * c.look +
      lead * 0.62 +
      0.069 * (smooth((dt - 0.65) / 0.07) - smooth((dt - 0.95) / 0.09)) * gate
    const blinkAt = (t + 1.08) % 3.19
    const blink = smooth((blinkAt - 2.77) / 0.068) * (1 - smooth((blinkAt - 2.84) / 0.115))
    const open = 1 - blink
    const values: Record<string, number> = {
      eyeBlinkLeft: blink,
      eyeBlinkRight: blink,
      eyeLookOutLeft: Math.max(0, glance),
      eyeLookInRight: Math.max(0, glance),
      eyeLookInLeft: Math.max(0, -glance),
      eyeLookOutRight: Math.max(0, -glance),
      eyeLookUpLeft: Math.max(0, -c.pitch * eyes),
      eyeLookUpRight: Math.max(0, -c.pitch * eyes),
      eyeLookDownLeft: Math.max(0, c.pitch * eyes),
      eyeLookDownRight: Math.max(0, c.pitch * eyes),
      browInnerUp: gate * (c.surprise + 0.13 * c.smile),
      jawOpen: gate * c.surprise * 0.48,
    }
    for (const key of Object.keys(values)) if (key.startsWith('eyeLook')) values[key] *= open
    for (const side of ['Left', 'Right']) {
      const smile = c.smile * gate * (0.84 + 0.16 * pulse)
      values['mouthSmile' + side] = smile * (side === 'Left' ? 1 : 0.94)
      values['cheekSquint' + side] = 0.31 * smile * open
      values['mouthFrown' + side] = c.tense * gate * 0.64
      values['browDown' + side] = c.tense * gate
      values['eyeWide' + side] = c.surprise * gate * open
    }
    face.forEach((m, j) => {
      const count = m.morphTargetInfluences!.length
      for (const [key, v] of Object.entries(values)) {
        const k = m.morphTargetDictionary![key]
        if (k !== undefined) faceTracks[j][i * count + k] = v
      }
    })
  }
  if (!keyed.has('Head.quaternion'))
    clip.tracks.push(new QuaternionKeyframeTrack('Head.quaternion', times, rotations))
  face.forEach((m, i) => {
    if (faceTracks[i].some((v) => v !== 0))
      clip.tracks.push(
        new NumberKeyframeTrack(m.name + '.morphTargetInfluences', times, faceTracks[i]),
      )
  })
  return clip
}

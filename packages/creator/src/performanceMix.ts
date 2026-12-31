import {
  AnimationClip,
  Bone,
  MathUtils,
  Mesh,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  type KeyframeTrack,
  type Object3D,
} from 'three'
import { humanFaceTracks } from './humanFaceMotion'
import type { VoiceTiming } from './humanVoice'

const head = 'Head.quaternion'
const faceTrack =
  /^(Expression|Eyes|Lashes|Brows|FacialHair|Mouth|CapturedFace|CapturedMouth)\.morphTargetInfluences$/
const speech = /^(viseme_|jaw|tongue|mouth(?!Smile|Frown|Dimple))/

// The generator, camera and voice each keep their own clock. A shorter
// capture eases back to authored acting, the last planted stance holds when
// a line of dialogue outlasts the walk. No repeated strides or looping lips.
export function composePerformance(
  root: Object3D,
  body: AnimationClip,
  face?: AnimationClip,
  voice?: VoiceTiming,
) {
  const duration = Math.max(body.duration, face?.duration ?? 0, voice?.duration ?? 0)
  if (!(duration > 0 && duration <= 60)) throw Error('Choose a performance up to 60 seconds.')
  const count = Math.ceil(duration * (voice ? 50 : 30))
  const times = Float32Array.from({ length: count + 1 }, (_, i) => (i * duration) / count)
  const tracks = body.tracks.filter((t) => !faceTrack.test(t.name) && (!face || t.name !== head))
  const sample = (source: AnimationClip | undefined, key: string) =>
    source?.tracks.find((t) => t.name === key)?.InterpolantFactoryMethodLinear()
  const weight = (time: number, end: number) =>
    end >= duration ? 1 : 1 - MathUtils.smoothstep(time, end, Math.min(duration, end + 0.24))
  if (face) {
    const captured = sample(face, head)!
    const motion = sample(body, head)
    const neutral = root.getObjectByName('Head')!.quaternion
    const q = new Quaternion(),
      v = new Quaternion()
    const values = new Float32Array(times.length * 4)
    times.forEach((t, i) => {
      if (motion) q.fromArray(motion.evaluate(t))
      else q.copy(neutral)
      q.slerp(v.fromArray(captured.evaluate(t)), weight(t, face.duration))
        .normalize()
        .toArray(values, 4 * i)
    })
    tracks.push(new QuaternionKeyframeTrack(head, times, values))
  }
  // Use each mesh's dictionary so lashes, beard, teeth and face agree even
  // when only part of the standard expression set exists on a given mesh.
  const voiced =
    voice &&
    new AnimationClip(
      'Speech',
      voice.duration,
      humanFaceTracks(root, 'Voice', voice.times, voice.frames),
    )
  const names = new Set(
    [body, face, voiced]
      .flatMap((c) => c?.tracks.map((t) => t.name) ?? [])
      .filter((name) => faceTrack.test(name)),
  )
  for (const name of names) {
    const mesh = root.getObjectByName(name.split('.')[0]) as Mesh
    const dict = Object.entries(mesh.morphTargetDictionary!)
    const size = mesh.morphTargetInfluences!.length
    const base = sample(body, name),
      capture = sample(face, name),
      audio = sample(voiced, name)
    const values = new Float32Array(size * times.length)
    const mouth = dict.filter(([key]) => speech.test(key)).map(([, j]) => j)
    times.forEach((t, i) => {
      const bodyFrame = base?.evaluate(t),
        faceFrame = capture?.evaluate(t),
        lipFrame = audio?.evaluate(t)
      const camera = faceFrame ? weight(t, face!.duration) : 0
      for (let j = 0; j < size; j++)
        values[i * size + j] = MathUtils.lerp(bodyFrame?.[j] ?? 0, faceFrame?.[j] ?? 0, camera)
      if (!lipFrame) return
      // A voice track owns lip closure and jaw displacement. Preserve the
      // actor's smile, gaze and brows without applying a second jaw motion.
      const mix = weight(t, voice!.duration)
      for (const j of mouth) {
        const k = i * size + j
        values[k] = MathUtils.lerp(values[k], lipFrame[j], mix)
      }
    })
    tracks.push(new NumberKeyframeTrack(name, times, values))
  }
  return new AnimationClip('Performance', duration, tracks)
}

// Map matching channels by name, never by morph index. Keep the host in
// charge of cloth and dynamic guides. Compensate root translation for the
// different standing heights of the source and destination armatures.
export function importedMotion(
  target: Object3D,
  donor: Object3D,
  clip: AnimationClip,
  hips = target.getObjectByName('Hips')?.position,
) {
  if (!(clip.duration > 0 && clip.duration <= 120)) return
  const tracks: KeyframeTrack[] = []
  const seen = new Set<string>()
  for (const t of clip.tracks) {
    if (
      seen.has(t.name) ||
      !t.times.length ||
      t.times.length > 10000 ||
      !t.times.every((v, i) => Number.isFinite(v) && v >= 0 && (!i || v > t.times[i - 1])) ||
      !t.values.every(Number.isFinite)
    )
      continue
    const [name, property] = t.name.split('.')
    const src = donor.getObjectByName(name),
      dest = target.getObjectByName(name)
    if (!src || !dest || /^(Hair|Hem_)/.test(name)) continue
    const size = t.getValueSize()
    if (src instanceof Bone && dest instanceof Bone && property === 'quaternion' && size === 4) {
      const copy = t.clone()
      const q = new Quaternion()
      for (let j = 0; j < copy.values.length; j += 4)
        q.fromArray(copy.values, j).normalize().toArray(copy.values, j)
      tracks.push(copy)
    } else if (
      t.name === 'Hips.position' &&
      size === 3 &&
      dest instanceof Bone &&
      src instanceof Bone &&
      src.position.y > 0.1 &&
      hips &&
      hips.y > 0.1
    ) {
      const copy = t.clone()
      const scale = hips.y / src.position.y
      if (scale > 5 || scale < 0.2 || copy.values.some((v) => Math.abs(v) > 100)) continue
      for (let j = 0; j < copy.values.length; j++) {
        const axis = j % 3
        copy.values[j] =
          hips.getComponent(axis) + scale * (t.values[j] - src.position.getComponent(axis))
      }
      tracks.push(copy)
    } else if (
      faceTrack.test(t.name) &&
      src instanceof Mesh &&
      dest instanceof Mesh &&
      src.morphTargetDictionary &&
      src.morphTargetInfluences?.length === size &&
      dest.morphTargetDictionary &&
      dest.morphTargetInfluences?.length
    ) {
      const width = dest.morphTargetInfluences.length
      const values = new Float32Array(t.times.length * width)
      let shared = false
      for (const [key, k] of Object.entries(dest.morphTargetDictionary)) {
        if (!Object.hasOwn(src.morphTargetDictionary, key)) continue
        shared = true
        const j = src.morphTargetDictionary[key]
        for (let i = 0; i < t.times.length; i++)
          values[i * width + k] = MathUtils.clamp(t.values[i * size + j], 0, 1)
      }
      if (!shared) continue
      tracks.push(new NumberKeyframeTrack(t.name, t.times, values, t.getInterpolation()))
    } else continue
    seen.add(t.name)
  }
  if (tracks.length)
    return new AnimationClip('Imported · ' + (clip.name || 'Motion'), clip.duration, tracks)
}

import {
  AnimationClip,
  AnimationMixer,
  BufferAttribute,
  LoopOnce,
  NumberKeyframeTrack,
  QuaternionKeyframeTrack,
  type Object3D,
  type SkinnedMesh,
  Quaternion,
  Vector3
} from 'three'
import { findTwistJoints, turnTwistJoints } from '../scene/avatar/armTwist'
import { cloth, isGarment, type ClothSettings } from './cloth'
import { buildClothData, readClothData, type ClothData } from './clothData'
import { clothTrack } from './clothTrack'
import { dynamicNormals } from './normals'

// A short weight shift and turn for inspecting fabric on its own. This needs
// neither generated motion nor a copy of any bundled performance.
export function clothTest(root: Object3D) {
  const times = [0, 1, 2, 3, 4]
  const movement = (name: string, axis: Vector3, range: number) => {
    const rest = root.getObjectByName(name)!.quaternion
    const rotations = [0, 1, 0, -1, 0].flatMap((t) =>
      rest
        .clone()
        .multiply(new Quaternion().setFromAxisAngle(axis, t * range))
        .toArray()
    )
    return new QuaternionKeyframeTrack(name + '.quaternion', times, rotations)
  }
  return new AnimationClip('Cloth test', 4, [
    movement('Spine', new Vector3(0, 0, 1), 0.065),
    movement('Spine1', new Vector3(0, 1, 0), 0.22),
    movement('Spine2', new Vector3(0, 1, 0), 0.15),
    movement('Neck', new Vector3(0, 1, 0), -0.2)
  ])
}

function recorder(mesh: SkinnedMesh, spec: ClothData['panels'][number], count: number) {
  const frames: Float32Array[] = []
  const g = mesh.geometry
  const channels = (['position', 'normal'] as const).map((name) => {
    const attr = g.attributes[name]
    const rest = new Float32Array(attr.count * 3)
    for (let i = 0; i < attr.count; i++)
      for (let axis = 0; axis < 3; axis++) rest[i * 3 + axis] = attr.getComponent(i, axis)
    return { name, attr, rest, targets: [] as BufferAttribute[] }
  })
  return {
    capture() {
      // Welded vertices share the same bind-space displacement, even
      // across texture seams. Only expand selected shapes to render size.
      const { attr, rest } = channels[0]
      const frame = new Float32Array(spec.vertices.length * 3)
      for (const [k, i] of spec.vertices.entries())
        for (let d = 0; d < 3; d++) frame[k * 3 + d] = attr.getComponent(i, d) - rest[i * 3 + d]
      frames.push(frame)
    },
    sample(frame: number) {
      for (const { attr, rest, targets } of channels) {
        const deltas = new Float32Array(rest.length)
        for (let i = 0; i < attr.count; i++)
          for (let axis = 0; axis < 3; axis++) {
            const index = i * 3 + axis
            deltas[index] = attr.getComponent(i, axis) - rest[index]
          }
        const target = new BufferAttribute(deltas, 3)
        target.name = 'Cloth_' + frame
        targets.push(target)
      }
    },
    finish(times: Float32Array) {
      let values: Float32Array
      if (frames.length) {
        const track = clothTrack(frames, count)
        values = track.values
        const { attr, rest } = channels[0]
        const normals = dynamicNormals(g)
        try {
          for (const [j, key] of track.keys.entries()) {
            if (key !== 0) {
              const offsets = frames[key]
              for (let i = 0; i < attr.count; i++) {
                const p = spec.particleByVertex[i] * 3
                attr.setXYZ(
                  i,
                  rest[3 * i] + offsets[p],
                  rest[3 * i + 1] + offsets[p + 1],
                  rest[3 * i + 2] + offsets[p + 2]
                )
              }
              normals.update()
            }
            this.sample(j)
          }
        } finally {
          attr.array.set(rest)
          attr.needsUpdate = true
          normals.restore()
        }
      } else {
        values = new Float32Array(count * count)
        for (let i = 0; i < count; i++) values[i * count + i] = 1
      }
      g.morphTargetsRelative = true
      for (const { name, targets } of channels) g.morphAttributes[name] = targets
      mesh.updateMorphTargets()
      // glTF interpolates weights in bind space before applying the skeleton.
      return new NumberKeyframeTrack(mesh.name + '.morphTargetInfluences', times, values)
    }
  }
}

// Sample a separate export rig, including arm twists and actual travel. Never seek the
// live mixer or record wall-clock time. Keep the cache below 24 MiB even on long takes.
export async function bakeCloth(
  root: Object3D,
  design: ClothSettings,
  clip: AnimationClip,
  progress?: (fraction: number) => void,
  compact = false
) {
  if (design.fabric === 'Off') return clip
  if (root.getObjectByName('Wolf3D_Outfit_Top')?.userData.workshopFabric?.cut === 'portrait') {
    // Fitted portraits draw a transient fabric proxy. Record that surface
    // rather than sampling the unchanged skinned mesh underneath it.
    const { bakePortraitCloth, compactClothPlayback } = await import('@ci-avatar/creator/fabric')
    const motion = clip.clone()
    await bakePortraitCloth(root, [motion], (design.breeze ?? 0) / 5, progress, design.fabric)
    if (compact) compactClothPlayback(root, [motion])
    return motion
  }
  const garments: SkinnedMesh[] = []
  root.traverse((obj) => {
    if (isGarment(obj)) garments.push(obj)
  })
  if (!garments.length) return clip
  const profile = readClothData(root, garments) ?? buildClothData(root, design.face)
  const physics = cloth(root, design, profile)!
  const size = garments.reduce((sum, m) => sum + 24 * m.geometry.attributes.position.count, 0)
  const steps = Math.max(1, Math.round(clip.duration * 60))
  // Reduce only the number of stored shapes. Sample the same 60 Hz
  // simulation and let clothTrack select the most distinctive folds.
  const count = Math.max(
    2,
    Math.min(Math.ceil(steps / 3) + 1, compact ? 8 : 120, Math.floor((24 * 1024 * 1024) / size))
  )
  const particles = profile.panels.reduce((n, p) => n + p.vertices.length, 0)
  // Preserve the normal 20 Hz recording for small meshes. For constrained
  // exports bound the temporary solver history separately from the morphs.
  const ticks =
    count < Math.ceil(steps / 3) + 1
      ? Math.max(count, Math.min(steps + 1, 601, Math.floor((32 * 1024 * 1024) / (12 * particles))))
      : count
  const times = new Float32Array(ticks)
  const samples = garments.map((m) => recorder(m, profile.panels.find((p) => p.node === m.name)!, count))
  const mixer = new AnimationMixer(root)
  const twists = findTwistJoints(root).filter(
    ({ joint }) => !clip.tracks.some((track) => track.name === joint.name + '.quaternion')
  )
  const turns = twists.map(() => new Float32Array(ticks * 4))
  const rest = twists.map(({ joint }) => joint.quaternion.clone())
  const action = mixer.clipAction(clip)
  action.setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  let next = 0
  let last = performance.now()
  try {
    for (let i = 0; i <= steps; i++) {
      const t = (i * clip.duration) / steps
      mixer.setTime(t)
      turnTwistJoints(twists)
      if (i > 0) physics.update(1 / 60)
      if (i === Math.round((next * steps) / (ticks - 1))) {
        times[next] = t
        for (const item of samples) {
          if (ticks > count) item.capture()
          else item.sample(next)
        }
        twists.forEach(({ joint }, k) => joint.quaternion.toArray(turns[k], next * 4))
        next++
      }
      if (progress && performance.now() - last > 45) {
        progress(i / steps)
        await new Promise((resolve) => setTimeout(resolve, 0))
        last = performance.now()
      }
    }
  } finally {
    physics.restore()
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    twists.forEach(({ joint }, k) => joint.quaternion.copy(rest[k]))
    root.updateMatrixWorld(true)
  }
  progress?.(1)
  return new AnimationClip(clip.name, clip.duration, [
    ...clip.tracks,
    ...twists.map(({ joint }, i) => new QuaternionKeyframeTrack(joint.name + '.quaternion', times, turns[i])),
    ...samples.map((s) => s.finish(times))
  ])
}

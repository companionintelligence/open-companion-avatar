import {
  AnimationMixer,
  LoopOnce,
  NumberKeyframeTrack,
  SkinnedMesh,
  type Object3D,
  type AnimationClip,
} from 'three'
import { createFabric, type FabricMaterial } from './fabric'
import { snapshot } from './recordFabric'

interface Take {
  clip: AnimationClip
  first: number
  count: number
  cycle: number
  loop: boolean
}

// One glTF morph atlas per fitted garment. Each clip uses its own time table
// into that atlas. Idle, Voice and Talk share the same four second body cycle.
// A live solver ignores the recording and follows the current bones instead.
export async function bakePortraitCloth(
  scene: Object3D,
  clips: AnimationClip[],
  wind = 4,
  progress?: (fraction: number) => void | Promise<void>,
  material?: FabricMaterial,
) {
  if (!clips.length || !Number.isFinite(wind)) return
  let outfit: SkinnedMesh | undefined
  scene.traverse((o) => {
    if (o instanceof SkinnedMesh && o.userData.workshopFabric?.cut === 'portrait') outfit = o
  })
  if (!outfit || outfit.morphTargetInfluences?.length) return
  const key = outfit.name + '.morphTargetInfluences'
  if (clips.some((c) => c.tracks.some((t) => t.name === key))) return
  if (!clips.every((c) => c.duration > 0 && Number.isFinite(c.duration) && c.duration <= 120))
    throw new Error('Choose motion clips up to two minutes.')
  const mixer = new AnimationMixer(scene)
  const fabric = createFabric(scene, material)
  const surface = fabric.renderSurfaces.find((s) => s.mesh === outfit)
  if (!surface) {
    fabric.dispose()
    return
  }
  const frames: ReturnType<typeof snapshot>[] = []
  // Cap dense position and normal deltas at 40 MiB even on long clips.
  // A 240-layer ceiling fits WebGL 2 array textures. Allocate a higher
  // sampling rate to the quick wrist swing and footfalls than breathing.
  const plans: Take[] = []
  const limit = Math.min(
    240,
    Math.floor((40 * 1024 * 1024) / (24 * surface.mesh.geometry.attributes.position.count)),
  )
  if (limit < clips.length * 2) {
    fabric.dispose()
    throw Error('Too many clothing samples.')
  }
  let total = 0
  for (const clip of clips) {
    const idle = plans.find((t) => t.clip.name === 'Idle' && t.cycle === 4)
    if (idle && (clip.name === 'Talk' || clip.name === 'Voice')) {
      plans.push({ ...idle, clip })
      continue
    }
    const loop = ['Idle', 'Talk', 'Wave', 'Walk'].includes(clip.name)
    const rate = clip.name === 'Idle' ? 4 : clip.name === 'Wave' ? 10 : 16
    const samples = Math.min(
      Math.max(2, Math.ceil(clip.duration * rate) + Number(!loop)),
      limit - total - 2 * (clips.length - 1 - plans.length),
    )
    plans.push({ clip, first: total, count: samples, cycle: clip.duration, loop })
    total += samples
  }
  try {
    let last = performance.now()
    for (const { clip, first, count: samples, cycle, loop } of plans) {
      if (first < frames.length) continue
      const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
      action.clampWhenFinished = true
      action.play()
      mixer.update(0)
      fabric.reset()
      const step = cycle / (loop ? samples : samples - 1)
      // Pre-roll the final part of looping clips to carry hem momentum across
      // the seam. One-shot takes start settled and keep their true last pose.
      for (let i = 0; i < 6; i++) {
        if (loop && cycle > 0.25) mixer.setTime(cycle - (6 - i) / 30)
        fabric.update(1 / 30, wind)
      }
      for (let i = 0; i < samples; i++) {
        const ticks = i ? Math.max(1, Math.min(12, Math.ceil(step * 30))) : 1
        for (let j = 1; j <= ticks; j++) {
          mixer.setTime(i ? Math.min(clip.duration, (i - 1 + j / ticks) * step) : 0)
          fabric.update(i ? step / ticks : 1 / 30, wind)
        }
        frames.push(snapshot(surface, frames.length))
        if (frames.length % 4 === 0 || frames.length === total) {
          await progress?.(frames.length / total)
          // Long recordings should still allow pending input and paint events.
          if (typeof window !== 'undefined' && performance.now() - last > 65) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            last = performance.now()
          }
        }
      }
      action.stop()
    }
  } finally {
    mixer.stopAllAction()
    mixer.uncacheRoot(scene)
    fabric.dispose()
    scene.updateMatrixWorld(true)
  }
  const g = outfit.geometry
  g.morphTargetsRelative = true
  g.morphAttributes.position = frames.map((f) => f.position)
  g.morphAttributes.normal = frames.map((f) => f.normal!)
  outfit.updateMorphTargets()
  for (const { clip, first, count, cycle, loop } of plans) {
    const stride = cycle / (loop ? count : count - 1)
    const keys = Math.ceil(clip.duration / stride - 1e-5) + 1
    const times = Float32Array.from({ length: keys }, (_, i) =>
      i === keys - 1 ? clip.duration : i * stride,
    )
    const weights = new Float32Array(keys * frames.length)
    for (let i = 0; i < keys; i++) {
      const t = i === keys - 1 ? clip.duration / stride : i
      const a = Math.floor(t),
        fraction = t - a,
        offset = i * frames.length + first
      weights[offset + (a % count)] = 1 - fraction
      weights[offset + ((a + 1) % count)] += fraction
    }
    clip.tracks.push(new NumberKeyframeTrack(key, times, weights))
  }
}

import { AnimationClip, AnimationMixer, LoopOnce, QuaternionKeyframeTrack, type Object3D } from 'three'
import { createHairMotion } from '../../../studio-assets/CompanionClothPortable.mjs'
import { hairRig } from './hairRig'

export const guideTrack = (name: string) => /^HairGuide_\d+_[012]\.(quaternion|position|scale)$/.test(name)

export function liveHair(root: Object3D) {
  const rig = hairRig(root)
  if (!rig) return
  const { head, chains, outward } = rig
  const solver = createHairMotion(
    chains.map(([base, mid, tip], i) => ({
      root: base.position.toArray(),
      mid: mid.position.toArray(),
      tip: tip.position.toArray(),
      normal: outward.slice(i * 3, i * 3 + 3)
    }))
  )
  const joints = chains.flatMap((chain) => chain.slice(0, 2))
  function apply() {
    for (let i = 0; i < joints.length; i++) joints[i].quaternion.fromArray(solver.rotations, 4 * i)
    for (const chain of chains) chain[0].updateMatrixWorld(true)
  }
  return {
    joints,
    update(seconds: number, breeze: number) {
      head.updateWorldMatrix(true, false)
      solver.update(seconds, head.matrixWorld.elements, breeze)
      apply()
    },
    reset() {
      solver.reset()
      apply()
    }
  }
}

// Store ordinary local quaternion tracks for viewers without a physics
// runtime. A new live session discards only the guide tracks and simulates
// from the current skeleton, including motion supplied after import.
export async function bakeHair(root: Object3D, clip: AnimationClip, breeze = 0): Promise<AnimationClip> {
  const hair = liveHair(root)
  if (!hair || !(clip.duration > 0)) return clip
  const tracks = clip.tracks.filter((t) => !guideTrack(t.name))
  const skeleton = new AnimationClip(
    clip.name,
    clip.duration,
    tracks.filter((t) => !t.name.endsWith('.morphTargetInfluences')),
    clip.blendMode
  )
  const mixer = new AnimationMixer(root)
  const action = mixer.clipAction(skeleton)
  action.setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  const steps = Math.max(1, Math.round(clip.duration * 60))
  const count = Math.min(901, Math.ceil(steps / 2) + 1)
  const times = new Float32Array(count),
    values = hair.joints.map(() => new Float32Array(4 * count))
  let next = 0,
    last = performance.now()
  try {
    for (let i = 0; i <= steps; i++) {
      const time = (clip.duration * i) / steps
      mixer.setTime(time)
      hair.update(i ? 1 / 60 : 0, breeze)
      if (i === Math.round((next * steps) / (count - 1))) {
        times[next] = time
        for (let j = 0; j < hair.joints.length; j++) hair.joints[j].quaternion.toArray(values[j], 4 * next)
        next++
      }
      if (performance.now() - last > 40) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        last = performance.now()
      }
    }
  } finally {
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    hair.reset()
    root.updateMatrixWorld(true)
  }
  return new AnimationClip(
    clip.name,
    clip.duration,
    [...tracks, ...hair.joints.map((b, i) => new QuaternionKeyframeTrack(b.name + '.quaternion', times, values[i]))],
    clip.blendMode
  )
}

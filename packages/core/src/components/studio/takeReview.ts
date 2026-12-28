import { AnimationMixer, LoopOnce, Vector3, type AnimationClip, type Object3D } from 'three'
import type { Performance } from './motionInference'

type Approach = { view: 'Body' | 'Left hand' | 'Right hand'; gap: number; at: number }
export type TakeReview = { bodyPath: number; closest: Approach[] }

// Sample the actual target skeleton before playback. A hand clip can have a
// different clock and bind pose than the imported body. Distances here are
// between joint centres, not between skin surfaces or simulated colliders.
export function reviewTake(root: Object3D, clip: AnimationClip, motion: Performance): TakeReview {
  const pairs: { a: Object3D; b: Object3D; minimum: Approach }[] = []
  const measure = (a: string, b: string, view: Approach['view']) => {
    const first = root.getObjectByName(a)
    const second = root.getObjectByName(b)
    if (first && second) pairs.push({ a: first, b: second, minimum: { view, gap: Infinity, at: 0 } })
  }
  measure('LeftHand', 'RightHand', 'Body')
  for (const side of ['Left', 'Right'] as const) {
    if (motion.fingers?.[side]) measure(side + 'HandThumb4', side + 'HandIndex4', `${side} hand`)
  }
  const hips = root.getObjectByName('Hips')!
  const mixer = new AnimationMixer(root)
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  let bodyPath = 0
  const last = new Vector3(),
    a = new Vector3(),
    b = new Vector3()
  try {
    action.play()
    for (let frame = 0; frame <= Math.round(clip.duration * 60); frame++) {
      const at = frame / 60
      mixer.setTime(at)
      hips.getWorldPosition(a)
      if (frame) bodyPath += Math.hypot(a.x - last.x, a.z - last.z)
      last.copy(a)
      for (const pair of pairs) {
        const gap = pair.a.getWorldPosition(a).distanceTo(pair.b.getWorldPosition(b))
        if (gap < pair.minimum.gap) Object.assign(pair.minimum, { gap, at })
      }
    }
    return { bodyPath, closest: pairs.map((pair) => pair.minimum) }
  } finally {
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    root.updateMatrixWorld(true)
  }
}

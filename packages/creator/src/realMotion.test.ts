import { AnimationMixer, LoopOnce, Mesh, SkinnedMesh, Vector3 } from 'three'
import { it, expect } from 'vitest'
import { createAvatar, disposeAvatar } from './index'
import { people } from './portraits'
import { animationClips } from './motion'

// Sample the actual skinned boots and sneakers from exported clip tracks,
// including transitions and loop seams, not just the animated ankle pivots.
it.each(people.map((_, i) => i))(
  'keeps portrait %s grounded through full gestures and alternating steps',
  (index) => {
    const scene = createAvatar(people[index].recipe)
    const shoes = scene.getObjectByName('Footwear') as SkinnedMesh
    const eyes = scene.getObjectByName('Eyes') as Mesh
    const hand = scene.getObjectByName('RightHand')!
    const shoulder = scene.getObjectByName('RightArm')!
    const original = hand.getWorldPosition(new Vector3())
    const clips = animationClips(scene)
    expect(hand.getWorldPosition(new Vector3()).distanceTo(original)).toBeLessThan(1e-6)
    const mixer = new AnimationMixer(scene)
    const p = shoes.geometry.attributes.position
    const sole = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) < 0.075)
    const v = new Vector3(),
      wrist = new Vector3(),
      previous = new Vector3()
    for (const clip of clips.slice(0, 3)) {
      expect(clip.validate()).toBe(true)
      const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play()
      action.clampWhenFinished = true
      const stance = [[], []] as [number[], number[]]
      let facing = 1,
        error = 0,
        peak = 0,
        glance = 0,
        step = 0
      const lifted = [0, 0]
      const initial = new Vector3()
      for (let i = 0; i <= Math.round(60 * clip.duration); i++) {
        mixer.setTime(i / 60)
        scene.updateMatrixWorld(true)
        const floor = [Infinity, Infinity]
        for (const j of sole) {
          const side = p.getX(j) > 0 ? 0 : 1
          shoes.applyBoneTransform(j, v.fromBufferAttribute(p, j))
          floor[side] = Math.min(floor[side], v.y)
        }
        error = Math.max(error, Math.abs(Math.min(...floor)))
        for (let k = 0; k < 2; k++) lifted[k] = Math.max(lifted[k], floor[k])
        if (clip.name === 'Walk') {
          for (const [k, side] of ['Left', 'Right'].entries()) {
            // Flat support phase on the moving ground. Include the samples
            // interpolated between 30 Hz GLB keys.
            const f = i / 60 / clip.duration - 0.5 * k
            if (f >= 0.14 && f <= 0.38)
              stance[k].push(scene.getObjectByName(side + 'Foot')!.getWorldPosition(v).z)
          }
        }
        if (clip.name === 'Wave' && i >= 66 && i <= 114) {
          facing = Math.min(facing, v.set(0, 0, 1).transformDirection(hand.matrixWorld).z)
        }
        hand.getWorldPosition(wrist)
        if (i) step = Math.max(step, wrist.distanceTo(previous))
        else initial.copy(wrist)
        previous.copy(wrist)
        peak = Math.max(peak, wrist.y - shoulder.getWorldPosition(v).y)
        glance = Math.max(
          glance,
          eyes.morphTargetInfluences![eyes.morphTargetDictionary!.eyeLookOutLeft],
        )
      }
      expect(error, clip.name).toBeLessThan(0.001)
      expect(wrist.distanceTo(initial), clip.name).toBeLessThan(0.00001)
      if (clip.name === 'Walk') {
        expect(Math.min(...lifted)).toBeGreaterThan(0.035)
        for (const samples of stance) {
          const length = samples[0] - samples.at(-1)!
          expect(length).toBeGreaterThan(0.15)
          expect(
            Math.max(
              ...samples.map((z, i) =>
                Math.abs(z - samples[0] + (length * i) / (samples.length - 1)),
              ),
            ),
          ).toBeLessThan(0.001)
        }
      } else expect(Math.max(...lifted)).toBeLessThan(0.003)
      if (clip.name === 'Wave') {
        expect(facing).toBeGreaterThan(0.84)
        expect(peak).toBeGreaterThan(0.085)
        expect(step).toBeLessThan(0.039)
      }
      if (clip.name === 'Idle') expect(glance).toBeGreaterThan(0.1)
      mixer.stopAllAction()
    }
    const speech = mixer.clipAction(clips.find((c) => c.name === 'Talk')!).play()
    const skin = scene.getObjectByName('Expression') as Mesh
    const keys = Object.keys(skin.morphTargetDictionary!).filter((k) => k.startsWith('viseme_'))
    const active = new Set<string>()
    for (let i = 0; i <= 120; i++) {
      mixer.setTime(i / 30)
      let sum = 0
      for (const k of keys) {
        const weight = skin.morphTargetInfluences![skin.morphTargetDictionary![k]]
        if (weight > 0.3) active.add(k)
        sum += weight
      }
      expect(sum).toBeLessThanOrEqual(1)
      if (i === 0 || i === 120) expect(sum).toBe(0)
    }
    expect(active.size).toBeGreaterThanOrEqual(8)
    speech.stop()
    disposeAvatar(scene)
  },
)

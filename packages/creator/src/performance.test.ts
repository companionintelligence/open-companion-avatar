import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AnimationClip, AnimationMixer, Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { acting, direct, motionQuality } from './acting'
import { perform, poseArms } from './performanceClip'
import { localGenerator, resemblance, splitPrompt, type Take } from './performanceModel'
import { createAvatar, disposeAvatar, people } from './index'

const weights = 'sprongmotion-14m-v1.gguf'
const assets = ['../motion/', '../../core/studio-assets/']
  .map((base) => resolve(dirname(fileURLToPath(import.meta.url)), base))
  .find((base) => existsSync(resolve(base, weights)))
const prompt = 'walk forward then wave with the right hand and smile'

function sample(text: string, dz = 0, left = 0, right = 0): Take {
  const frames = 40
  const joints = new Float32Array(frames * 66)
  const rotation = new Float32Array(frames * 88)
  for (let i = 0; i < frames; i++) {
    for (let j = 0; j < 22; j++) {
      const k = 66 * i + 3 * j
      joints[k + 1] = 0.9 + (j === 20 ? left : j === 21 ? right : 0)
      joints[k + 2] = i * dz
      rotation[88 * i + 4 * j + 3] = 1
    }
  }
  return {
    joints,
    rotation,
    contacts: new Uint8Array(frames * 4),
    frames,
    words: [text],
    starts: [0, frames],
    seed: 17,
  }
}
const score = (t: Take) => motionQuality(t.joints, t.contacts)
const rotation = (clip: AnimationClip, bone: string, t: number) => {
  const track = clip.tracks.find((a) => a.name === bone + '.quaternion')!
  return new Quaternion().fromArray(track.InterpolantFactoryMethodLinear().evaluate(t))
}

describe('motion timing and selection', () => {
  it('allocates exact tenths, reserves explicit windows, and rejects incomplete cues', () => {
    expect(splitPrompt(prompt, 4)).toEqual({
      words: ['walk forward', 'wave with the right hand and smile'],
      durations: [20, 20],
    })
    expect(splitPrompt('walk for 1.5s, then stop; nod twice, finally wave', 7)).toEqual({
      words: ['walk', 'stop', 'nod twice', 'wave'],
      durations: [15, 18, 19, 18],
    })
    expect(splitPrompt('turn for 2 seconds followed by jump for 1.2s', 5).durations).toEqual([
      20, 12,
    ])
    for (const invalid of [
      '',
      ';',
      '\0wave',
      'a'.repeat(241),
      'nod;walk;jump;wave;sit',
      'walk for 3.1s then run',
      'for 2 seconds',
      'sit for 1.25s',
      'jump for -1s',
      'nod for 2s for 3s',
    ])
      expect(() => splitPrompt(invalid, 4), invalid).toThrow()
    for (const limit of [1, 2.7, 11, NaN]) expect(() => splitPrompt(prompt, limit)).toThrow()
  })

  it('distinguishes constant travel, foot sliding and brief joint discontinuities', () => {
    const straight = sample('walk', 0.05)
    expect(score(straight)).toBeCloseTo(1, 5)
    straight.contacts.fill(1)
    expect(score(straight)).toBeLessThan(0.7)
    straight.contacts.fill(0)
    for (const joint of [0, 7, 8, 15, 20, 21]) straight.joints[20 * 66 + 3 * joint] += 0.25
    expect(score(straight)).toBeLessThan(0.98)
    expect(score(straight)).toBeGreaterThan(0)
    expect(motionQuality(new Float32Array(66), new Uint8Array(4))).toBe(0)
  })

  it('scores travel in the requested direction relative to the starting heading', () => {
    const a = sample('walk forward', 0.05)
    const b = sample('walk forward', -0.05)
    expect(resemblance(a)).toBeGreaterThan(resemblance(b) + 0.7)
    a.rotation.set([0, 1, 0, 0])
    b.rotation.set([0, 1, 0, 0])
    expect(resemblance(b)).toBeGreaterThan(resemblance(a) + 0.7)
    a.words = ['step backwards']
    b.words = ['step backwards']
    expect(resemblance(a)).toBeGreaterThan(resemblance(b) + 0.7)
  })

  it('distinguishes the requested wrist from a gaze direction or both wrists', () => {
    const text = 'look left and wave with the right hand'
    const right = sample(text, 0, 0.05, 0.8)
    const left = sample(text, 0, 0.8, 0.05)
    const both = sample(text, 0, 0.8, 0.8)
    expect(resemblance(right)).toBeGreaterThan(resemblance(left) + 0.6)
    both.words = ['raise both arms']
    right.words = ['raise both arms']
    expect(resemblance(both)).toBeGreaterThan(resemblance(right) + 0.6)
  })
})

describe('acting and retargeting', () => {
  it('precedes turns with the eyes, coordinates both jaws and preserves existing tracks', () => {
    const scene = createAvatar(people[0].recipe)
    try {
      const a = direct('look left and nod twice in surprise', 0, 2)
      const b = direct('look down, frowning', 2, 4)
      expect(a.nod).toBe(2)
      expect(b.pitch).toBeGreaterThan(0)
      const clip = acting(new AnimationClip('Test', 4, []), scene, [a, b])
      const q = clip.tracks.slice()
      expect(acting(clip, scene, [b]).tracks).toEqual(q)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      const value = (name: string, key: string) => {
        const mesh = scene.getObjectByName(name) as Mesh
        return mesh.morphTargetInfluences![mesh.morphTargetDictionary![key]]
      }
      mixer.setTime(0.1)
      const early = value('Eyes', 'eyeLookOutLeft')
      const yaw = (t: number) => new Vector3(0, 0, 1).applyQuaternion(rotation(clip, 'Head', t)).x
      expect(early).toBeGreaterThan(0.3)
      expect(yaw(0.1)).toBeLessThan(yaw(0.5) - 0.2)
      expect(yaw(0.5)).toBeGreaterThan(0.4)
      mixer.setTime(0.5)
      expect(value('Expression', 'jawOpen')).toBeGreaterThan(0.3)
      expect(value('Mouth', 'jawOpen')).toBeCloseTo(value('Expression', 'jawOpen'))
      mixer.setTime(1.76)
      expect(value('Eyes', 'eyeBlinkLeft')).toBeGreaterThan(0.9)
      expect(value('Eyes', 'eyeLookOutLeft')).toBeLessThan(0.05)
      mixer.setTime(3)
      expect(value('Eyes', 'eyeLookDownRight')).toBeGreaterThan(0.3)
      expect(value('Expression', 'mouthFrownLeft')).toBeGreaterThan(0.3)
      mixer.stopAllAction()
      poseArms(scene, [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0])
      const v = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      expect(v('LeftHand').sub(v('LeftForeArm')).normalize().y).toBeCloseTo(1, 5)
      expect(v('RightHand').sub(v('RightForeArm')).normalize().y).toBeCloseTo(-1, 5)
    } finally {
      disposeAvatar(scene)
    }
  })

  it.skipIf(!assets)(
    'generates and replays a measured walk followed by a right-handed wave on the local model',
    async () => {
      const read = (file: string) => Uint8Array.from(readFileSync(resolve(assets!, file)))
      const simd = read('sprongmotion.wasm')
      const runtime = WebAssembly.validate(simd) ? simd : read('sprongmotion-plain.wasm')
      const generate = await localGenerator(runtime.buffer, read(weights))
      const passes: number[] = []
      const take = generate(prompt, 4, 42, (i) => passes.push(i))
      expect(passes).toEqual([1, 2, 3])
      expect(take.starts).toEqual([0, 40, 80])
      expect(take.frames).toBe(80)
      expect(score(take)).toBeGreaterThan(0.85)
      const repeat = generate(prompt, 4, 42)
      expect(repeat.seed).toBe(take.seed)
      expect(repeat.joints.every((n, k) => n === take.joints[k])).toBe(true)
      const scene = createAvatar(people[0].recipe)
      try {
        const bone = (name: string) => scene.getObjectByName(name)!
        const world = (name: string) => bone(name).getWorldPosition(new Vector3())
        const bind = [world('RightHand'), world('Hips')]
        const rest = bone('LeftHandIndex2').quaternion.clone()
        const clip = perform(scene, take)
        expect(clip.validate()).toBe(true)
        expect(clip.duration).toBe(4)
        for (const height of [-80, 80]) {
          const resized = createAvatar({ ...people[0].recipe, height })
          try {
            const hips = (model: AnimationClip) =>
              model.tracks.find((t) => t.name === 'Hips.position')!.values
            const root = hips(clip)
            const scaled = hips(perform(resized, take))
            // Skeleton-local translations must remain scale-independent.
            expect(Math.max(...scaled.map((v, k) => Math.abs(v - root[k])))).toBeLessThan(1e-4)
          } finally {
            disposeAvatar(resized)
          }
        }
        expect(
          rotation(clip, 'RightHandThumb1', 3).angleTo(rotation(clip, 'LeftHandThumb1', 3)),
        ).toBeGreaterThan(0.08)
        expect(new Set(clip.tracks.map((t) => t.name)).size).toBe(clip.tracks.length)
        expect(bind).toEqual([world('RightHand'), world('Hips')])
        const shoes = (scene.getObjectByName('Footwear') ??
          scene.getObjectByName('Wolf3D_Outfit_Footwear')) as SkinnedMesh
        const vertices = shoes.geometry.attributes.position
        const face = bone('Expression') as Mesh
        const smile = () => face.morphTargetInfluences![face.morphTargetDictionary!.mouthSmileLeft]
        const mixer = new AnimationMixer(scene)
        mixer.clipAction(clip).play()
        let right = 0,
          left = 0,
          grin = 0,
          maxSlip = 0,
          plants = 0
        const tip = new Vector3()
        const feet = [new Vector3(), new Vector3()]
        const palm: number[] = []
        for (let i = 0; i < take.frames; i++) {
          mixer.setTime(i / 20)
          scene.updateMatrixWorld(true)
          const hips = world('Hips')
          const forward = new Vector3(0, 0, 1).applyQuaternion(
            bone('Head').getWorldQuaternion(new Quaternion()),
          )
          expect(Math.abs(forward.y)).toBeLessThan(0.26)
          expect(forward.z).toBeGreaterThan(0.83)
          const upright = world('Neck').sub(hips).normalize()
          expect(upright.y).toBeGreaterThan(0.976)
          if (i < 40) expect(smile()).toBe(0)
          if (i === 39) expect(hips.z - bind[1].z).toBeGreaterThan(1)
          if (i >= 48 && i <= 70) {
            right = Math.max(right, world('RightHand').y - hips.y)
            left = Math.max(left, world('LeftHand').y - hips.y)
            grin = Math.max(smile(), grin)
            const direction = world('RightHandMiddle3').sub(world('RightHand')).normalize()
            expect(direction.y).toBeGreaterThan(0.65)
            palm.push(direction.x)
          }
          let floor = Infinity
          for (let k = 0; k < vertices.count; k++)
            floor = Math.min(
              floor,
              shoes.applyBoneTransform(k, tip.fromBufferAttribute(vertices, k)).y,
            )
          expect(Math.abs(floor)).toBeLessThan(0.005)
          for (const [s, name] of ['LeftFoot', 'RightFoot'].entries()) {
            const at = i * 4 + s * 2
            const foot = world(name)
            if (take.contacts[at] && take.contacts[at - 4]) {
              plants++
              maxSlip = Math.max(maxSlip, Math.hypot(foot.x - feet[s].x, foot.z - feet[s].z))
            }
            feet[s].copy(foot)
          }
        }
        expect(right).toBeGreaterThan(0.55)
        expect(left).toBeLessThan(0.25)
        expect(grin).toBeGreaterThan(0.55)
        expect(Math.max(...palm) - Math.min(...palm)).toBeGreaterThan(0.32)
        expect(plants).toBeGreaterThan(60)
        expect(maxSlip).toBeLessThan(0.025)
        expect(
          rotation(clip, 'RightHandIndex2', 3).angleTo(rotation(clip, 'LeftHandIndex2', 3)),
        ).toBeGreaterThan(0.02)
        expect(rotation(clip, 'LeftHandIndex2', 3).angleTo(rest)).toBeGreaterThan(0.07)
        mixer.stopAllAction()
        const text = 'look left and wave with the right hand'
        const mixed = generate(text, 2, 42)
        expect(mixed.words).toEqual([text])
        const peak = (joint: number) =>
          Math.max(
            ...Array.from(
              { length: mixed.frames },
              (_, i) => mixed.joints[66 * i + joint * 3 + 1] - mixed.joints[66 * i + 1],
            ),
          )
        expect(peak(21)).toBeGreaterThan(peak(20) + 0.4)
        const turn = rotation(perform(scene, mixed), 'Head', 1)
        expect(new Vector3(0, 0, 1).applyQuaternion(turn).x).toBeGreaterThan(0.3)
        for (const invalid of [NaN, 3.3, -1, 2147483648])
          expect(() => generate('walk', 2, invalid)).toThrow()
      } finally {
        disposeAvatar(scene)
      }
    },
    120000,
  )
})

// A toe pivot, opposing ankle errors in double support and an abrupt
// reversal at the action boundary exercise the retargeter independently
// of model sampling and seed selection.
it('holds a toe pivot and two independent ankle plants while easing a reversing arm', () => {
  const take = sample('raise the left arm')
  take.words.push('lower the left arm')
  take.starts = [0, 20, 40]
  for (let f = 0; f < 40; f++) {
    const joint = (j: number, x: number, y: number, z = 0) =>
      take.joints.set([x, y, z], 66 * f + 3 * j)
    for (const side of [0, 1]) {
      const sign = side ? -1 : 1
      const shift = f < 20 ? 0 : 0.027 * Math.sin((f - 20) * 0.23)
      const pivot = f < 20 ? 0.93 * Math.sin((f * Math.PI) / 19) : 0
      const x = sign * (0.09 + shift)
      joint(1 + side, 0.09 * sign, 0.9)
      joint(4 + side, 0.09 * sign, 0.5, 0.025)
      joint(7 + side, x, 0.1)
      joint(10 + side, x + 0.1 * Math.sin(pivot), 0.055, 0.1 * Math.cos(pivot))
      joint(13 + side, 0.07 * sign, 1.4)
      joint(16 + side, 0.18 * sign, 1.4)
      joint(18 + side, 0.18 * sign, f < 20 ? 1.71 : 1.09)
      joint(20 + side, 0.18 * sign, f < 20 ? 1.98 : 0.82)
    }
    take.contacts.set(f < 20 ? [0, 1, 0, 0] : [1, 0, 1, 0], f * 4)
  }
  const r = people[2].recipe
  const scene = createAvatar({ ...r, portrait: { ...r.portrait!, cut: 'none' } })
  const mixer = new AnimationMixer(scene)
  try {
    const clip = perform(scene, take)
    mixer.clipAction(clip).play()
    let drift = 0,
      spin = 0
    const anchors = new Map<string, Vector3>()
    for (let f = 0; f < 40; f++) {
      const t = f / 20
      mixer.setTime(t)
      for (const part of f < 20 ? ['LeftToeBase'] : ['LeftFoot', 'RightFoot']) {
        const at = scene.getObjectByName(part)!.getWorldPosition(new Vector3()).setY(0)
        if (!anchors.has(part)) anchors.set(part, at)
        drift = Math.max(drift, anchors.get(part)!.distanceTo(at))
      }
      if (f)
        for (const arm of ['LeftArm', 'LeftForeArm', 'LeftHand']) {
          spin = Math.max(spin, rotation(clip, arm, t).angleTo(rotation(clip, arm, t - 0.05)))
        }
    }
    expect(drift).toBeLessThan(0.001)
    expect(spin).toBeLessThan(0.8)
    expect(rotation(clip, 'LeftArm', 0.5).angleTo(rotation(clip, 'LeftArm', 1.75))).toBeGreaterThan(
      3,
    )
  } finally {
    mixer.stopAllAction()
    disposeAvatar(scene)
  }
})

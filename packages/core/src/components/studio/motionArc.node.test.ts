import { AnimationMixer, Quaternion, Vector3, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { generator, rig, measuredRig, reopen } from './motionFixtures.node'
import { retarget } from './retarget'
import { planMotion, motionGoal } from './motionPlan'
import { matchMotion } from './motionMatch'

const prompt =
  'Walk a 90 degree arc left with a 2 m radius in 8 steps while giving a right thumbs up for 4s then jog a 180 degree arc right with a 1.5 m radius in 10 steps for 4s then walk forward 50 cm in 2 steps for 1.5s'
const point = (scene: Object3D, name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
const heading = (scene: Object3D) => {
  const aim = new Vector3(0, 0, 1).applyQuaternion(scene.getObjectByName('Hips')!.getWorldQuaternion(new Quaternion()))
  return aim.setY(0).normalize()
}

describe('Measured circular paths', () => {
  it('distinguishes arc length, chord, radius and lead foot', () => {
    const plan = planMotion(prompt, 10)
    expect(plan.ticks).toEqual([40, 40, 15])
    const [quarter, half] = plan.goals
    expect(quarter).toMatchObject({
      arc: { radius: 2 },
      steps: { count: 8, first: 'left' },
      arms: [{ action: 'thumbsUp', side: 'right' }]
    })
    expect(quarter.turn).toBeCloseTo(Math.PI / 2)
    expect(quarter.arc?.length).toBeCloseTo(Math.PI)
    expect(quarter.metres).toBeCloseTo(Math.sqrt(8))
    expect(half).toMatchObject({ arc: { radius: 1.5 }, steps: { count: 10, gait: 'jog', first: 'right' } })
    expect(half.turn).toBeCloseTo(-Math.PI)
    expect(half.metres).toBeCloseTo(3)
    const timed = planMotion('jog a clockwise semicircle with a 3 m diameter at 1.5 m/s', 4)
    expect(timed.total).toBe(31)
    expect(timed.locked).toBe(true)
    expect(timed.goals[0].arc?.length).toBeCloseTo(1.5 * Math.PI)
    expect(motionGoal('walk a counter-clockwise quarter circle of radius 150 cm, right foot first')).toMatchObject({
      arc: { radius: 1.5 },
      turn: Math.PI / 2,
      steps: { first: 'right' }
    })
    expect(motionGoal('walk a clockwise circle, 2 m in diameter, in 14 steps for 6s')).toMatchObject({
      arc: { radius: 1, facing: 'tangent' },
      steps: { count: 14 }
    })
    expect(() => planMotion('run a semicircle with a 1 m radius facing inward in 12 steps for 5s', 5)).toThrow(/walk/i)
    expect(() =>
      planMotion('walk clockwise in a half circle with a 1 m radius facing the centre in 13 steps for 6s', 6)
    ).toThrow(/even/i)
    const byLength = motionGoal('walk 3 meters along a 90-degree arc to the right')
    expect(byLength.arc?.radius).toBeCloseTo(6 / Math.PI)
    expect(byLength.turn).toBeCloseTo(-Math.PI / 2)
    expect(motionGoal('walk a 90 degree arc to the left with a radius of two feet').arc?.radius).toBeCloseTo(0.6096)
    expect(() => planMotion('walk a circle clockwise with a radius of 2 m in 4 steps for 4s', 4)).toThrow(/steps/i)
    expect(() => planMotion('jog a clockwise circle with a radius of 15 cm for 5s', 5)).toThrow(/radius/i)
    expect(() => planMotion('walk a 90 degree right arc with a 2 m radius at 1 m/s for 2s', 2)).toThrow(/speed/i)
    for (const free of [
      'circle the arms',
      'run around a tree',
      'walk forward while turning left 90 degrees',
      'draw a 2 m circle with your right hand'
    ])
      expect(motionGoal(free).arc).toBeUndefined()
  })

  it('walks a left quarter circle, jogs a right semicircle and leaves on the tangent', async () => {
    const take = (await generator)({ prompt, seconds: 10, seed: 792 })
    expect(take.starts).toEqual([0, 80, 160, 190])
    const scan = measuredRig()
    for (const source of [scan, await rig('Cara'), await rig('Toby')]) {
      const clip = retarget(take, source)
      const { scene, playback } = source === scan ? await reopen(source, clip) : { scene: source, playback: clip }
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(playback).play()
      const origin = point(scene, 'Hips')
      const offset = () => point(scene, 'Hips').sub(origin).setY(0)
      const feet = ['Left', 'Right']
      const base = feet.map((side) => point(scene, side + 'Foot').y)
      expect(playback.duration).toBe(9.5)
      for (const [start, radius, cz, sign, count] of [
        [0, 2, 0, 1, 8],
        [80, 1.5, 3.5, -1, 10]
      ]) {
        const center = new Vector3(2, 0, cz)
        const raised = [false, false]
        const lifts: number[] = []
        let drift = 0,
          radial = 0,
          angle = 0,
          prior = heading(scene),
          sweep = 0,
          flights = 0,
          air = false
        for (let tick = 0; tick <= 158; tick++) {
          mixer.setTime((start + tick / 2) / 20)
          const delta = offset().sub(center)
          radial = Math.max(radial, Math.abs(delta.length() - radius))
          const tangent = new Vector3(sign * delta.z, 0, -sign * delta.x).normalize()
          const forward = heading(scene)
          angle = Math.max(angle, forward.angleTo(tangent))
          if (tick) sweep += Math.atan2(prior.z * forward.x - prior.x * forward.z, prior.dot(forward))
          prior = forward
          if (tick % 2) continue
          let flying = true
          for (const side of [0, 1]) {
            const height = point(scene, feet[side] + 'Foot').y - base[side]
            if (height > 0.045 && !raised[side]) lifts.push(side)
            raised[side] = height > 0.045
            flying &&= height > 0.009
          }
          if (!air && flying) flights++
          air = flying
        }
        expect(radial).toBeLessThan(0.015)
        expect(angle).toBeLessThan(0.002)
        expect(sweep).toBeCloseTo(start === 0 ? Math.PI / 2 : -Math.PI, 3)
        expect(lifts).toEqual(Array.from({ length: count }, (_, i) => (i + (sign < 0 ? 1 : 0)) % 2))
        expect(flights).toBe(start === 0 ? 0 : 9)
        expect(offset().distanceTo(new Vector3(2, 0, start === 0 ? 2 : 5))).toBeLessThan(0.001)
        for (let n = 0; n < count; n++) {
          const foot = feet[(n + (sign > 0 ? 1 : 0)) % 2]
          const hit = start + (start === 0 ? (79 * n) / count : Math.round((79 * n) / count))
          const release =
            start +
            (start === 0 ? (79 * (n + 1)) / count : Math.round((79 * (n + 1)) / count) - (n === count - 1 ? 0 : 2))
          for (const name of [foot + 'Foot', foot + 'ToeBase']) {
            mixer.setTime(hit / 20)
            const anchor = point(scene, name).setY(0)
            for (let f = hit; f <= release; f += 0.5) {
              mixer.setTime(f / 20)
              drift = Math.max(drift, point(scene, name).setY(0).distanceTo(anchor))
            }
          }
        }
        expect(drift).toBeLessThan(0.004)
      }
      mixer.setTime(2)
      expect(point(scene, 'RightHandThumb4').sub(point(scene, 'RightHandThumb1')).normalize().y).toBeGreaterThan(0.96)
      mixer.setTime(189 / 20)
      expect(offset().distanceTo(new Vector3(1.5, 0, 5))).toBeLessThan(0.001)
      expect(heading(scene).x).toBeLessThan(-0.999)
      mixer.stopAllAction()
    }
  }, 30000)

  it('sidesteps on successive arcs facing toward and away from their centers', async () => {
    const text =
      'Walk a clockwise quarter circle with a 1.5 m radius facing the center in 10 steps for 4s then walk a counterclockwise quarter circle with a 1.5 m radius facing outward in 10 steps for 4s'
    const plan = planMotion(text, 8)
    expect(plan.goals[0]).toMatchObject({ arc: { facing: 'inward' }, steps: { first: 'left' } })
    expect(plan.goals[1]).toMatchObject({ arc: { facing: 'outward' }, steps: { first: 'left' } })
    const take = (await generator)({ prompt: text, seconds: 8, seed: 261 })
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const origin = point(scene, 'Hips')
    const offset = () => point(scene, 'Hips').sub(origin).setY(0)
    const toes = ['LeftToeBase', 'RightToeBase']
    const ground = toes.map((name) => point(scene, name).y)
    for (const start of [0, 80]) {
      const center = new Vector3(start === 0 ? 0 : 3, 0, 1.5)
      let drift = 0,
        radial = 0,
        angle = 0
      const lifts: number[] = []
      for (let n = 0; n < 10; n++) {
        const support = toes[1 - (n % 2)]
        const hit = start + (79 * n) / 10
        mixer.setTime(hit / 20)
        const anchor = point(scene, support)
        let rise = 0
        for (let i = 0; i <= 16; i++) {
          mixer.setTime((hit + (7.9 * i) / 16) / 20)
          drift = Math.max(drift, point(scene, support).distanceTo(anchor))
          const delta = center.clone().sub(offset())
          radial = Math.max(radial, Math.abs(delta.length() - 1.5))
          angle = Math.max(angle, heading(scene).angleTo(start === 0 ? delta : delta.negate()))
          rise = Math.max(rise, point(scene, toes[n % 2]).y - ground[n % 2])
        }
        if (rise > 0.045) lifts.push(n % 2)
      }
      expect(lifts).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1])
      expect(radial).toBeLessThan(0.003)
      expect(angle).toBeLessThan(0.002)
      expect(drift).toBeLessThan(0.004)
      expect(offset().distanceTo(start === 0 ? new Vector3(1.5, 0, 1.5) : new Vector3(3, 0, 3))).toBeLessThan(0.001)
    }
    mixer.stopAllAction()
  }, 30000)

  it('runs a clockwise loop and prefers the full path to a stationary spin', async () => {
    const text =
      'Run clockwise around a circle with a radius of 2 meters in 16 steps for 6s then walk forward 1 m in 3 steps for 2s'
    const take = (await generator)({ prompt: text, seconds: 8, seed: 651 })
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const origin = point(scene, 'Hips')
    const offset = () => point(scene, 'Hips').sub(origin).setY(0)
    const center = new Vector3(-2, 0, 0)
    let length = 0,
      prior = new Vector3(),
      lean = 0
    for (let f = 0; f < 120; f++) {
      mixer.setTime(f / 20)
      const p = offset()
      expect(Math.abs(p.distanceTo(center) - 2)).toBeLessThan(0.015)
      length += prior.distanceTo(p)
      prior = p
      if (f >= 10 && f < 110)
        lean += point(scene, 'Neck').sub(point(scene, 'Hips')).dot(center.clone().sub(p).normalize())
    }
    expect(length).toBeCloseTo(4 * Math.PI, 1)
    expect(lean / 100).toBeGreaterThan(0.025)
    expect(offset().length()).toBeLessThan(0.001)
    mixer.setTime(159 / 20)
    expect(offset().distanceTo(new Vector3(0, 0, 1))).toBeLessThan(0.001)
    mixer.stopAllAction()
    // Same turn and endpoints. Only the intermediate hip path differs.
    const score = (radius: number) => {
      const joints = take.joints.slice(),
        rotations = take.rotations.slice()
      for (let f = 0; f < 120; f++) {
        const a = (-2 * Math.PI * f) / 119
        joints[f * 66] = radius * (Math.cos(a) - 1)
        joints[f * 66 + 2] = -radius * Math.sin(a)
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a).toArray(rotations, f * 88)
      }
      return matchMotion(planMotion(text, 8).parts, { ...take, joints, rotations })
    }
    expect(score(2)).toBeGreaterThan(score(0) + 0.024)
  }, 30000)
})

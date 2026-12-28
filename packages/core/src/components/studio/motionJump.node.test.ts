import { AnimationMixer, Vector3, Quaternion, type SkinnedMesh, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { generator, rig, measuredRig, reopen } from './motionFixtures.node'
import { planMotion, motionGoal } from './motionPlan'
import { matchMotion } from './motionMatch'
import { retarget } from './retarget'

const prompt =
  'Jump forward 80 cm and 25 cm high twice for 3s then jump 60 cm to the right and 20 cm high while turning left 90 degrees for 2s then walk forward 1 m in 3 steps for 2s'
const spin =
  'Jump 30 cm high while turning right 180 degrees for 2s then jump diagonally back left 50 cm and 15 cm high while giving a right thumbs up for 2s then stand still for 1s'
const point = (scene: Object3D, name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
const heading = (scene: Object3D) => {
  const aim = new Vector3(0, 0, 1).applyQuaternion(scene.getObjectByName('Hips')!.getWorldQuaternion(new Quaternion()))
  return Math.atan2(aim.x, aim.z)
}

describe('Travelling and turning jumps', () => {
  it('separates horizontal travel from shoe height, hand side and turn direction', () => {
    const plan = planMotion(prompt, 7)
    expect(plan.ticks).toEqual([30, 20, 20])
    expect(plan.goals[0]).toMatchObject({
      jump: { count: 2, distance: 0.8, metres: 0.25, direction: 'forward' },
      metres: 1.6,
      bearing: 0
    })
    expect(plan.goals[1]).toMatchObject({
      jump: { count: 1, distance: 0.6, metres: 0.2, direction: 'right' },
      metres: 0.6,
      bearing: -Math.PI / 2,
      turn: Math.PI / 2
    })
    expect(motionGoal('jump forward 50 cm')).toMatchObject({
      jump: { count: 1, distance: 0.5, metres: 0.2 },
      metres: 0.5
    })
    expect(motionGoal('jump twice 30 cm high, 1 m forward each')).toMatchObject({
      jump: { count: 2, metres: 0.3, distance: 1 },
      metres: 2
    })
    expect(motionGoal('jump twice to the left 1 metre in total')).toMatchObject({
      jump: { distance: 0.5, count: 2 },
      metres: 1,
      bearing: Math.PI / 2
    })
    expect(motionGoal('jump two feet backwards and one foot high')).toMatchObject({
      jump: { distance: 0.6096, metres: 0.3048 },
      bearing: Math.PI
    })
    expect(motionGoal('jump 0.8 m forward turning right 90 degrees')).toMatchObject({
      jump: { direction: 'forward' },
      turn: -Math.PI / 2,
      bearing: 0
    })
    expect(motionGoal('jump forward .6 m and right .8 m with 25 cm clearance')).toMatchObject({
      jump: { distance: 1, direction: 'forward right', metres: 0.25 },
      bearing: Math.atan2(-0.8, 0.6)
    })
    expect(motionGoal('jump twenty cm high, 40 cm left and 30 cm back')).toMatchObject({
      jump: { distance: 0.5, direction: 'back left', metres: 0.2 },
      bearing: Math.atan2(0.4, -0.3)
    })
    expect(motionGoal('jump forward 20 cm and up 15 cm, right hand open')).toMatchObject({
      jump: { distance: 0.2, direction: 'forward', metres: 0.15 },
      arms: [{ side: 'right', action: 'open' }]
    })
    expect(planMotion(spin, 5).goals[1]).toMatchObject({
      jump: { direction: 'back left', metres: 0.15, distance: 0.5 },
      bearing: (3 * Math.PI) / 4,
      arms: [{ side: 'right', action: 'thumbsUp' }]
    })
    for (const free of [
      'jump over a box 50 cm to the right',
      'jumping jacks',
      'running jump forward 1 m',
      'one-legged jump back 25 cm',
      'jump onto a ledge 40 cm ahead',
      'jump straight up 30 cm',
      'walk forward while turning left 90 degrees'
    ])
      expect(motionGoal(free).jump).toBeUndefined()
    expect(() => planMotion('jump forward 4 metres and 10 cm high for 2s', 2)).toThrow(/distance|shorter/i)
    expect(() => planMotion('jump twice 50 cm forward and 30 cm high for 1s', 1)).toThrow(/time/i)
    expect(() => planMotion('jump 5 cm high turning left 270 degrees for 2s', 2)).toThrow(/turn/i)
  })

  it('launches twice, rotates only in flight and walks out in the new direction', async () => {
    const take = (await generator)({ prompt, seconds: 7, seed: 284 })
    expect(take.starts).toEqual([0, 60, 100, 140])
    // Compare candidate jumps with the same height, ground contacts and
    // endpoints. Compress travel into the landing in the second candidate.
    const rank = (delay: boolean) => {
      const joints = take.joints.slice(),
        rotations = take.rotations.slice()
      for (let f = 0; f < 60; f++) {
        const i = f < 30 ? 0 : 1,
          elapsed = f - [15, 44][i]
        joints[f * 66] = 0
        joints[f * 66 + 2] = 0.8 * (i + (delay ? Number(elapsed > 5) : Math.max(0, Math.min(1, 0.5 + elapsed / 11))))
        rotations.set([0, 0, 0, 1], 88 * f)
      }
      return matchMotion(planMotion(prompt, 7).parts, { ...take, joints, rotations })
    }
    expect(rank(false)).toBeGreaterThan(rank(true) + 0.008)
    const scan = measuredRig()
    for (const source of [scan, await rig('Cara'), await rig('Toby')]) {
      const clip = retarget(take, source)
      const { scene, playback } = source === scan ? await reopen(source, clip) : { scene: source, playback: clip }
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(playback).play()
      const soles = (scene.getObjectByName('Wolf3D_Outfit_Footwear') ??
        scene.getObjectByName('Wolf3D_Body')) as SkinnedMesh
      const v = new Vector3()
      const ground = () => {
        scene.updateMatrixWorld(true)
        let floor = Infinity
        for (let i = 0; i < soles.geometry.attributes.position.count; i++)
          floor = Math.min(floor, soles.getVertexPosition(i, v).applyMatrix4(soles.matrixWorld).y)
        return floor
      }
      const origin = point(scene, 'Hips')
      scene.updateMatrixWorld(true)
      const baseline = ground()
      const surface = new Map<number, Vector3>()
      for (let j = 0; j < soles.geometry.attributes.position.count; j++) {
        const p = soles.getVertexPosition(j, new Vector3()).applyMatrix4(soles.matrixWorld)
        if (p.y - baseline < 0.001) surface.set(j, p.sub(origin).setY(0))
      }
      expect(surface.size).toBeGreaterThan(0)
      const yaw0 = heading(scene)
      const offset = () => point(scene, 'Hips').sub(origin).setY(0)
      const feet = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase']
      const base = feet.map((n) => point(scene, n).sub(origin).setY(0))
      const anchors = [new Vector3(), new Vector3(0, 0, 0.8), new Vector3(0, 0, 1.6), new Vector3(-0.6, 0, 1.6)]
      const path: Vector3[] = []
      let surfaceDrift = 0
      let drift = 0,
        clearance = 0,
        turn = 0,
        flights = 0,
        air = false
      for (let tick = 0; tick <= 198; tick++) {
        mixer.setTime(tick / 40)
        const f = tick / 2
        const index = f < 30 ? 0 : f < 60 ? 1 : 2
        const apex = [15, 44, 80][index],
          height = index === 2 ? 0.2 : 0.25
        const expected = Math.max(0, height - 4.905 * ((f - apex) / 20) ** 2)
        const angle = heading(scene)
        if (tick % 2 === 0) {
          const h = ground()
          path.push(offset())
          clearance = Math.max(clearance, Math.abs(expected - h))
          if (!air && h > 0.005) flights++
          air = h > 0.005
          if (f === 80) expect(angle).toBeCloseTo(Math.PI / 4, 3)
        }
        if (Math.abs(f - apex) < Math.ceil(20 * Math.sqrt((2 * height) / 9.81))) continue
        const contact = f < apex ? index : index + 1
        const expectedYaw = contact === 3 ? Math.PI / 2 : 0
        turn = Math.max(turn, Math.abs(angle - expectedYaw))
        // Sample the actual sole surface between GLB keys too. The
        // skinned toe can move independently of the ankle joint.
        scene.updateMatrixWorld(true)
        for (const [j, p] of surface) {
          const anchor = p
            .clone()
            .applyAxisAngle(new Vector3(0, 1, 0), expectedYaw)
            .add(anchors[contact])
          const vertex = soles.getVertexPosition(j, v).applyMatrix4(soles.matrixWorld)
          surfaceDrift = Math.max(surfaceDrift, vertex.sub(origin).setY(0).distanceTo(anchor))
        }
        for (const [i, name] of feet.entries()) {
          const anchor = base[i]
            .clone()
            .applyAxisAngle(new Vector3(0, 1, 0), expectedYaw)
            .add(anchors[contact])
          drift = Math.max(drift, point(scene, name).sub(origin).setY(0).distanceTo(anchor))
        }
      }
      expect(flights).toBe(3)
      expect(clearance).toBeLessThan(0.002)
      expect(turn).toBeLessThan(0.0001)
      expect(drift).toBeLessThan(0.004)
      // The starter shoes share skin weights with the shin. Their
      // surface can deform more than the ankle or toe joint moves.
      expect(surfaceDrift).toBeLessThan(source === scan ? 0.004 : 0.01)
      for (const [i, peak] of [15, 44, 80].entries()) {
        const midpoint = anchors[i].clone().lerp(anchors[i + 1], 0.5)
        expect(path[peak].distanceTo(midpoint)).toBeLessThan(0.001)
        // Horizontal velocity stays constant in flight after push-off.
        const step = path[peak].clone().sub(path[peak - 1])
        for (let f = peak - 2; f <= peak + 3; f++)
          expect(
            path[f]
              .clone()
              .sub(path[f - 1])
              .distanceTo(step)
          ).toBeLessThan(0.001)
        mixer.setTime(peak / 20)
        const top = point(scene, 'Hips').y
        if (i < 2) {
          for (const side of ['Left', 'Right']) {
            mixer.setTime(peak / 20)
            expect(point(scene, side + 'Hand').z - point(scene, side + 'Arm').z).toBeGreaterThan(0.25)
            mixer.setTime((peak - 8) / 20)
            expect(point(scene, side + 'Hand').z - point(scene, side + 'Arm').z).toBeLessThan(-0.1)
          }
        }
        for (const delta of [-2, 2]) {
          mixer.setTime((peak + delta) / 20)
          expect(top - point(scene, 'Hips').y).toBeCloseTo(0.04905, 2)
        }
      }
      expect(path[59].distanceTo(anchors[2])).toBeLessThan(0.001)
      expect(path[99].distanceTo(anchors[3])).toBeLessThan(0.001)
      mixer.setTime(139 / 20)
      expect(offset().distanceTo(new Vector3(0.4, 0, 1.6))).toBeLessThan(0.001)
      // Starter hip bones have a slight yaw in the bind pose.
      expect(heading(scene) - yaw0).toBeCloseTo(Math.PI / 2, 4)
      mixer.stopAllAction()
    }
  }, 30000)

  it('turns 90 degrees on every jump and closes a four-sided route before walking away', async () => {
    const text =
      'Jump forward 60 cm and 25 cm high four times while turning right 90 degrees each time for 6s then walk forward 50 cm in two steps for 1.5s'
    const take = (await generator)({ prompt: text, seconds: 8, seed: 985 })
    expect(take.goals[0]).toMatchObject({ jump: { count: 4, distance: 0.6, metres: 0.25 }, turn: -2 * Math.PI })
    expect(take.goals[0].metres).toBeCloseTo(0)
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const origin = point(scene, 'Hips')
    const foot = point(scene, 'LeftFoot')
    let yaw = 0,
      prior = 0
    for (let f = 0; f < 120; f++) {
      mixer.setTime(f / 20)
      const angle = heading(scene)
      yaw += Math.atan2(Math.sin(angle - prior), Math.cos(angle - prior))
      prior = angle
      const i = Math.floor(f / 30)
      if (f % 30 === 29) {
        expect(yaw).toBeCloseTo((-(i + 1) * Math.PI) / 2, 3)
        const corner = new Vector3([0, -0.6, -0.6, 0][i], 0, [0.6, 0.6, 0, 0][i])
        expect(point(scene, 'Hips').sub(origin).setY(0).distanceTo(corner)).toBeLessThan(0.001)
      }
    }
    expect(point(scene, 'LeftFoot').distanceTo(foot)).toBeLessThan(0.001)
    mixer.setTime(149 / 20)
    expect(
      point(scene, 'Hips')
        .sub(origin)
        .setY(0)
        .distanceTo(new Vector3(0, 0, 0.5))
    ).toBeLessThan(0.001)
    mixer.stopAllAction()
  }, 30000)

  it('lands a half turn and travels diagonally relative to the new heading while gesturing', async () => {
    const take = (await generator)({ prompt: spin, seconds: 5, seed: 576 })
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const origin = point(scene, 'Hips')
    const offset = () => point(scene, 'Hips').sub(origin).setY(0)
    let previous = 0,
      total = 0
    for (let f = 0; f < 40; f++) {
      mixer.setTime(f / 20)
      const angle = heading(scene)
      const delta = Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous))
      expect(delta).toBeLessThan(0.0001)
      total += delta
      previous = angle
    }
    expect(total).toBeCloseTo(-Math.PI, 4)
    expect(offset().length()).toBeLessThan(0.001)
    mixer.setTime(3)
    expect(point(scene, 'RightHandThumb4').sub(point(scene, 'RightHandThumb1')).normalize().y).toBeGreaterThan(0.96)
    const end = new Vector3(-1, 0, 1).setLength(0.5)
    for (const f of [79, 80, 90, 99]) {
      mixer.setTime(f / 20)
      expect(offset().distanceTo(end)).toBeLessThan(0.001)
    }
    mixer.stopAllAction()
  }, 30000)
})

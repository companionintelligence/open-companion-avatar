import { AnimationMixer, Quaternion, Vector3, type SkinnedMesh } from 'three'
import { describe, it, expect } from 'vitest'
import { generator, rig, measuredRig, reopen } from './motionFixtures.node'
import { runningStep } from './motionRun'
import { retarget } from './retarget'
import { motionGoal, planMotion } from './motionPlan'
import { waveHand, matchMotion, instructions } from './motionMatch'

describe('Fitted motion constraints', () => {
  it('runs and jogs with measured flight, support and opposite arm swings through GLB playback', async () => {
    const prompt =
      'Run 8 steps forward 6 m, right foot first for 3s then turn left 90 degrees in 4 steps for 2s then jog forward 6 steps at 1.5 m/s, left foot first for 3s then stand still for 1s'
    const take = (await generator)({ prompt, seed: 135, seconds: 9 })
    expect(take.starts).toEqual([0, 60, 100, 160, 180])
    // Keep every joint unchanged and swap the first run's airborne
    // intervals for contact. The requested rhythm must score higher.
    const rank = (swap: boolean) => {
      const contacts = take.contacts.slice()
      contacts.fill(0, 0, 60 * 4)
      for (let f = 0; f < 60; f++) {
        const flying = Array.from({ length: 7 }, (_, i) => Math.round(((i + 1) * 59) / 8) - f).some(
          (delta) => delta > 0 && delta < 3
        )
        contacts[4 * f] = Number(flying === swap)
      }
      return matchMotion(planMotion(prompt, 9).parts, { ...take, contacts })
    }
    expect(rank(false)).toBeGreaterThan(rank(true) + 0.005)
    const scan = measuredRig()
    for (const source of [scan, await rig('Cara'), await rig('Toby')]) {
      const clip = retarget(take, source)
      const { scene, playback } = source === scan ? await reopen(source, clip) : { scene: source, playback: clip }
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(playback).play()
      const point = (joint: string) => scene.getObjectByName(joint)!.getWorldPosition(new Vector3())
      const dir = ['Left', 'Right']
      const skin = scene.getObjectByName(source === scan ? 'Wolf3D_Body' : 'Wolf3D_Outfit_Footwear') as SkinnedMesh
      const v = new Vector3()
      const ground = () => {
        scene.updateMatrixWorld(true)
        let y = Infinity
        for (let i = 0; i < skin.geometry.attributes.position.count; i++)
          y = Math.min(y, skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld).y)
        return y
      }
      const origin = point('Hips')
      const yaw = () => {
        const facing = new Vector3(0, 0, 1).applyQuaternion(
          scene.getObjectByName('Hips')!.getWorldQuaternion(new Quaternion())
        )
        return Math.atan2(facing.x, facing.z)
      }
      const startYaw = yaw()
      const base = dir.map((s) => point(s + 'Foot').y)
      const horizontal = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
      for (const [start, count, first, flight] of [
        [0, 8, 1, 3],
        [100, 6, 0, 2]
      ]) {
        const front = start === 0 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0)
        const frame = (n: number) => start + Math.round((n * 59) / count)
        const landed: number[] = [],
          airborne: number[] = []
        const lifted = [false, false]
        let aloft = false,
          worst = 0,
          peak = 0
        for (let f = start; f <= start + 59; f++) {
          mixer.setTime(f / 20)
          const y = ground()
          if (!aloft && y > 0.009) airborne.push(f)
          aloft = y > 0.009
          for (const side of [0, 1]) {
            const height = point(dir[side] + 'Foot').y - base[side]
            peak = Math.max(peak, height)
            if (height > 0.08) lifted[side] = true
            if (lifted[side] && height < 0.005) {
              landed.push(side)
              lifted[side] = false
            }
          }
        }
        expect(landed).toEqual(Array.from({ length: count }, (_, n) => (first + n) % 2))
        expect(airborne).toHaveLength(count - 1)
        expect(peak).toBeGreaterThan(start === 0 ? 0.2 : 0.13)
        for (let n = 1; n < count; n++) {
          const side = (first + n - 1) % 2
          const hit = frame(n)
          for (let i = 0; i <= flight; i++) {
            mixer.setTime((hit - i) / 20)
            expect(ground()).toBeCloseTo((4.905 * i * (flight - i)) / 400, 3)
          }
          mixer.setTime(hit / 20)
          const hand = (s: number) => point(dir[s] + 'Hand')
          const elbow = point(dir[side] + 'ForeArm')
          const flex = point(dir[side] + 'Arm')
            .sub(elbow)
            .angleTo(hand(side).sub(elbow))
          expect(flex).toBeGreaterThan(0.85)
          expect(flex).toBeLessThan(2.45)
          const frontElbow = point(dir[1 - side] + 'ForeArm')
          const frontFlex = point(dir[1 - side] + 'Arm')
            .sub(frontElbow)
            .angleTo(hand(1 - side).sub(frontElbow))
          expect(flex - frontFlex).toBeGreaterThan(0.1)
          expect(
            hand(1 - side)
              .sub(hand(side))
              .dot(front)
          ).toBeGreaterThan(0.1)
          const end = frame(n + 1) - (n === count - 1 ? 0 : flight)
          for (const marker of ['Foot', 'ToeBase']) {
            const joint = dir[side] + marker
            mixer.setTime(hit / 20)
            const anchor = point(joint)
            for (let f = hit; f <= end; f += 0.5) {
              mixer.setTime(f / 20)
              worst = Math.max(worst, horizontal(point(joint), anchor))
            }
          }
        }
        expect(worst).toBeLessThan(0.004)
        mixer.setTime(frame(count) / 20)
        const offset = point('Hips').sub(origin)
        expect(offset.z).toBeCloseTo(6, 3)
        expect(offset.x).toBeCloseTo(start === 0 ? 0 : 4.5, 3)
      }
      // The intervening pivot uses four walking contacts with no
      // running flight, and the last standing pose must stay planted.
      const turns: number[] = []
      const raised = [false, false]
      for (let f = 60; f < 100; f++) {
        mixer.setTime(f / 20)
        expect(ground()).toBeCloseTo(0, 3)
        for (const side of [0, 1]) {
          const up = point(dir[side] + 'Foot').y - base[side] > 0.04
          if (up && !raised[side]) turns.push(side)
          raised[side] = up
        }
      }
      expect(turns).toEqual([0, 1, 0, 1])
      // Measure relative to this avatar's own pelvic bind orientation.
      expect(yaw() - startYaw).toBeCloseTo(Math.PI / 2, 4)
      mixer.setTime(159 / 20)
      const settled = dir.map((name) => point(name + 'ToeBase'))
      for (let f = 160; f < 180; f++) {
        mixer.setTime(f / 20)
        for (const side of [0, 1]) expect(horizontal(point(dir[side] + 'ToeBase'), settled[side])).toBeLessThan(0.001)
      }
      const final = point('Hips').sub(origin)
      expect(final.z).toBeCloseTo(6, 3)
      expect(final.x).toBeCloseTo(4.5, 3)
      expect(ground()).toBeCloseTo(0, 3)
      expect(playback.duration).toBe(9)
      mixer.stopAllAction()
    }
  }, 30000)

  it('jogs in place at a requested cadence while gesturing, then runs at a metric speed', async () => {
    const prompt =
      'Jog in place at 180 steps per minute while giving a left thumbs up for 2s then run 5 m at 9 km/h for 2s'
    const take = (await generator)({ prompt, seed: 73, seconds: 4 })
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    const start = point('Hips')
    const limbs = ['LeftFoot', 'RightFoot']
    const base = limbs.map((s) => point(s).y)
    let air = false,
      flights = 0
    for (let f = 0; f < 40; f++) {
      mixer.setTime(f / 20)
      const airborne = limbs.every((s, i) => point(s).y - base[i] > 0.009)
      if (airborne && !air) flights++
      air = airborne
      expect(Math.abs(point('Hips').z - start.z)).toBeLessThan(0.001)
    }
    expect(flights).toBe(5)
    mixer.setTime(1)
    expect(point('LeftHandThumb4').sub(point('LeftHandThumb1')).normalize().y).toBeGreaterThan(0.94)
    mixer.setTime(3.99)
    expect(point('Hips').z - start.z).toBeCloseTo(5, 3)
    mixer.stopAllAction()
  }, 30000)

  it('preserves every running flight when a touchdown rounds up from half a frame', () => {
    // The seventh landing of a 3.8 s, 14-step run is at frame 37.5.
    // Dividing by a rounded stride period used to skip its flight.
    const missing: number[][] = []
    for (let frames = 20; frames <= 200; frames += 2) {
      for (let count = 3; count * 5 <= frames - 1; count++) {
        if (frames - 1 > 13 * count) continue
        const goal = { steps: { gait: 'run' as const, first: 'left' as const, march: false, count } }
        for (let n = 1; n < count; n++) {
          const frame = Math.round(((frames - 1) * n) / count)
          if (runningStep(goal, frame - 1, frames).clearance <= 0 || runningStep(goal, frame, frames).clearance !== 0)
            missing.push([frames, count, frame])
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('reserves time for running support and excludes obstacles and stair prompts', () => {
    expect(planMotion('run 8 steps forward 6 m, right foot first at 160 steps/min', 4)).toMatchObject({
      total: 30,
      locked: true,
      goals: [{ steps: { gait: 'run', count: 8, first: 'right' }, bearing: 0, metres: 6 }]
    })
    expect(planMotion('jog forward 3 m at 1.5 m/s', 4)).toMatchObject({ locked: true, total: 20 })
    expect(planMotion('run at 9 km/h for 2s', 4).goals[0].metres).toBe(5)
    expect(planMotion('run at nine kilometres per hour for 2s', 4).goals[0].metres).toBe(5)
    expect(planMotion('jog at 5 mph for two seconds', 4).goals[0].metres).toBeCloseTo(4.4704, 4)
    expect(planMotion('run 6 metres in three seconds', 4)).toMatchObject({
      locked: true,
      total: 30,
      goals: [{ metres: 6, steps: { gait: 'run' } }]
    })
    expect(planMotion('a person jogs forward for 3s', 4).goals[0].steps?.gait).toEqual('jog')
    expect(motionGoal('a person is jogging with a dog').steps).toBeUndefined()
    expect(planMotion('jog in place at 180 steps per minute for 2s', 2).goals[0]).toMatchObject({
      metres: 0,
      steps: { gait: 'jog', count: 6 }
    })
    expect(() => planMotion('run 10 steps forward for 1s', 1)).toThrow(/time/i)
    expect(() => planMotion('run 4 m and turn left 90 degrees for 3s', 3)).toThrow(/then/i)
    expect(() => planMotion('run forward 0 steps for 3s', 3)).toThrow(/positive/i)
    expect(() => planMotion('run 4 steps forward 10 m for 2s', 2)).toThrow(/shorter/i)
    expect(() => planMotion('run 3 steps forward for 5s', 5)).toThrow(/pace/i)
    for (const prompt of [
      'run down three steps',
      'run up the stairs for 4 steps',
      'jog around a tree',
      'take a running jump',
      'run 5 m over a hurdle',
      'run 4 steps to the right'
    ])
      expect(motionGoal(prompt).steps).toBeUndefined()
  })

  it('locks the support foot through counted travel, reverse, marching and stopping in a reopened GLB', async () => {
    const prompt =
      'Walk 4 steps forward 1.5 m, right foot first while giving a left thumbs up for 3s then take 2 steps back 50 cm, left foot first for 2s then march 4 steps in place, right foot first for 2s then stand still for 1s'
    const take = (await generator)({ prompt, seconds: 8, seed: 337 })
    expect(take.starts).toEqual([0, 60, 100, 140, 160])
    // A matching contact rhythm should outrank its mirror when a lead
    // foot is requested. Keep all horizontal trajectories identical.
    const rank = (swap: number) => {
      const joints = take.joints.slice()
      for (let f = 0; f < 60; f++) {
        const time = (4 * f) / 59
        const side = (1 + Math.floor(time) + swap) % 2
        for (let i = 0; i < 2; i++) {
          const h = i === side ? 0.083 * Math.sin(Math.PI * time) ** 2 : 0
          joints[(22 * f + 7 + i) * 3 + 1] = 0.08 + h
          joints[(22 * f + 10 + i) * 3 + 1] = 0.025 + h
        }
      }
      return matchMotion(planMotion(prompt, 8).parts, { ...take, joints })
    }
    expect.soft(rank(0)).toBeGreaterThan(rank(1) + 0.01)
    const scan = measuredRig()
    for (const source of [scan, await rig('Cara'), await rig('Toby')]) {
      const clip = retarget(take, source)
      const { scene, playback } = source === scan ? await reopen(source, clip) : { scene: source, playback: clip }
      expect(playback.duration).toBe(8)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(playback).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      const root = point('Hips')
      const feet = ['Left', 'Right']
      const ankle = (side: number) => point(feet[side] + 'Foot')
      const toe = (side: number) => point(feet[side] + 'ToeBase')
      const base = [ankle(0), ankle(1)]
      const skin = scene.getObjectByName('Wolf3D_Body') as SkinnedMesh
      const soles: number[][] = [[], []]
      const vertex = (i: number) => skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld)
      if (source === scan) {
        scene.updateMatrixWorld(true)
        for (let i = 0; i < skin.geometry.attributes.position.count; i++) {
          const v = vertex(i)
          if (v.y < 0.005) soles[v.x > 0 ? 0 : 1].push(i)
        }
        expect(Math.min(...soles.map((s) => s.length))).toBeGreaterThan(3)
      }
      const events: number[] = []
      const lifting = [false, false]
      let worst = 0
      for (const [start, end, count, first, metres] of [
        [0, 60, 4, 1, 1.5],
        [60, 100, 2, 0, 1],
        [100, 140, 4, 1, 1],
        [140, 160, 1, -1, 1]
      ]) {
        for (let n = 0; n < count; n++) {
          const from = start + ((end - 1 - start) * n) / count
          const to = start + ((end - 1 - start) * (n + 1)) / count
          const moving = first < 0 ? -1 : (first + n) % 2
          for (const side of [0, 1]) {
            mixer.setTime(from / 20)
            scene.updateMatrixWorld(true)
            const anchor = ankle(side),
              tip = toe(side)
            const bound = soles[side].map(vertex)
            let maxHeight = 0
            for (let tick = Math.ceil(2 * from); tick <= 2 * to; tick++) {
              mixer.setTime(tick / 40)
              const a = ankle(side)
              const height = a.y - base[side].y
              if (height > 0.034 && !lifting[side]) events.push(side)
              lifting[side] = height > 0.034
              maxHeight = Math.max(maxHeight, height)
              if (moving !== side) {
                worst = Math.max(worst, a.setY(0).distanceTo(anchor.setY(0)), toe(side).setY(0).distanceTo(tip.setY(0)))
                if (source === scan) {
                  scene.updateMatrixWorld(true)
                  for (const [i, index] of soles[side].entries()) {
                    const v = vertex(index)
                    worst = Math.max(worst, Math.abs(v.y), v.distanceTo(bound[i]))
                  }
                }
              }
            }
            if (moving === side) expect(maxHeight).toBeGreaterThan(start === 100 ? 0.14 : 0.05)
            else expect(maxHeight).toBeLessThan(0.01)
          }
        }
        mixer.setTime((end - 1) / 20)
        const offset = point('Hips').sub(root)
        expect(offset.z).toBeCloseTo(metres, 3)
        expect(offset.x).toBeCloseTo(0, 3)
        for (const side of [0, 1]) expect(ankle(side).sub(base[side]).z).toBeCloseTo(metres, 3)
      }
      expect(events).toEqual([1, 0, 1, 0, 0, 1, 1, 0, 1, 0])
      expect(worst).toBeLessThan(0.003)
      mixer.setTime(1.5)
      const thumb = point('LeftHandThumb4').sub(point('LeftHandThumb1')).normalize()
      expect(thumb.y).toBeGreaterThan(0.93)
      mixer.stopAllAction()
    }
  }, 30000)

  it('places lateral steps and a counted turn before travelling at the requested speed', async () => {
    const prompt =
      'Take four steps to the left for 2s then turn right 90 degrees in four steps for 2s then walk forward four steps at 0.5 m/s for 3s'
    const take = (await generator)({ prompt, seconds: 7, seed: 721 })
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    const root = point('Hips')
    const feet = ['LeftFoot', 'RightFoot']
    for (let n = 0; n < 12; n++) {
      const start = n < 4 ? 0 : n < 8 ? 40 : 80
      const span = start < 80 ? 39 : 59
      const moving = (n + (start === 40 ? 1 : 0)) % 2
      mixer.setTime((start + (span * (n % 4)) / 4) / 20)
      const anchor = point(feet[1 - moving])
      const base = point(feet[moving])
      mixer.setTime((start + (span * ((n % 4) + 0.5)) / 4) / 20)
      expect(point(feet[moving]).y - base.y).toBeGreaterThan(0.05)
      expect(point(feet[1 - moving]).distanceTo(anchor)).toBeLessThan(0.005)
    }
    mixer.setTime(39 / 20)
    const side = point('Hips').sub(root)
    expect(side.x).toBeCloseTo(0.6, 3)
    expect(side.z).toBeCloseTo(0, 3)
    mixer.setTime(79 / 20)
    const turn = point('Hips').sub(root)
    expect(turn.distanceTo(side)).toBeLessThan(0.003)
    const front = new Vector3(0, 0, 1).applyQuaternion(
      scene.getObjectByName('Hips')!.getWorldQuaternion(new Quaternion())
    )
    expect(front.x).toBeLessThan(-0.999)
    mixer.setTime(139 / 20)
    const travel = point('Hips').sub(root).sub(turn)
    expect(travel.x).toBeCloseTo(-1.5, 3)
    expect(travel.z).toBeCloseTo(0, 3)
    mixer.stopAllAction()
  }, 30000)

  it('pairs an explicit footfall cadence with a two-metre walk without losing support between keys', async () => {
    const prompt = 'Walk forward two metres in four steps at 120 steps per minute, left foot first'
    const take = (await generator)({ prompt, seconds: 4, seed: 509 })
    expect(take.frames).toBe(40)
    const source = measuredRig()
    const { scene, playback } = await reopen(source, retarget(take, source))
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const position = (joint: string) => scene.getObjectByName(joint)!.getWorldPosition(new Vector3())
    const initial = position('Hips')
    const lifts: string[] = []
    let drift = 0
    for (let n = 0; n < 4; n++) {
      const moving = n % 2 ? 'Right' : 'Left'
      const support = n % 2 ? 'Left' : 'Right'
      const first = (39 * n) / 4,
        last = (39 * (n + 1)) / 4
      mixer.setTime(first / 20)
      const anch = position(support + 'ToeBase').setY(0)
      const rest = position(moving + 'Foot').y
      let lifted = false
      for (let t = Math.ceil(first * 3); t <= last * 3; t++) {
        mixer.setTime(t / 60)
        drift = Math.max(
          drift,
          position(support + 'ToeBase')
            .setY(0)
            .distanceTo(anch)
        )
        const high = position(moving + 'Foot').y - rest > 0.04
        if (high && !lifted) lifts.push(moving)
        lifted = high
      }
    }
    expect(lifts).toEqual(['Left', 'Right', 'Left', 'Right'])
    expect(drift).toBeLessThan(0.003)
    mixer.setTime(1.99)
    expect(position('Hips').sub(initial).z).toBeCloseTo(2, 3)
    expect(playback.duration).toBe(2)
    mixer.stopAllAction()
  }, 30000)

  it('checks footfall timing, stride length and travel independently of hand gestures', () => {
    expect(
      motionGoal('walk four steps forward 1.5 m, right foot first while waving twice with the left hand')
    ).toMatchObject({
      bearing: 0,
      metres: 1.5,
      steps: { count: 4, first: 'right' },
      arms: [{ action: 'wave', side: 'left', count: 2 }]
    })
    expect(motionGoal('take six steps backwards, starting with your left foot')).toMatchObject({
      bearing: Math.PI,
      steps: { count: 6, first: 'left' }
    })
    expect(planMotion('walk 4 steps at 50 cm/s for 3s', 3).goals[0].metres).toBe(1.5)
    expect(planMotion('walk 4 steps at 80 steps per minute, right foot first', 4)).toMatchObject({
      locked: true,
      total: 30,
      goals: [{ steps: { count: 4, first: 'right' } }]
    })
    expect(planMotion('walk 2 metres forward at 0.4 m/s', 4)).toMatchObject({ locked: true, total: 50 })
    expect(planMotion('walk at 120 steps per minute for 3s', 4).goals[0]).toMatchObject({
      steps: { count: 6 },
      metres: 2.25
    })
    expect(planMotion('walk forward at 0.5 m/s for 3s', 4).goals[0]).toMatchObject({ steps: { count: 4 }, metres: 1.5 })
    expect(planMotion('turn clockwise 90 degrees in four steps for 2s', 4).goals[0].steps?.first).toBe('right')
    expect(planMotion('walk four steps over 1.5 m starting with the right foot for 3s', 3).goals[0]).toMatchObject({
      steps: { count: 4, first: 'right' },
      metres: 1.5,
      bearing: 0
    })
    expect(() => planMotion('walk four steps at 60 steps per minute for 2s', 2)).toThrow(/cadence/i)
    expect(() => planMotion('take 4 steps left, right foot first for 3s', 3)).toThrow(/lead/i)
    expect(() => planMotion('walk four steps 1 m at 0.8 m/s for 3s', 3)).toThrow(/speed/i)
    expect(motionGoal('march 5 steps in place')).toMatchObject({ metres: 0, steps: { count: 5 } })
    expect(() => planMotion('walk 10 steps forward for 1s', 1)).toThrow(/time/i)
    expect(() => planMotion('walk 3 steps forward 5 m for 3s', 3)).toThrow(/shorter/i)
    expect(motionGoal('climb four steps up the stairs').steps).toBeUndefined()
    expect(motionGoal('run down three steps').steps).toBeUndefined()
    expect(motionGoal('walk forward and clap three times').steps).toBeUndefined()
  })

  it('keeps planted toes from sliding after distance and turn corrections', async () => {
    const prompt = 'walk forward 2 m for 2.5s then turn left 90 degrees for 1.5s'
    const generate = await generator
    const take = generate({ prompt, seed: 73, seconds: 4 })
    for (const face of ['Cara', 'Toby'] as const) {
      const scene = await rig(face)
      const clip = retarget(take, scene)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      const foot = (side: number) =>
        scene
          .getObjectByName(side === 0 ? 'LeftToeBase' : 'RightToeBase')!
          .getWorldPosition(new Vector3())
          .setY(0)
      const prev = [foot(0), foot(1)]
      let halfDrift = 0,
        halfWorst = 0
      let steps = 0,
        slide = 0,
        worst = 0
      for (let f = 0; f < take.frames; f++) {
        mixer.setTime(Math.max(0, f - 0.5) / take.fps)
        const mid = [foot(0), foot(1)]
        mixer.setTime(f / take.fps)
        for (let side = 0; side < 2; side++) {
          const pos = foot(side),
            idx = 4 * f + 2 * side + 1
          if (f > 0 && take.contacts[idx] && take.contacts[idx - 4]) {
            const drift = pos.distanceTo(prev[side])
            slide += drift
            const h = mid[side].distanceTo(prev[side])
            halfDrift += h
            halfWorst = Math.max(h, halfWorst)
            steps++
            worst = Math.max(worst, drift)
          }
          prev[side] = pos
        }
      }
      expect(steps).toBeGreaterThan(30)
      expect(slide / steps).toBeLessThan(0.0005)
      expect(worst).toBeLessThan(0.003)
      // Between keys the player interpolates bone rotations, not toe positions.
      expect(halfDrift / steps).toBeLessThan(0.001)
      expect(halfWorst).toBeLessThan(0.008)
      mixer.stopAllAction()
      const preview = retarget(take, scene, true)
      expect(preview.tracks.slice(1).map((t) => t.values)).toEqual(clip.tracks.slice(1).map((t) => t.values))
    }
  }, 30000)

  it('keeps measured steps relative to the last requested facing, including a sidestep and pivot', async () => {
    const prompt = 'sidestep right 75 cm for 1.5s then turn left 90 degrees for 1.5s then walk forward 1.25 m for 2s'
    const take = (await generator)({ prompt, seed: 314, seconds: 5 })
    for (const face of ['Cara', 'Toby'] as const) {
      const scene = await rig(face)
      const clip = retarget(take, scene)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      const hips = scene.getObjectByName('Hips')!
      const pose = (frame: number) => {
        mixer.setTime(frame / take.fps)
        const p = hips.getWorldPosition(new Vector3())
        const forward = new Vector3(0, 0, 1).applyQuaternion(hips.getWorldQuaternion(new Quaternion()))
        return [p.x, p.z, Math.atan2(forward.x, forward.z)]
      }
      const result = [0, 29, 30, 59, 60, 99].map(pose)
      const sway = Array.from({ length: take.frames }, (_, f) => Math.abs(pose(f)[1] - result[0][1]))
      expect(Math.max(...sway)).toBeLessThan(0.08)
      expect(result[0][2]).toBeCloseTo(0, 4)
      const targets = [
        [0, 0, 0],
        [-0.75, 0, 0],
        [-0.75, 0, 0],
        [-0.75, 0, Math.PI / 2],
        [-0.75, 0, Math.PI / 2],
        [0.5, 0, Math.PI / 2]
      ]
      for (let i = 0; i < targets.length; i++)
        for (let j = 0; j < 3; j++) expect.soft(result[i][j] - result[0][j]).toBeCloseTo(targets[i][j], 3)
      mixer.stopAllAction()
    }
  }, 30000)

  it('keeps an ordinary sidestep upright even if a candidate folds forward', async () => {
    const prompt = 'sidestep right 75 cm for 2s'
    const take = (await generator)({ prompt, seed: 77, seconds: 2 })
    // A take can score the correct displacement and still bow all the way through.
    const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.95)
    for (let f = 0; f < take.frames; f++) lean.toArray(take.rotations, (f * 22 + 3) * 4)
    const scene = await rig('Toby')
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    mixer.setTime(0.9)
    const up = scene
      .getObjectByName('Neck')!
      .getWorldPosition(new Vector3())
      .sub(scene.getObjectByName('Hips')!.getWorldPosition(new Vector3()))
      .normalize()
    expect(up.y).toBeGreaterThan(0.92)
    expect(motionGoal('sidestep right and bow').relaxed).toBeUndefined()
    mixer.stopAllAction()
  }, 30000)

  it('hits the requested shoe clearance and squat depth twice per action', async () => {
    const prompt = 'jump twice 30 cm high for 3s then squat twice 25 cm down for 4s'
    const take = (await generator)({ prompt, seed: 73, seconds: 7 })
    // Give the scorer two takes with the same raw performance and peak
    // height, differing only in the timing of the airborne shoe samples.
    const cadenceScore = (delay: number) => {
      const joints = take.joints.slice()
      for (let f = 0; f < 60; f++) {
        const t = Math.min(Math.abs(f - 15 - delay), Math.abs(f - 44 - delay)) / take.fps
        const lift = Math.max(0, 0.3 - 4.905 * t * t)
        for (const joint of [7, 8, 10, 11]) joints[(22 * f + joint) * 3 + 1] = lift + (joint < 10 ? 0.08 : 0.025)
      }
      return matchMotion(planMotion(prompt, 7).parts, { ...take, joints })
    }
    expect(cadenceScore(0)).toBeGreaterThan(cadenceScore(8) + 0.02)
    for (const face of ['Cara', 'Toby'] as const) {
      const scene = await rig(face)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(retarget(take, scene)).play()
      const shoes = scene.getObjectByName('Wolf3D_Outfit_Footwear') as SkinnedMesh
      const hips = scene.getObjectByName('Hips')!
      const toe = scene.getObjectByName('LeftToeBase')!
      const floor: number[] = [],
        heights: number[] = [],
        planted: Vector3[] = []
      const v = new Vector3()
      for (let i = 0; i < take.frames; i++) {
        mixer.setTime(i / take.fps)
        scene.updateMatrixWorld(true)
        let y = Infinity
        for (let j = 0; j < shoes.geometry.attributes.position.count; j++)
          y = Math.min(y, shoes.getVertexPosition(j, v).applyMatrix4(shoes.matrixWorld).y)
        floor.push(y)
        if (i === 79 || i === 119) {
          const knee = scene.getObjectByName('LeftLeg')!.getWorldPosition(v).z
          const ankle = scene.getObjectByName('LeftFoot')!.getWorldPosition(v).z
          expect(knee - ankle).toBeGreaterThan(0.15)
        }
        heights.push(hips.getWorldPosition(v).y)
        planted.push(toe.getWorldPosition(new Vector3()).setY(0))
      }
      // Check both flight arcs on the skinned soles, including gravity
      // one tenth of a second either side of each sampled apex.
      for (const peak of [15, 44]) {
        for (const offset of [-2, 0, 2]) {
          expect(floor[peak + offset]).toBeCloseTo(0.3 - 4.905 * (offset / take.fps) ** 2, 3)
        }
      }
      expect(floor.filter((h, i) => h > 0.02 && floor[i - 1] <= 0.02)).toHaveLength(2)
      expect.soft(Math.min(...floor)).toBeGreaterThan(-0.003)
      expect.soft(Math.max(...floor.slice(60))).toBeLessThan(0.003)
      expect.soft(Math.max(...planted.slice(60).map((p) => p.distanceTo(planted[60])))).toBeLessThan(0.005)
      expect.soft(heights[0] - Math.min(...heights.slice(60, 100))).toBeCloseTo(0.25, 2)
      expect.soft(heights[0] - Math.min(...heights.slice(100))).toBeCloseTo(0.25, 2)
      mixer.stopAllAction()
    }
  }, 30000)

  it('keeps the shoes above ground across a transition from walking to a standing jump', async () => {
    const prompt = 'walk forward 1 m for 1.5s then jump 30 cm high for 2s then turn right 90 degrees for 1.5s'
    const take = (await generator)({ prompt, seed: 31, seconds: 5 })
    const scene = await rig('Toby')
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    const shoes = scene.getObjectByName('Wolf3D_Outfit_Footwear') as SkinnedMesh
    const v = new Vector3()
    let drift = 0
    for (const start of [30, 65]) {
      const prior: Vector3[] = []
      for (let f = start; f < start + 5; f++) {
        mixer.setTime(f / take.fps)
        scene.updateMatrixWorld(true)
        let floor = Infinity
        for (let j = 0; j < shoes.geometry.attributes.position.count; j++)
          floor = Math.min(floor, shoes.getVertexPosition(j, v).applyMatrix4(shoes.matrixWorld).y)
        expect(Math.abs(floor)).toBeLessThan(0.003)
        for (const side of [0, 1]) {
          const p = scene
            .getObjectByName((side ? 'Right' : 'Left') + 'ToeBase')!
            .getWorldPosition(new Vector3())
            .setY(0)
          const index = f * 4 + side * 2 + 1
          if (prior[side] && take.contacts[index] && take.contacts[index - 4])
            drift = Math.max(drift, p.distanceTo(prior[side]))
          prior[side] = p
        }
      }
    }
    expect(drift).toBeLessThan(0.005)
    mixer.stopAllAction()
  }, 30000)

  it('grounds the scanned foot surface and bends both measured knees forwards despite lateral noise', async () => {
    const scene = measuredRig()
    const take = (await generator)({
      prompt: 'squat 25 cm down for 2s then turn left 90 degrees for 1.5s',
      seed: 73,
      seconds: 4
    })
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    const body = scene.getObjectByName('Wolf3D_Body') as SkinnedMesh
    const v = new Vector3()
    let minimum = Infinity
    for (let i = 0; i < take.frames; i++) {
      mixer.setTime(i / take.fps)
      scene.updateMatrixWorld(true)
      for (let j = 0; j < body.geometry.attributes.position.count; j++)
        minimum = Math.min(minimum, body.getVertexPosition(j, v).applyMatrix4(body.matrixWorld).y)
      if (i === 20)
        for (const side of ['Left', 'Right']) {
          const knee = scene.getObjectByName(side + 'Leg')!.getWorldPosition(v).z
          const foot = scene.getObjectByName(side + 'Foot')!.getWorldPosition(v).z
          expect.soft(knee - foot).toBeGreaterThan(0.16)
        }
    }
    expect.soft(Math.abs(minimum)).toBeLessThan(0.003)
    mixer.stopAllAction()
  }, 30000)

  it('extends and retracts the specified limbs at each counted beat on fitted and scanned rigs', async () => {
    const prompt =
      'kick forward twice with your left foot for 3s then throw three straight right punches for 3s then reach forward with your left arm for 2s'
    const take = (await generator)({ prompt, seed: 112, seconds: 8 })
    expect(take.starts).toEqual([0, 60, 120, 160])
    const scan = measuredRig()
    for (const scene of [await rig('Cara'), await rig('Toby'), scan]) {
      const clip = retarget(take, scene)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      const legs = ['Left', 'Right'].map(
        (side) =>
          point(side + 'UpLeg').distanceTo(point(side + 'Leg')) + point(side + 'Leg').distanceTo(point(side + 'Foot'))
      )
      const arms = ['Left', 'Right'].map(
        (side) =>
          point(side + 'Arm').distanceTo(point(side + 'ForeArm')) +
          point(side + 'ForeArm').distanceTo(point(side + 'Hand'))
      )
      const finger = scene.getObjectByName('RightHandIndex2')!
      const open = finger.quaternion.clone()
      const peaks: number[] = []
      let extended = false,
        supportDrift = 0,
        guardReach = 0
      mixer.setTime(0)
      const planted = point('RightToeBase').setY(0)
      for (let f = 0; f < take.frames; f++) {
        mixer.setTime(f / take.fps)
        const kick = f < 60,
          punch = f >= 60 && f < 120
        const side = punch ? 'Right' : 'Left'
        const joint = point(side + (kick ? 'UpLeg' : 'Arm'))
        const end = point(side + (kick ? 'Foot' : 'Hand'))
        const forward = (end.z - joint.z) / (kick ? legs[0] : arms[punch ? 1 : 0])
        if (f === 70) {
          expect(finger.quaternion.angleTo(open)).toBeGreaterThan(1.2)
          // The opposing thumb should finish across the curled fingers.
          if (scene !== scan) {
            const gap = point('RightHandThumb4').distanceTo(point('RightHandIndex3'))
            expect(gap).toBeLessThan(0.04)
          }
        }
        if (f === 140) {
          expect(finger.quaternion.angleTo(open)).toBeLessThan(0.001)
          expect(forward).toBeGreaterThan(0.9)
        }
        if (kick) supportDrift = Math.max(supportDrift, point('RightToeBase').setY(0).distanceTo(planted))
        if (punch) guardReach = Math.max(guardReach, (point('LeftHand').z - point('LeftArm').z) / arms[0])
        if (forward > 0.86 && !extended) {
          peaks.push(f)
          extended = true
        }
        if (forward < 0.55) extended = false
      }
      expect(peaks).toHaveLength(6)
      for (const [i, frame] of [14, 43, 70, 89, 108, 130].entries())
        expect(Math.abs(frame - peaks[i])).toBeLessThanOrEqual(2)
      expect.soft(supportDrift).toBeLessThan(0.005)
      expect.soft(guardReach).toBeLessThan(0.7)
      expect.soft(clip.tracks.some((t) => t.name === 'RightHandIndex2.quaternion')).toBe(true)
      mixer.stopAllAction()
    }
  }, 30000)

  it('alternates arms and legs in the requested order and matches measured extension on each beat', async () => {
    const prompt =
      'First throw four alternating punches starting with the left hand for four seconds, next do two alternating front kicks starting with the right foot for three seconds.'
    const take = (await generator)({ prompt, seed: 84, seconds: 7, precise: true })
    expect(take.starts).toEqual([0, 80, 140])
    // Keep confidence, travel and energy the same while reversing which
    // arm extends first. The take matching the requested side should win.
    const match = (swapped: boolean) => {
      const joints = take.joints.slice()
      const rotations = take.rotations.slice()
      for (let f = 0; f < 80; f++) {
        rotations.set([0, 0, 0, 1], f * 88)
        for (const side of [0, 1]) {
          const hit = (side === 0 ? [10, 49] : [30, 69]).some((peak) => Math.abs(f - peak) <= 2)
          const start = (22 * f + 16 + side) * 3
          const z = hit !== swapped ? 0.29 : 0.1
          const y = -Math.sqrt(0.09 - z * z)
          joints.set([joints[start], joints[start + 1] + y, joints[start + 2] + z], start + 6)
          joints.set([joints[start], joints[start + 1], joints[start + 2] + 2 * z], start + 12)
        }
      }
      return matchMotion(planMotion(prompt, 7).parts, { ...take, joints, rotations })
    }
    expect(match(false)).toBeGreaterThan(match(true) + 0.04)
    const scene = measuredRig()
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    for (const [i, frame] of [10, 30, 49, 69, 95, 124].entries()) {
      mixer.setTime(frame / take.fps)
      for (const side of ['Left', 'Right']) {
        const [root, middle, tip] = (i < 4 ? ['Arm', 'ForeArm', 'Hand'] : ['UpLeg', 'Leg', 'Foot']).map((j) =>
          point(side + j)
        )
        const forward = (tip.z - root.z) / (root.distanceTo(middle) + middle.distanceTo(tip))
        if (side === ['Left', 'Right', 'Left', 'Right', 'Right', 'Left'][i]) expect(forward).toBeGreaterThan(0.86)
        else expect(forward).toBeLessThan(0.68)
      }
    }
    mixer.stopAllAction()
  }, 30000)

  it('transitions from walking into two measured squats without an extra hip dip', async () => {
    const prompt =
      'Walk forward 1.5 m while waving twice with the left hand and punching three times with the right hand for 4s then squat twice 20 cm down while reaching forward three times with the left arm for 3s'
    const take = (await generator)({ prompt, seed: 42, seconds: 7 })
    const scene = measuredRig()
    const hips = scene.getObjectByName('Hips')!
    const standing = hips.getWorldPosition(new Vector3()).y
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    const join = take.starts[1]
    const drops = Array.from({ length: take.frames }, (_, f) => {
      mixer.setTime(f / take.fps)
      return standing - hips.getWorldPosition(new Vector3()).y
    })
    mixer.stopAllAction()
    // Seed 42 used to drop the pelvis 228 mm one frame into the new
    // action, then rebound before the first commanded squat.
    expect(Math.max(...drops.slice(join - 5, join + 5))).toBeLessThan(0.1)
    const crossings = drops.filter((d, f) => f >= join - 5 && d > 0.15 && drops[f - 1] <= 0.15)
    expect(crossings).toHaveLength(2)
    for (const apex of [join + 15, join + 44]) expect(drops[apex]).toBeCloseTo(0.2, 2)
  }, 30000)

  it('animates two points, a V sign, a thumb, a fist and open palms through GLB playback', async () => {
    const prompt =
      'Walk forward 1 m while pointing forward twice with the right hand and showing a peace sign with the left hand for 3s then stand still and give a right thumbs up while making a left fist for 2s then show both open palms for 2s'
    const take = (await generator)({ prompt, seconds: 7, seed: 481 })
    expect(take.starts).toEqual([0, 60, 100, 140])
    const scan = measuredRig()
    for (const source of [await rig('Cara'), await rig('Toby'), scan]) {
      const clip = retarget(take, source)
      const fingers = clip.tracks.filter((t) => /Hand(Thumb|Index|Middle|Ring|Pinky)\d\.quaternion/.test(t.name))
      expect(fingers).toHaveLength(30)
      const preview = retarget(take, source, true)
      for (const track of fingers)
        expect(preview.tracks.find((t) => t.name === track.name)!.values).toEqual(track.values)
      const { scene, playback } = source === scan ? await reopen(source, clip) : { scene: source, playback: clip }
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(playback).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      const digit = (side: string, name: string) => {
        const [a, b, c, d] = [1, 2, 3, 4].map((n) => point(side + 'Hand' + name + n))
        const ray = d.clone().sub(a)
        const length = a.distanceTo(b) + b.distanceTo(c) + c.distanceTo(d)
        return { extension: ray.length() / length, direction: ray.normalize(), tip: d }
      }
      const names = ['Index', 'Middle', 'Ring', 'Pinky']
      const left = scene.getObjectByName('LeftHandRing2')!
      const rest = left.quaternion.clone()
      const peaks: number[] = []
      let out = false
      for (let f = 0; f < 60; f++) {
        mixer.setTime(f / 20)
        const index = digit('Right', 'Index')
        const middle = digit('Right', 'Middle')
        if (!out && index.direction.z > 0.9 && middle.extension < 0.65) {
          peaks.push(f)
          out = true
        }
        if (middle.extension > 0.85) out = false
        if (f === 15 || f === 44) {
          expect(index.extension).toBeGreaterThan(0.97)
          const first = digit('Left', 'Index'),
            second = digit('Left', 'Middle')
          expect(Math.min(first.direction.y, second.direction.y)).toBeGreaterThan(0.92)
          expect(first.direction.angleTo(second.direction)).toBeGreaterThan(0.35)
          expect(first.tip.distanceTo(second.tip)).toBeGreaterThan(0.04)
          expect(digit('Left', 'Ring').extension).toBeLessThan(0.65)
          expect(digit('Left', 'Pinky').extension).toBeLessThan(0.65)
        }
      }
      expect(peaks).toHaveLength(2)
      expect(peaks[0]).toBeLessThan(30)
      expect(peaks[1]).toBeGreaterThanOrEqual(30)
      // Confirm a visible shape change relative to the wrist, independent
      // of the arm swing. The synthetic scan fixture only has markers.
      const body = scene.getObjectByName('Wolf3D_Body') as SkinnedMesh
      const tips: number[] = []
      if (source !== scan) {
        const { skinIndex, skinWeight } = body.geometry.attributes
        for (let i = 0; i < skinIndex.count; i++) {
          const bone = body.skeleton.bones[skinIndex.getX(i)]
          if (skinWeight.getX(i) > 0.25 && /^LeftHand(Index|Middle|Ring|Pinky)3$/.test(bone.name)) tips.push(i)
        }
        expect(tips.length).toBeGreaterThan(10)
      }
      const vertices = () => {
        scene.updateMatrixWorld(true)
        const wrist = scene.getObjectByName('LeftHand')!
        return tips.map((i) =>
          wrist.worldToLocal(body.getVertexPosition(i, new Vector3()).applyMatrix4(body.matrixWorld))
        )
      }
      mixer.setTime(4)
      const closed = vertices()
      const thumb = digit('Right', 'Thumb')
      expect(thumb.direction.y).toBeGreaterThan(0.9)
      expect(thumb.extension).toBeGreaterThan(0.95)
      for (const name of names) {
        expect(digit('Left', name).extension).toBeLessThan(0.65)
        expect(digit('Right', name).extension).toBeLessThan(0.65)
      }
      mixer.setTime(6)
      const moved = vertices().filter((v, i) => v.distanceTo(closed[i]) > 0.01)
      expect(moved.length).toBeGreaterThanOrEqual(0.9 * tips.length)
      for (const side of ['Left', 'Right']) {
        for (const name of names) expect(digit(side, name).direction.y).toBeGreaterThan(0.94)
        expect(digit(side, 'Index').tip.distanceTo(digit(side, 'Pinky').tip)).toBeGreaterThan(0.08)
      }
      mixer.setTime(139 / 20)
      expect(left.quaternion.angleTo(rest)).toBeLessThan(0.001)
      mixer.stopAllAction()
    }
  }, 30000)

  it('separates pointing directions from hand choice, counts and timing', () => {
    const { goals } = planMotion(
      'Point left with the right index finger twice during the first half and make a right V sign in the last 2s for 4s',
      4
    )
    expect(goals[0].arms).toMatchObject([
      { action: 'point', side: 'right', direction: 'left', count: 2, window: { edge: 'first' } },
      { action: 'peace', side: 'right', count: 1, window: { edge: 'last', seconds: 2 } }
    ])
    expect(motionGoal('give two thumbs-up with your left hand').arms).toMatchObject([
      { action: 'thumbsUp', side: 'left', count: 2 }
    ])
    expect(motionGoal('clench both fists').arms).toHaveLength(2)
    expect(motionGoal('open both palms twice').arms).toMatchObject([
      { action: 'open', side: 'left', count: 2 },
      { action: 'open', side: 'right', count: 2 }
    ])
    expect(motionGoal('point up twice with the left hand and once with the right').arms).toMatchObject([
      { action: 'point', side: 'left', direction: 'up', count: 2 },
      { action: 'point', side: 'right', direction: 'up', count: 1 }
    ])
    expect(motionGoal('open a door with the left hand').arms).toBeUndefined()
    expect(motionGoal('give a thumbs down').arms?.[0]).toMatchObject({ action: 'thumbsDown', side: 'right' })
    expect(motionGoal('walk to a point on the left').arms).toBeUndefined()
    expect(motionGoal('do not raise the right fist').arms).toBeUndefined()
    expect(motionGoal('punch twice with the right fist').strike?.count).toBe(2)
    expect(motionGoal('point with a sword').arms).toBeUndefined()
  })

  it('points across the body, then turns the thumb down without interrupting the other hand', async () => {
    const prompt =
      'Stand still and point left with the right index finger twice during the first half and give a right thumbs down in the second half while pointing up with the left hand for 4s'
    const take = (await generator)({ prompt, seconds: 4, seed: 20 })
    const scene = measuredRig()
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    const direction = (name: string) => {
      const p = (n: number) => scene.getObjectByName(name + n)!.getWorldPosition(new Vector3())
      return p(4).sub(p(1)).normalize()
    }
    for (const frame of [10, 29, 60]) {
      mixer.setTime(frame / 20)
      if (frame < 40) expect(direction('RightHandIndex').x).toBeGreaterThan(0.94)
      else expect(direction('RightHandThumb').y).toBeLessThan(-0.9)
      expect(direction('LeftHandIndex').y).toBeGreaterThan(0.94)
    }
    mixer.stopAllAction()
  }, 30000)

  it('keeps independent wave, jab and reach counts during a walk and measured squats', async () => {
    const prompt =
      'Walk forward 1.5 m while waving twice with the left hand and punching three times with the right hand for 4s then squat twice 20 cm down while reaching forward three times with the left arm for 3s'
    const take = (await generator)({ prompt, seed: 183, seconds: 7 })
    expect(take.starts).toEqual([0, 80, 140])
    const scan = measuredRig()
    for (const scene of [await rig('Cara'), await rig('Toby'), scan]) {
      const clip = retarget(take, scene)
      if (scene === scan) {
        // Noise from the underlying walk should not twist a guarded wrist
        // through a large angle when the elbow and wrist are constrained.
        const joints = take.joints.slice()
        const elbow = 3 * (25 * 22 + 19)
        joints.set([joints[elbow] + 0.2, joints[elbow + 1] - 0.12, joints[elbow + 2] - 0.1], elbow + 6)
        const noisy = retarget({ ...take, joints }, scene)
        for (const [i, track] of clip.tracks.entries()) {
          if (!/^Right(ForeArm|Hand)\.quaternion$/.test(track.name)) continue
          const q = new Quaternion().fromArray(track.values, 25 * 4)
          expect(q.angleTo(new Quaternion().fromArray(noisy.tracks[i].values, 25 * 4))).toBeLessThan(0.005)
        }
      }
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      const finger = (side: string) => scene.getObjectByName(side + 'HandIndex2')!.quaternion
      const open = finger('Left').clone()
      const rightOpen = finger('Right').clone()
      const origin = point('Hips')
      const punches: number[] = [],
        reaches: number[] = [],
        waves: number[] = [],
        squats: number[] = []
      let raised = false,
        hit = false,
        down = false,
        closed = false
      let lateral = 0,
        travel = 0,
        slide = 0
      for (let f = 0; f < take.frames; f++) {
        mixer.setTime(f / take.fps)
        const walk = f < 80
        const side = walk ? 'Right' : 'Left'
        const a = point(side + 'Arm'),
          b = point(side + 'ForeArm'),
          c = point(side + 'Hand')
        const forward = (c.z - a.z) / (a.distanceTo(b) + b.distanceTo(c))
        if (!hit && forward > 0.86) (walk ? punches : reaches).push(f)
        if (forward > 0.86) hit = true
        if (forward < 0.55) hit = false
        if (walk) {
          lateral = Math.max(lateral, Math.abs(point('Hips').x - origin.x))
          travel = point('Hips').z - origin.z
          if (f > 5 && f < 74) {
            const wrist = point('LeftHand'),
              swing = point('LeftHandMiddle1').sub(wrist).normalize().x
            if (!raised && swing < -0.235) {
              waves.push(f)
              raised = true
            }
            if (swing > 0.235) raised = false
            if (
              finger('Left').angleTo(open) < 0.001 &&
              finger('Right').angleTo(rightOpen) > 1.2 &&
              wrist.y > point('LeftArm').y + 0.13
            )
              closed = true
          }
        } else {
          slide = Math.max(slide, Math.abs(point('Hips').z - origin.z - travel))
          const drop = origin.y - point('Hips').y
          if (drop > 0.17 && !down) {
            squats.push(f)
            down = true
          }
          if (drop < 0.07) down = false
        }
      }
      for (const [events, expected] of [
        [punches, [12, 40, 65]],
        [reaches, [85, 105, 124]],
        [waves, [9, 43]],
        [squats, [92, 121]]
      ])
        for (const [i, f] of expected.entries()) expect(Math.abs(events[i] - f)).toBeLessThanOrEqual(2)
      expect.soft([punches.length, reaches.length, waves.length, squats.length]).toEqual([3, 3, 2, 2])
      expect.soft(closed).toBe(true)
      expect.soft(travel).toBeCloseTo(1.5, 3)
      expect.soft(lateral).toBeLessThan(0.08)
      expect.soft(slide).toBeLessThan(0.13)
      mixer.stopAllAction()
    }
  }, 30000)

  it('schedules different actions for a single hand within a measured sidestep', async () => {
    const prompt =
      'Sidestep right 75 cm for four seconds while raising the left hand twice in the first half and punching twice with the left hand in the second half'
    const take = (await generator)({ prompt, seed: 654, seconds: 4 })
    expect(take.starts).toEqual([0, 80])
    const candidate = (delay: number) => {
      const joints = take.joints.slice(),
        rotations = take.rotations.slice()
      for (let f = 0; f < 80; f++) {
        rotations.set([0, 0, 0, 1], 88 * f)
        const t = (f + delay) % 80
        const start = (f * 22 + 16) * 3
        const offset =
          t < 40
            ? Math.abs((t % 20) - 10) <= 4
              ? [0.12, 0.53, 0.05]
              : [0.12, -0.52, 0.05]
            : Math.abs((t % 20) - 10) <= 2
              ? [-0.04, 0, 0.55]
              : [-0.08, 0, 0.19]
        const bend = Math.sqrt(0.09 - offset.reduce((sum, v) => sum + v * v, 0) / 4)
        for (let axis = 0; axis < 3; axis++) {
          joints[start + 6 + axis] = joints[start + axis] + offset[axis] / 2 + (axis === 0 ? bend : 0)
          joints[start + 12 + axis] = joints[start + axis] + offset[axis]
        }
      }
      return matchMotion([prompt], { ...take, joints, rotations })
    }
    expect.soft(candidate(0)).toBeGreaterThan(candidate(40) + 0.04)
    for (const scene of [await rig('Cara'), measuredRig()]) {
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(retarget(take, scene)).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      const finger = scene.getObjectByName('LeftHandIndex2')!
      const rest = finger.quaternion.clone()
      mixer.setTime(0)
      const start = point('Hips')
      const wrist = scene.getObjectByName('LeftHand')!
      const previous = wrist.quaternion.clone()
      let maxTwist = 0
      const lifts: number[] = [],
        punches: number[] = []
      let up = false,
        out = false
      for (let f = 0; f < take.frames; f++) {
        mixer.setTime(f / take.fps)
        if (f < 40) maxTwist = Math.max(maxTwist, wrist.quaternion.angleTo(previous))
        previous.copy(wrist.quaternion)
        const a = point('LeftArm'),
          b = point('LeftForeArm'),
          c = point('LeftHand')
        const length = a.distanceTo(b) + b.distanceTo(c)
        const y = (c.y - a.y) / length,
          z = (c.z - a.z) / length
        if (!up && y > 0.86) {
          lifts.push(f)
          up = true
        }
        if (y < 0.4) up = false
        if (!out && z > 0.86 && finger.quaternion.angleTo(rest) > 1.2) {
          punches.push(f)
          out = true
        }
        if (z < 0.55) out = false
      }
      expect(finger.quaternion.angleTo(rest)).toBeLessThan(0.001)
      expect.soft(maxTwist).toBeLessThan(1.25)
      expect.soft(lifts).toHaveLength(2)
      expect.soft(punches).toHaveLength(2)
      expect.soft(lifts.every((f) => f < 40) && punches.every((f) => f >= 40)).toBe(true)
      expect.soft(point('Hips').x - start.x).toBeCloseTo(-0.75, 3)
      mixer.stopAllAction()
    }
  }, 30000)

  it('holds planted feet while different hands work to independent rhythms', async () => {
    const prompt =
      'Stand still with both feet planted while punching twice with the right hand and waving three times with the left hand for 4s'
    const take = (await generator)({ prompt, seconds: 4, seed: 229, precise: true })
    expect.soft(take.waves).toEqual(['left'])
    for (const scene of [await rig('Toby'), measuredRig()]) {
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(retarget(take, scene)).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      const planted = ['LeftToeBase', 'RightToeBase']
      mixer.setTime(0)
      const anchors = planted.map(point)
      let drift = 0,
        waves = 0,
        punches = 0,
        hit = false,
        out = false
      for (let f = 0; f < take.frames; f++) {
        mixer.setTime(f / take.fps)
        for (const [i, label] of planted.entries()) drift = Math.max(drift, point(label).distanceTo(anchors[i]))
        const wrist = point('LeftHand')
        const swing = point('LeftHandMiddle1').sub(wrist).normalize().x
        if (f >= 6 && f <= 73) {
          if (!out && swing < -0.235) {
            waves++
            out = true
          }
          if (swing > 0.235) out = false
        }
        const a = point('RightArm'),
          b = point('RightForeArm'),
          c = point('RightHand')
        const z = (c.z - a.z) / (a.distanceTo(b) + b.distanceTo(c))
        if (z > 0.86 && !hit) {
          punches++
          hit = true
        }
        if (z < 0.55) hit = false
      }
      expect.soft([waves, punches]).toEqual([3, 2])
      expect.soft(drift).toBeLessThan(0.003)
      mixer.stopAllAction()
    }
  }, 30000)

  it('reserves compatible per-hand intervals and flags conflicting or infeasible gestures', () => {
    const { goals } = planMotion(
      'Punch twice with the right hand in the first 2s while waving three times with the left hand in the last two seconds for 4s',
      4
    )
    expect(goals[0].arms).toMatchObject([
      { action: 'punch', side: 'right', count: 2 },
      { action: 'wave', side: 'left', count: 3 }
    ])
    expect(() => planMotion('Wave twice with the right hand while jabbing with the right hand', 3)).toThrow(
      /right hand/
    )
    expect(() => planMotion('Reach forward three times with the left arm during the last 0.5s', 4)).toThrow(/more time/)
    expect(() => planMotion('Wave with the left hand in the first 5s for 4s', 4)).toThrow(/longer/)
    expect(() => planMotion('Raise the left hand and wave twice with the left hand', 4)).not.toThrow()
    expect(motionGoal('Wave twice with your left hand and three times with your right').arms).toMatchObject([
      { side: 'left', count: 2, action: 'wave' },
      { side: 'right', count: 3, action: 'wave' }
    ])
    expect(motionGoal('wave left while holding a flag in the right hand').arms).toBeUndefined()
  })

  it('understands ordered and timed phrases while leaving object and sideways actions to the model', () => {
    const line = 'After walking forward two meters for two seconds, turn left ninety degrees for one and a half seconds'
    expect(planMotion(line, 4)).toMatchObject({ ticks: [20, 15], goals: [{ metres: 2 }, { turn: Math.PI / 2 }] })
    expect(instructions('wave after bowing')).toEqual(['bowing', 'wave'])
    expect(instructions('First walk, next clap, finally bow')).toEqual(['walk', 'clap', 'bow'])
    expect(instructions('walk and wave')).toEqual(['walk and wave'])
    expect(motionGoal('throw 2 left jabs').strike).toMatchObject({ action: 'punch', side: 'left', count: 2 })
    expect(motionGoal('throw three quick right punches').strike?.count).toBe(3)
    expect(motionGoal('kick forward twice with the right leg').strike?.side).toBe('right')
    expect(motionGoal('four alternating jabs, starting with the right hand').strike?.side).toBe('right')
    expect(motionGoal('punch the bag with the left hand repeatedly').strike).toBeUndefined()
    expect(motionGoal('kick with the left hand').strike).toBeUndefined()
    expect(motionGoal('do a roundhouse kick with the right foot').strike).toBeUndefined()
    expect(motionGoal('kick the ball with the left foot').strike).toBeUndefined()
    expect(motionGoal('reach up with the left hand').strike).toBeUndefined()
    expect(motionGoal('throw 8 right punches').strike).toBeUndefined()
    expect(() => planMotion('kick with the left foot three times for 1s', 5)).toThrow(/each kick/)
  })

  it('keeps free-form acrobatics with the model and checks time for measured actions', () => {
    expect(motionGoal('squat 3 times').vertical).toEqual({ action: 'squat', count: 3, metres: 0.3 })
    expect(motionGoal('jump straight up 1 foot').vertical?.metres).toBeCloseTo(0.3048)
    expect(motionGoal('do three jumping jacks').vertical).toBeUndefined()
    expect(motionGoal('jump forward 50 cm').vertical).toBeUndefined()
    expect(motionGoal('jump over a box twice').vertical).toBeUndefined()
    expect(motionGoal('do a one-legged squat twice').vertical).toBeUndefined()
    expect(motionGoal('walk diagonally back and to the left 2 m').bearing).toBeCloseTo((3 * Math.PI) / 4)
    expect(motionGoal('walk forward while turning left 90°').metres).toBeUndefined()
    expect(() => planMotion('jump twice 30 cm high for 1s', 6)).toThrow(/more time/)
  })

  it('distinguishes gesture sides and repetitions from simultaneous movement', () => {
    const line = 'step left 1 m and wave twice with the right hand'
    expect(waveHand(line, new Float32Array(), 0, 0)).toBe('right')
    expect(motionGoal(line)).toMatchObject({ metres: 1, bearing: Math.PI / 2, waves: 2 })
    expect(motionGoal('walk 2 m while raising the left hand')).toMatchObject({ metres: 2, bearing: 0, raise: 'left' })
    expect(motionGoal('raise both hands above the head').raise).toBe('both')
    expect(motionGoal('walk forward while raising both arms').raise).toBe('both')
    expect(motionGoal('turn left 90° and wave with the right hand').turn).toBeCloseTo(Math.PI / 2)
    expect(motionGoal('turn the right arm by 90°').turn).toBeUndefined()
    expect(motionGoal('clap overhead twice').overhead).toBe(true)
    expect(motionGoal('clap 12 times').claps).toBeUndefined()
    expect(motionGoal('do 4 claps').claps).toBe(4)
    expect(motionGoal('clap your hands once').claps).toBe(1)
    expect(motionGoal('dance without clapping').claps).toBeUndefined()
    expect(motionGoal('lift the right leg, arms out to the side').raise).toBeUndefined()
  })

  it('performs three palm contacts, raises the right hand and waves twice with the left on the fitted rigs', async () => {
    const generate = await generator
    const prompt =
      'clap three times for 2s then raise the right hand overhead for 2s then wave twice with the left hand for 2s'
    const take = generate({ prompt, seed: 42, seconds: 6 })
    expect(take.starts).toEqual([0, 40, 80, 120])
    for (const face of ['Cara', 'Toby'] as const) {
      const scene = await rig(face)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(retarget(take, scene)).play()
      const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
      let claps = 0,
        waves = 0,
        open = true,
        out = true
      for (let f = 0; f < take.frames; f++) {
        mixer.setTime(f / take.fps)
        if (f < 40) {
          const gap = point('LeftHandMiddle1').distanceTo(point('RightHandMiddle1'))
          if (open && gap < 0.07) {
            claps++
            open = false
          }
          if (gap > 0.2) open = true
        } else if (f === 60) {
          expect.soft(point('RightHand').y).toBeGreaterThan(point('Head').y + 0.16)
          expect.soft(point('LeftHand').y).toBeLessThan(point('Head').y)
        } else if (f >= 86 && f <= 113) {
          const across = point('LeftArm').sub(point('RightArm')).normalize()
          const x = point('LeftHandMiddle1').sub(point('LeftHand')).normalize().dot(across)
          if (out && x > 0.23) {
            waves++
            out = false
          }
          if (x < -0.23) out = true
        }
      }
      expect.soft(claps).toBe(3)
      expect.soft(waves).toBe(2)
      mixer.stopAllAction()
    }
  }, 30000)
})

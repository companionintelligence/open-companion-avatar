import { readFileSync } from 'node:fs'
import { AnimationMixer, Quaternion, Texture, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { assemble } from './assemble'
import { changeFace, start } from './design'
import { humanMotion, maxMotionBytes } from './humanMotion'
import { retarget } from './retarget'
import { features, packed, pose, npy } from './humanMotion.fixture'

const up = new Vector3(0, 1, 0)

async function avatar(face: 'Cara' | 'Toby') {
  const {
    gltf: { scene },
  } = await assemble(changeFace(start, face), async (loader, path) => {
    loader.register(() => ({
      name: 'EXT_texture_webp',
      loadTexture: () => Promise.resolve(new Texture()),
    }))
    return loader.parseAsync(
      Uint8Array.from(readFileSync(new URL('../../../../..' + path, import.meta.url))).buffer,
      '',
    )
  })

  return scene
}

describe('numeric HumanML3D and MDM takes', () => {
  it('recovers unnormalized new_joint_vecs using the arriving frame heading and absolute joint heights', () => {
    // A negative quarter turn transforms local +Z to world -X and +X to +Z.
    // The last velocity points beyond the end of the clip and must not be applied.
    const rows = [
      features(0, Math.PI / 4, 0, 0.05),
      features(0.25, 0, 0.03),
      features(0.5, -Math.PI / 4, 0, 0.07),
      features(1, 0, 0.4),
    ]
    const expected = [pose(), pose(0.25), pose(0.5), pose(1)]
    for (const j of expected[1]) j.applyAxisAngle(up, -Math.PI / 2).add(new Vector3(-0.05, 0, 0))
    for (const j of expected[2]) j.applyAxisAngle(up, -Math.PI / 2).add(new Vector3(-0.05, 0, 0.03))
    for (const j of expected[3]) j.add(new Vector3(-0.05, 0, 0.1))
    const reference = humanMotion(npy(expected))
    for (const dtype of ['<f4', '>f4', '<f8', '>f8']) {
      const result = humanMotion(packed(rows, dtype))
      expect(result.source).toBe('HumanML3D')
      expect(result.fps).toBe(20)
      expect(result.frames).toBe(4)
      result.joints.forEach((v, i) => expect(v).toBeCloseTo(reference.joints[i], 5))
      expect(result.contacts).toEqual(reference.contacts)
    }
  })

  it('keeps the 30-second limit and rejects malformed or padded vectors and nonfinite auxiliary channels', () => {
    const row = features(0)
    const rows = [row, row]
    expect(humanMotion(packed(Array(600).fill(row), '<f8')).frames).toBe(600)
    for (const shape of [
      '1, 526',
      '263, 2',
      '2, 263, 1',
      '2, 263, 0',
      '2, 263,,',
      '2, 262',
      '2, 264',
    ])
      expect(() => humanMotion(packed(rows, '<f4', shape))).toThrow()
    for (const invalid of [
      packed([row]),
      packed(Array(601).fill(row)),
      packed([row, Array(263).fill(0)]),
      packed(rows).slice(0, -4),
    ])
      expect(() => humanMotion(invalid)).toThrow()
    for (const i of [0, 4, 66, 91, 253, 262]) {
      const corrupt = [...row]
      corrupt[i] = NaN
      expect(() => humanMotion(packed([row, corrupt]))).toThrow()
    }
    expect(() => humanMotion(packed([features(0, 0, 3), row]))).toThrow()
  })

  it('reads both layouts, byte orders and float widths with the same 20 Hz timing and handedness', () => {
    const poses = [pose(), pose(0.5), pose(1)]
    const take = humanMotion(npy(poses))
    expect(take.starts).toEqual([0, 3])
    expect(take.source).toBe('HumanML3D')
    expect(take.fps).toBe(20)
    expect(take.joints).toEqual(Float32Array.from(poses.flat().flatMap((p) => p.toArray())))
    expect(humanMotion(npy(poses, true, '>f8', 2))).toEqual({ ...take, source: 'MDM' })
    expect(humanMotion(npy(poses, true, '<f4', 3))).toEqual({ ...take, source: 'MDM' })
    expect(humanMotion(npy(poses, false, '<f8'))).toEqual(take)
    expect(
      humanMotion(
        npy(
          Array.from({ length: 600 }, () => pose()),
          true,
          '<f8',
        ),
      ).frames,
    ).toBe(600)
  })

  it('recovers a turn through 180 degrees, forward lean and upper-body twist', () => {
    const poses = Array.from({ length: 19 }, (_, i) => {
      const body = pose()
      const turn = Math.PI * (0.9 + i / 90)
      const bend = new Quaternion()
        .setFromAxisAngle(up, 0.35)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.3))
      for (const j of [6, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21])
        body[j].sub(body[3]).applyQuaternion(bend).add(body[3])
      return body.map((p) => p.applyAxisAngle(up, turn))
    })
    const { rotations } = humanMotion(npy(poses))
    const read = (f: number, i: number) => new Quaternion().fromArray(rotations, 4 * (f * 22 + i))
    for (let f = 0; f < poses.length; f++) {
      const root = read(f, 0)
      expect(
        root.angleTo(new Quaternion().setFromAxisAngle(up, Math.PI * (0.9 + f / 90))),
      ).toBeLessThan(0.001)
      if (f) expect(root.dot(read(f - 1, 0))).toBeGreaterThan(0.99)
      const torso = root.multiply(read(f, 3)).multiply(read(f, 6)).multiply(read(f, 9))
      const frame = poses[f]
      expect(
        up.clone().applyQuaternion(torso).angleTo(frame[12].clone().sub(frame[9])),
      ).toBeLessThan(0.001)
      expect(
        new Vector3(1, 0, 0).applyQuaternion(torso).angleTo(frame[16].clone().sub(frame[17])),
      ).toBeLessThan(0.001)
    }
  })

  it('distinguishes toe support, airborne holds and a sliding foot', () => {
    const poses = Array.from({ length: 5 }, (_, i) => {
      const p = pose()
      p[7].y += 0.11
      p[8].x += 0.03 * i
      p[11].x += 0.03 * i
      return p
    })
    expect([...humanMotion(npy(poses)).contacts.slice(8, 12)]).toEqual([0, 1, 0, 0])
    for (const frame of poses.slice(2)) for (const p of frame) p.y += 0.25
    const take = humanMotion(npy(poses))
    expect([...take.contacts.slice(-4)]).toEqual([0, 0, 0, 0])
  })

  it('rejects pickles, truncated features, axes, malformed headers, trailing bytes and unsupported sizes', () => {
    const poses = [pose(), pose()]
    const invalid = [
      "{'descr': '|O', 'fortran_order': False, 'shape': (), }",
      "{'descr': '<f4', 'fortran_order': False, 'shape': (2, 263), }",
      "{'descr': '<f4', 'fortran_order': False, 'shape': (2, 21, 3), }",
      "{'descr': '<f4', 'fortran_order': True, 'shape': (2, 22, 3), }",
      "{'descr': '<f4', 'fortran_order': False, 'shape': (2, 22, 3), 'descr': '|O', }",
      "{'descr': '<f4', 'fortran_order': False, 'shape': (2, 22, 3), } # extra",
      "{'descr': '<f4', 'fortran_order': False, 'shape': (999999999, 22, 3), }",
    ]
    for (const header of invalid)
      expect(() => humanMotion(npy(poses, false, '<f4', 1, header))).toThrow()
    for (const data of [
      new ArrayBuffer(2),
      new ArrayBuffer(maxMotionBytes + 1),
      npy(poses, false, '<i4'),
      npy(poses, false, '<f4', 4),
      npy([pose()]),
      npy(Array(601).fill(pose())),
      npy(poses).slice(0, -1),
      npy(poses).slice(0, 14),
      new Uint8Array([...new Uint8Array(npy(poses)), 0]).buffer,
    ])
      expect(() => humanMotion(data)).toThrow()
  })

  it('rejects non-finite data, zero padding, impossible scale and teleporting poses', () => {
    const bad = pose()
    bad[21].z = NaN
    for (const frame of [
      bad,
      pose().map((p) => p.setScalar(0)),
      pose().map((p) => p.multiplyScalar(100)),
      pose().map((p) => p.setX(p.x + 2)),
    ])
      expect(() => humanMotion(npy([pose(), frame]))).toThrow()
  })

  it('plays both rigs with the captured left wrist raised and both feet planted', async () => {
    const take = humanMotion(
      npy(
        Array.from({ length: 21 }, (_, i) => pose(i / 20)),
        true,
      ),
    )
    for (const face of ['Cara', 'Toby'] as const) {
      const scene = await avatar(face)
      const clip = retarget(take, scene)
      expect(clip.name).toBe('MDM motion')
      expect(clip.duration).toBe(1.05)
      expect(clip.validate()).toBe(true)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      const point = (joint: string) => scene.getObjectByName(joint)!.getWorldPosition(new Vector3())
      const at = (t: number) => {
        mixer.setTime(t)
        return ['LeftHand', 'RightHand', 'LeftToeBase', 'RightToeBase'].map(point)
      }
      const first = at(0)
      const last = at(1)
      expect(last[0].y - first[0].y).toBeGreaterThan(0.35)
      for (const i of [1, 2, 3]) expect(last[i].distanceTo(first[i])).toBeLessThan(0.003)
    }
  })

  it('locks the supporting toe during travel and keeps the free foot clear', async () => {
    const poses = Array.from({ length: 21 }, (_, f) => {
      const body = pose()
      const travel = (0.13 * f) / 20
      for (const p of body) p.z += travel
      const lift = 0.1 * Math.sin((Math.PI * f) / 20)
      for (const i of [7, 10]) body[i].z -= travel
      for (const i of [8, 11]) {
        body[i].z += travel
        body[i].y += lift
      }
      // Keep the thigh and shin at 43 cm throughout. Merely shortening a
      // leg in XYZ would not raise a fixed-length skeleton when retargeted.
      for (const i of [1, 2]) {
        const hip = body[i],
          ankle = body[i + 6]
        const axis = ankle.clone().sub(hip)
        const forward = new Vector3(0, 0, 1).projectOnPlane(axis).normalize()
        const bend = Math.sqrt(0.43 ** 2 - axis.lengthSq() / 4)
        body[i + 3].lerpVectors(hip, ankle, 0.5).addScaledVector(forward, bend)
      }
      return body
    })
    const take = humanMotion(npy(poses))
    const scene = await avatar('Toby')
    const clip = retarget(take, scene)
    expect(clip.name).toBe('HumanML3D motion')
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(clip).play()
    const point = (joint: string) => scene.getObjectByName(joint)!.getWorldPosition(new Vector3())
    mixer.setTime(0)
    const start = point('Hips')
    const toe = point('LeftToeBase')
    const swing = point('RightToeBase')
    for (let f = 0; f <= 40; f++) {
      mixer.setTime(f / 40)
      const foot = point('LeftToeBase')
      expect(Math.hypot(foot.x - toe.x, foot.z - toe.z)).toBeLessThan(0.003)
      if (f === 20) expect(point('RightToeBase').y - swing.y).toBeGreaterThan(0.04)
    }
    expect(point('Hips').z - start.z).toBeGreaterThan(0.1)
    expect(point('RightToeBase').z - swing.z).toBeGreaterThan(0.2)
  })
})

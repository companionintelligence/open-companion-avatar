import { describe, expect, it } from 'vitest'
import { Box3, Scene, SkinnedMesh, Vector3, type Skeleton } from 'three'
import { buildBody } from './body'
import { bipeds as families, outfits, starter } from './recipes'

function validate(scene: Scene, skeleton: Skeleton) {
  const used = new Set<string>(),
    a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  scene.traverse((part) => {
    if (!(part instanceof SkinnedMesh)) return
    const geometry = part.geometry,
      { position, skinIndex, skinWeight, normal, color } = geometry.attributes
    const tri = geometry.index!
    expect(tri.count % 3).toBe(0)
    for (const attribute of [position, skinIndex, skinWeight, normal, color]) {
      expect(attribute.count).toBe(position.count)
      expect(attribute.array.every(Number.isFinite)).toBe(true)
    }
    for (let i = 0; i < position.count; i++) {
      let total = 0
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(i, k)
        const index = skinIndex.getComponent(i, k)
        if (index >= skeleton.bones.length || weight < 0) throw new Error(part.name + ' invalid joint ' + i)
        if (weight > 0.3) used.add(skeleton.bones[index].name)
        total += weight
      }
      if (Math.abs(total - 1) > 1e-6) throw new Error(part.name + ' weight sum ' + total)
      const rest = a.fromBufferAttribute(position, i)
      if (part.getVertexPosition(i, b).distanceTo(rest) > 1e-6) throw new Error(part.name + ' bind pose drift')
      if (Math.abs(c.fromBufferAttribute(normal, i).length() - 1) > 0.0001) throw new Error(part.name + ' normal ' + i)
    }
    for (let i = 0; i < tri.count; i += 3) {
      a.fromBufferAttribute(position, tri.getX(i))
      b.fromBufferAttribute(position, tri.getX(i + 1))
      c.fromBufferAttribute(position, tri.getX(i + 2))
      if (b.sub(a).cross(c.sub(a)).lengthSq() < 1e-22) throw new Error(part.name + ' degenerate triangle ' + i)
    }
  })
  for (const side of ['Left', 'Right']) {
    for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      for (const id of [1, 2, 3]) expect(used.has(side + 'Hand' + digit + id)).toBe(true)
    }
    for (const joint of ['UpLeg', 'Leg', 'Foot', 'ToeBase', 'Hand', 'Arm', 'ForeArm'])
      expect(used.has(side + joint)).toBe(true)
  }
}

describe('Procedural body', () => {
  it('provides non-degenerate, weighted geometry at both build limits with every outfit', () => {
    for (const family of families)
      for (const outfit of outfits)
        for (const build of [-100, 100]) {
          const scene = new Scene()
          const rig = buildBody(scene, { ...starter(family), outfit, build })
          expect(new Set(rig.bones.map((b) => b.name)).size).toBe(rig.bones.length)
          validate(scene, rig)
          const shoes = scene.getObjectByName('Footwear')!
          expect(new Box3().setFromObject(shoes, true).min.y).toBeCloseTo(0, 6)
        }
  }, 15000)

  it('keeps eye pivots and both shoulders mirrored as proportions change', () => {
    for (const size of [-100, 0, 100]) {
      const scene = new Scene()
      const rig = buildBody(scene, { ...starter('person'), build: size, headSize: size })
      const get = (name: string) => rig.getBoneByName(name)!.getWorldPosition(new Vector3())
      const left = get('LeftEye')
      expect(left.x).toBeCloseTo(0.083 * (1 + size * 0.0014), 5)
      expect(left.y).toBeCloseTo(1.59 + 0.02 * (1 + size * 0.0014), 5)
      for (const suffix of ['Eye', 'Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot']) {
        const a = get('Left' + suffix)
        const b = get('Right' + suffix)
        expect(a.distanceTo(b.setX(-b.x))).toBeLessThan(1e-7)
      }
    }
  })
  it('lets the corresponding side of the tunic hem lift as the leg swings forward', () => {
    const scene = new Scene()
    const rig = buildBody(scene, { ...starter('elf'), build: -100 })
    const top = scene.getObjectByName('Top') as SkinnedMesh
    rig.getBoneByName('LeftUpLeg')!.rotateX(0.6)
    scene.updateMatrixWorld(true)
    const p = new Vector3()
    let reach = 0
    for (let i = 0; i < top.geometry.attributes.position.count; i++) {
      const rest = new Vector3().fromBufferAttribute(top.geometry.attributes.position, i)
      if (rest.y > 0.71 || rest.z < 0) continue
      const shift = top.getVertexPosition(i, p).z - rest.z
      if (rest.x > 0) reach = Math.max(reach, shift)
      else expect(Math.abs(shift)).toBeLessThan(1e-6)
    }
    expect(reach).toBeGreaterThan(0.027)
  })
  it('bends one fingertip independently and keeps the other hand at rest', () => {
    const scene = new Scene()
    const rig = buildBody(scene, starter('person'))
    const body = scene.getObjectByName('Body') as SkinnedMesh
    rig.getBoneByName('LeftHandIndex3')!.rotateX(1)
    scene.updateMatrixWorld(true)
    const p = new Vector3()
    let peak = 0
    for (let i = 0; i < body.geometry.attributes.position.count; i++) {
      const rest = new Vector3().fromBufferAttribute(body.geometry.attributes.position, i)
      const shift = body.getVertexPosition(i, p).distanceTo(rest)
      if (rest.x < 0 && shift > 1e-6) throw new Error('unexpected opposite hand movement')
      peak = Math.max(peak, shift)
    }
    expect(peak).toBeGreaterThan(0.015)
  })
})

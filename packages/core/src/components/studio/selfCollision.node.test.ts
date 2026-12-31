import { describe, expect, it } from 'vitest'
import {
  AnimationClip,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3
} from 'three'
import { createSelfCollision, createSurfaceCollision } from '../../../studio-assets/CompanionClothPortable.mjs'
import { cloth } from './cloth'
import { bakeCloth } from './bakeCloth'
import { buildClothData, readClothData, type ClothData } from './clothData'
import { start } from './design'

function patch(
  masses = [0, 0, 0, 1],
  indices = [0, 1, 2],
  extra: { stretchPairs?: number[]; selfCollisionDistance?: number; particleByVertex?: number[] } = {}
) {
  // One triangular face and a vertex on a distant part of the same panel.
  const points = [new Vector3(0, 0, 0), new Vector3(0.2, 0, 0), new Vector3(0, 0.2, 0), new Vector3(0.05, 0.05, 0.03)]
  const vertices = [0, 1, 2, 3]
  const spec = { vertices, particleByVertex: vertices, columns: 0, stretchPairs: [], inverseMass: masses, ...extra }
  const solver = createSelfCollision(spec, indices, points, Float32Array.from(points.flatMap((p) => p.toArray())))!
  return { points, solver }
}

describe('Cloth fold contacts', () => {
  it('stops a fast crossing between distant vertices, including reversed winding and welded seams', () => {
    for (const indices of [
      [0, 1, 2],
      [0, 2, 1],
      [0, 1, 2, 4, 5, 6, 1, 1, 0]
    ]) {
      const { points, solver } = patch(undefined, indices, {
        particleByVertex: [0, 1, 2, 3, 1, 2, 0],
        selfCollisionDistance: 0.007
      })
      const pinned = points.slice(0, 3).map((p) => p.clone())
      solver.capture()
      points[3].z = -0.042
      const stats = solver.solve(1)
      expect(stats).toMatchObject({ faces: 1, contacts: 1, crossings: 1, limited: false })
      expect(points[3].z).toBeCloseTo(0.007, 8)
      expect(points.slice(0, 3)).toEqual(pinned)
    }
  })

  it('tracks the previous side and barycentric contact on a moving triangle', () => {
    const { points, solver } = patch([1, 1, 1, 0])
    solver.capture()
    for (const p of points.slice(0, 3)) p.z += 0.06
    solver.solve(1)
    expect(points[3].z).toBe(0.03)
    const gap = points[3].z - (0.5 * points[0].z + 0.25 * points[1].z + 0.25 * points[2].z)
    expect(gap).toBeCloseTo(0.004)
    expect(0.06 - points[0].z).toBeCloseTo(2 * (0.06 - points[1].z))
  })

  it('separates a stationary close fold, conserves momentum and respects world scale', () => {
    const { points, solver } = patch([1, 1, 1, 1])
    points[3].z = -0.002
    solver.capture()
    solver.solve(2)
    const gap = 0.5 * points[0].z + 0.25 * points[1].z + 0.25 * points[2].z - points[3].z
    expect(gap).toBeCloseTo(0.008, 7)
    expect(points.reduce((sum, p) => sum + p.z, 0)).toBeCloseTo(-0.002, 7)
  })

  it('rejects a swept near miss and excludes direct neighbours, collapsed faces and disabled panels', () => {
    const { points, solver } = patch()
    points[3].set(0.03, 0.03, 0.03)
    solver.capture()
    points[3].set(0.19, 0.19, -0.02)
    expect(solver.solve(1).contacts).toBe(0)
    const adjacent = patch(undefined, undefined, { stretchPairs: [3, 0] })
    adjacent.solver.capture()
    adjacent.points[3].z = -0.01
    expect(adjacent.solver.solve(1).contacts).toBe(0)
    points[2].copy(points[1])
    points[3].set(0.1, 0, 0)
    solver.capture()
    expect(solver.solve(1).contacts).toBe(0)
    expect(patch(undefined, undefined, { selfCollisionDistance: 0 }).solver).toBeNull()
    expect(patch([0, 0, 0, 0]).solver).toBeNull()
  })

  it('resolves edge contact and does not introduce drift from a rigid translation', () => {
    const { points, solver } = patch()
    points[3].set(0.1, -0.002, 0)
    solver.capture()
    expect(solver.solve(1).contacts).toBe(1)
    expect(points[3].y).toBeCloseTo(-0.004, 8)
    points[3].set(0.1, 0.05, -0.03)
    solver.capture()
    for (const p of points) p.add(new Vector3(0.3, 0.17, 0.12))
    expect(solver.solve(1).contacts).toBe(0)
  })

  it('caps pair tests when every swept box overlaps', () => {
    const points = Array.from({ length: 192 }, () => new Vector3())
    const vertices = points.map((_, i) => i)
    const spec = {
      vertices,
      particleByVertex: vertices,
      stretchPairs: [],
      columns: 0,
      inverseMass: vertices.map(() => 1)
    }
    const solver = createSelfCollision(spec, vertices, points, new Float32Array(vertices.length * 3))!
    solver.capture()
    const stats = solver.solve(1)
    expect(stats.limited).toBe(true)
    expect(stats.candidates).toBeLessThanOrEqual(32 * vertices.length)
    expect(points.every((p) => p.lengthSq() === 0)).toBe(true)
  })

  it('keeps the returning edge of a connected fold above the pinned face', () => {
    const points = [
      [0, 0, 0],
      [0.2, 0, 0],
      [0, 0.2, 0],
      [0.2, 0.2, 0],
      [0, 0.26, 0.07],
      [0.2, 0.26, 0.07],
      [0.03, 0.14, 0.06],
      [0.17, 0.14, 0.06],
      [0.04, 0.06, 0.03],
      [0.16, 0.06, 0.03]
    ].map(([x, y, z]) => new Vector3(x, y, z))
    const vertices = points.map((_, i) => i)
    const indices = [0, 2, 4, 6].flatMap((i) => [i, i + 1, i + 2, i + 1, i + 3, i + 2])
    const spec = {
      vertices,
      particleByVertex: vertices,
      stretchPairs: [],
      columns: 0,
      inverseMass: vertices.map((i) => Number(i > 7))
    }
    const solver = createSelfCollision(spec, indices, points, Float32Array.from(points.flatMap((p) => p.toArray())))!
    const fixed = points.slice(0, 8).map((p) => p.clone())
    solver.capture()
    points[8].z = points[9].z = -0.025
    const stats = solver.solve(1)
    expect(stats.crossings).toBe(2)
    expect(points[8].z).toBeCloseTo(0.004, 8)
    expect(points[9].z).toBeCloseTo(0.004, 8)
    expect(points.slice(0, 8)).toEqual(fixed)
  })

  it('corrects a real skinned panel in preview and baked morphs, including older v1 profiles', async () => {
    const scene = new Scene(),
      hips = new Bone(),
      geometry = new BufferGeometry()
    hips.name = 'Hips'
    // A smaller triangle returning over the fixed part of the sheet.
    geometry.setIndex([0, 1, 2, 3, 4, 5])
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute(
        [0, 0, 0, 0.24, 0, 0, 0, 0.24, 0, 0.05, 0.05, 0.001, 0.13, 0.05, 0.001, 0.05, 0.13, 0.001],
        3
      )
    )
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(24), 4))
    geometry.setAttribute(
      'skinWeight',
      new Float32BufferAttribute(
        Array.from({ length: 24 }, (_, i) => Number(i % 4 === 0)),
        4
      )
    )
    geometry.computeVertexNormals()
    const mesh = new SkinnedMesh(geometry)
    mesh.name = 'Wolf3D_Outfit_Top'
    mesh.userData.scanPins = [0, 1, 2]
    scene.add(hips, mesh)
    scene.updateMatrixWorld()
    mesh.bind(new Skeleton([hips]))
    const config = { ...start, fabric: 'Cotton' as const, breeze: 0 }
    const data: ClothData = buildClothData(scene, config.face)
    const panel = data.panels[0]
    expect(panel.selfCollisionDistance).toBe(0.004)
    expect(panel.inverseMass).toEqual([0, 0, 0, 1, 1, 1])
    data.gravityY = 0
    scene.userData.companionClothSolver = data
    for (const value of [-0.1, Number.NaN, 0.2]) {
      panel.selfCollisionDistance = value
      expect(() => readClothData(scene, [mesh])).toThrow(/solver/)
    }
    const rest = geometry.attributes.position.array.slice()
    for (const spacing of [0, 0.009, undefined]) {
      if (spacing === undefined) delete panel.selfCollisionDistance
      else panel.selfCollisionDistance = spacing
      const live = cloth(scene, config, readClothData(scene, [mesh]))!
      live.update(1 / 60)
      expect(geometry.attributes.position.array.slice(0, 9)).toEqual(rest.slice(0, 9))
      for (let i = 3; i < 6; i++)
        expect(geometry.attributes.position.getZ(i)).toBeCloseTo(spacing === 0 ? 0.001 : (spacing ?? 0.004), 6)
      live.restore()
      expect(geometry.attributes.position.array).toEqual(rest)
    }
    await bakeCloth(scene, config, new AnimationClip('Fold', 1 / 60, []))
    const deltas = geometry.morphAttributes.position![1]
    for (let i = 0; i < 6; i++) expect(deltas.getZ(i)).toBeCloseTo(i < 3 ? 0 : 0.003, 6)
    expect(geometry.attributes.position.array).toEqual(rest)
  })
})

describe('Surface contacts between edges and garments', () => {
  function walls() {
    // Lower and upper walls meet along two edges in their interiors. Every
    // endpoint is at least 10 cm from the other wall and misses its face.
    const points = [
      [-0.1, 0, 0],
      [0.1, 0, 0],
      [-0.1, 0, -0.2],
      [0, -0.1, 0.035],
      [0, 0.1, 0.035],
      [0, 0.1, 0.2]
    ].map(([x, y, z]) => new Vector3(x, y, z))
    const vertices = points.map((_, i) => i)
    const spec = { vertices, particleByVertex: vertices, stretchPairs: [], inverseMass: [0, 0, 0, 1, 1, 1], columns: 0 }
    const rest = Float32Array.from(points.flatMap((p) => p.toArray()))
    return { points, spec, rest, indices: vertices }
  }
  it('stops a fast interior edge crossing without vertex contact in either winding', () => {
    for (const indices of [
      [0, 1, 2, 3, 4, 5],
      [2, 1, 0, 5, 4, 3]
    ]) {
      const { points, spec, rest } = walls()
      const solver = createSelfCollision(spec, indices, points, rest)!
      const fixed = points.slice(0, 3).map((p) => p.clone())
      solver.capture()
      points[3].z = points[4].z = -0.033
      const stats = solver.solve(1)
      expect(stats.edgeContacts).toBe(1)
      expect(stats.crossings).toBe(1)
      expect(points[3].z).toBeCloseTo(0.004, 6)
      expect(points[4].z).toBeCloseTo(0.004, 6)
      expect(points.slice(0, 3)).toEqual(fixed)
    }
  })
  it('separates close moving edges and respects inverse masses', () => {
    const { points, spec, rest, indices } = walls()
    spec.inverseMass = [1, 1, 1, 1, 1, 1]
    points[3].z = points[4].z = 0.001
    const solver = createSelfCollision(spec, indices, points, rest)!
    solver.capture()
    expect(solver.solve(1).edgeContacts).toBe(1)
    expect(points[0].z).toBeCloseTo(-0.0015, 7)
    expect(points[3].z).toBeCloseTo(0.0025, 7)
  })
  it('separates two distinct garments, including a fully pinned obstacle', () => {
    const { points, rest } = walls()
    const vertices = [0, 1, 2]
    const panels = [0, 1].map((i) => ({
      spec: {
        vertices,
        particleByVertex: vertices,
        columns: 0,
        stretchPairs: [],
        inverseMass: [i, i, i],
        selfCollisionDistance: i ? 0.008 : 0.004
      },
      indices: vertices,
      points: points.slice(i * 3, i * 3 + 3),
      rest: rest.slice(i * 9, i * 9 + 9)
    }))
    const solver = createSurfaceCollision(panels)!
    solver.capture()
    points[3].z = points[4].z = -0.03
    expect(solver.solve(1).betweenGarments).toBe(1)
    expect(points[0].z).toBe(0)
    expect(points[3].z).toBeCloseTo(0.006, 7)
    expect(solver.panels[0].touched).toEqual(new Uint8Array(3))
    expect(solver.panels[1].touched).toEqual(new Uint8Array([1, 1, 0]))
  })
  it('records a cross-garment edge contact in the skinned meshes of a baked clip', async () => {
    const scene = new Scene()
    const hips = new Bone()
    hips.name = 'Hips'
    scene.add(hips)
    scene.updateMatrixWorld()
    const { points } = walls()
    points[3].z = points[4].z = 0.001
    const parts = ['Wolf3D_Outfit_Bottom', 'Wolf3D_Outfit_Top'].map((name, i) => {
      const g = new BufferGeometry()
      g.setIndex([0, 1, 2])
      g.setAttribute(
        'position',
        new Float32BufferAttribute(
          points.slice(3 * i, 3 * i + 3).flatMap((p) => p.toArray()),
          3
        )
      )
      g.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(12), 4))
      g.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
      g.computeVertexNormals()
      const mesh = new SkinnedMesh(g)
      mesh.name = name
      if (!i) mesh.userData.scanPins = [0, 1, 2]
      scene.add(mesh)
      mesh.bind(new Skeleton([hips]))
      return mesh
    })
    const config = { ...start, fabric: 'Cotton' as const, breeze: 0 }
    const data = buildClothData(scene, config.face)
    data.gravityY = 0
    scene.userData.companionClothSolver = data
    const clip = await bakeCloth(scene, config, new AnimationClip('Panel contact', 1 / 60, []))
    expect(clip.tracks.map((t) => t.name)).toEqual(parts.map((p) => p.name + '.morphTargetInfluences'))
    const [fixed, free] = parts.map((p) => p.geometry.morphAttributes.position![1])
    expect(Array.from(fixed.array)).toEqual(Array(9).fill(0))
    expect(free.getZ(0)).toBeCloseTo(0.003, 7)
    expect(free.getZ(1)).toBeCloseTo(0.003, 7)
    // Fitted garments smooth an unblocked neighbour by 40 percent.
    expect(free.getZ(2)).toBeCloseTo(0.0012, 7)
  })
  it('finds multiple coplanarity roots even with matching endpoint signs', () => {
    // As C rises and P moves toward AB, the signed volume varies as
    // 0.08*t*t - 0.08*t + 0.015, with roots at a quarter and three quarters.
    const { points, solver } = patch()
    points[3].set(0.05, 0.09, 0.015)
    solver.capture()
    points[2].z = 0.2
    points[3].set(0.05, 0.01, 0.025)
    expect(solver.solve(1).crossings).toBe(1)
    expect(points[3].z).toBeGreaterThan(0.05)
  })
  it('stops coplanar parallel edges sliding past each other between frames', () => {
    const { points, rest, spec, indices } = walls()
    // Two very thin ribbons lie in the same plane, so the signed volume is
    // zero for the entire sweep. At the end their triangles are far apart.
    points[2].set(-0.1, 0, -0.01)
    points[3].set(-0.15, 0, 0.03)
    points[4].set(0.15, 0, 0.03)
    points[5].set(0.15, 0, 0.04)
    const solver = createSelfCollision(spec, indices, points, rest)!
    solver.capture()
    for (const p of points.slice(3)) p.z -= 0.075
    expect(solver.solve(1).edgeContacts).toBeGreaterThan(0)
    expect((points[3].z + points[4].z) / 2).toBeGreaterThan(0)
  })
})

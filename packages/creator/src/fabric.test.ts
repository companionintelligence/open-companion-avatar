import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, expect, it, vi } from 'vitest'
import { createFabric, markFabric, withFabricRest } from './fabric'
import { surfaceContacts, topology } from './fabricContacts'
import { bodyContacts } from './fabricBody'
afterEach(() => vi.unstubAllGlobals())

const vertex = (x: number, y: number, z: number) => new Vector3(x, y, z)
const clone = (a: Vector3[]) => a.map((v) => v.clone())
const metric = () => ({ vertexFace: 0, edgeEdge: 0, body: 0, steps: 0 })
function solver(index: number[], count: number) {
  return surfaceContacts(index, count, topology(index, count).edges)
}
const triangle = [vertex(-1, -1, 0), vertex(1, -1, 0), vertex(0, 1, 0)]
it('catches fast vertex sweeps through a triangle on both sides, including its border', () => {
  for (const sign of [-1, 1]) {
    const start = [
      ...clone(triangle),
      vertex(0, 0, 0.2 * sign),
      vertex(0.5, 0.25, 0.3 * sign),
      vertex(0, -1.001, 0.45 * sign)
    ]
    const end = clone(start)
    for (const p of end.slice(3)) p.z *= -1
    const stats = metric()
    solver([0, 1, 2], 6)(start, end, Uint8Array.from([0, 0, 0, 1, 1, 1]), 0.005, stats)
    expect(stats.vertexFace).toBe(2)
    expect(end[3].z * sign).toBeCloseTo(0.005, 6)
    expect(end[4].z * sign).toBe(-0.3)
    expect(end[5].z * sign).toBeGreaterThan(-0.02)
    expect(end.slice(0, 3)).toEqual(triangle)
  }
})

it('moves both sides by contact weights without translating the free system', () => {
  const start = [...clone(triangle), vertex(0.05, 0.01, 0.25)]
  const end = clone(start)
  end[3].z = -0.31
  const sum = () => end.reduce((s, p) => s.add(p), new Vector3())
  const initial = sum()
  const stats = metric()
  solver([0, 1, 2], 4)(start, end, new Uint8Array(4).fill(1), 0.005, stats)
  expect(stats.vertexFace).toBe(1)
  expect(sum().distanceTo(initial)).toBeLessThan(1e-12)
  expect(end[3].z).toBeGreaterThan(-0.31)
  expect(end[2].z).toBeLessThan(0)
})

it('detects the crossing of narrow moving faces even when no vertex approaches the opposite face', () => {
  const start = [
    vertex(-1, 0, 0),
    vertex(1, 0, 0),
    vertex(1, 0.07, 0),
    vertex(0, -1, 0.1),
    vertex(0, 1, 0.1),
    vertex(-0.07, 1, 0.1)
  ]
  const end = clone(start)
  for (const p of end.slice(3)) p.z *= -1
  const stats = metric()
  const solve = solver([0, 1, 2, 3, 4, 5], 6)
  for (let i = 0; i < 4; i++) solve(start, end, Uint8Array.from([0, 0, 0, 1, 1, 1]), 0.005, stats)
  expect(stats.vertexFace).toBe(0)
  expect(stats.edgeEdge).toBeGreaterThan(0)
  expect((end[3].z + end[4].z) / 2).toBeGreaterThanOrEqual(0.00499)
  expect(end.slice(0, 3)).toEqual(start.slice(0, 3))
})

it('stops a folded flap crossing the adjacent panel around a shared seam', () => {
  const start = [...clone(triangle), vertex(0, 0, 0.2)]
  const end = clone(start)
  end[3].z = -0.2
  const stats = metric()
  const shared = [0, 1, 2, 1, 0, 3]
  const { edges, braces } = topology(shared, 4)
  expect(edges.length).toBe(5)
  expect(braces).toEqual([[2, 3]])
  solver(shared, 4)(start, end, Uint8Array.from([0, 0, 0, 1]), 0.01, stats)
  expect(end[3].z).toBeCloseTo(0.01, 6)
  expect(stats.vertexFace).toBe(1)
})

it('does not wedge apart features moving away from one another', () => {
  const start = [...clone(triangle), vertex(0.25, -0.2, 0.002)]
  const end = clone(start)
  end[3].z = 0.08
  expect(solver([0, 1, 2], 4)(start, end, new Uint8Array(4).fill(1), 0.004, metric())).toBe(0)
  expect(end[3].z).toBe(0.08)
})

// An original skinned panel in metres with a controlled top edge.
function surface(w = 9, h = 11) {
  const scene = new Scene()
  const anchor = new Bone()
  anchor.name = 'Spine2'
  const shoulder = new Bone(),
    elbow = new Bone()
  shoulder.name = 'LeftArm'
  elbow.name = 'LeftForeArm'
  shoulder.position.set(0.4, 1.35, 0.01)
  elbow.position.set(0, -0.31, 0)
  shoulder.add(elbow)
  scene.add(anchor, shoulder)
  const pos: number[] = [],
    tri: number[] = [],
    pins: number[] = [],
    weights: number[] = []
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = i + w * j
      pos.push((i / (w - 1) - 0.5) * 0.53, 1.33 - (0.78 * j) / (h - 1), -0.14 - (0.05 * j) / (h - 1))
      weights.push(1, 0, 0, 0)
      if (!j) pins.push(k)
      if (i && j) tri.push(k - w - 1, k - w, k, k - w - 1, k, k - 1)
    }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  geo.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(w * h * 4), 4))
  geo.setIndex(tri)
  geo.computeVertexNormals()
  const mesh = new SkinnedMesh(geo, new MeshStandardMaterial())
  mesh.name = 'TestPanel'
  scene.add(mesh)
  scene.updateMatrixWorld(true)
  mesh.bind(new Skeleton([anchor, shoulder, elbow]))
  markFabric(mesh, pins, { height: 1.75 })
  return { scene, mesh, anchor, shoulder }
}

it('sweeps an animated body capsule between frames while respecting garment pins', () => {
  const { scene, mesh, shoulder } = surface()
  const body = bodyContacts(scene, mesh, 1.75)
  body.collect(true)
  shoulder.position.x = -0.4
  scene.updateMatrixWorld(true)
  body.collect()
  body.advance(1)
  const start = [vertex(0, 1.16, 0.01), vertex(0, 1.16, 0.01)]
  const end = clone(start)
  expect(body.project(start, end, Uint8Array.from([0, 1]), 0.004)).toBeGreaterThan(0)
  expect(end[0]).toEqual(start[0])
  expect(end[1].x).toBeLessThan(-0.44)
})

it('preserves pins, responds to wind and restores the original geometry and visibility on dispose', () => {
  const { scene, mesh, anchor } = surface(17, 19)
  const original = mesh.geometry.attributes.position
  const fabric = createFabric(scene)
  expect(fabric.vertices).toBe(323)
  expect(fabric.triangles).toBe(576)
  const proxy = mesh.children[0] as Mesh
  const pos = proxy.geometry.attributes.position
  const origin = pos.getZ(310)
  for (let i = 1; i <= 30; i++) {
    anchor.position.x = 0.025 * Math.sin(i / 9)
    fabric.update(1 / 60, 16)
    expect(pos.getX(8)).toBeCloseTo(anchor.position.x, 6)
  }
  expect(fabric.stats.steps).toBe(60)
  expect(pos.getZ(310)).toBeLessThan(origin - 0.025)
  expect(original.getZ(310)).toBe(origin)
  fabric.reset()
  expect(pos.getZ(310)).toBeCloseTo(origin, 6)
  fabric.dispose()
  expect(mesh.children).toHaveLength(0)
  expect(mesh.layers.mask).toBe(1)
  expect(mesh.geometry.attributes.position).toBe(original)
})

it('exports rest geometry only and reacts to a replacement performance after GLB reload', async () => {
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    }
  )
  const { scene, mesh } = surface()
  const live = createFabric(scene)
  live.update(1 / 30, 10)
  await expect(
    withFabricRest(scene, async () => {
      throw Error('cancel')
    })
  ).rejects.toThrow('cancel')
  expect(mesh.children[0].visible).toBe(true)
  const bytes = await withFabricRest(scene, async () =>
    new GLTFExporter().parseAsync(scene, { binary: true })
  )
  live.dispose()
  const loaded = await new GLTFLoader().parseAsync(bytes as ArrayBuffer, '')
  const skin = loaded.scene.getObjectByName('TestPanel') as SkinnedMesh
  expect(skin.children).toHaveLength(0)
  expect(skin.userData.workshopFabric).toEqual(mesh.userData.workshopFabric)
  const actor = createFabric(loaded.scene)
  expect(actor.count).toBe(1)
  const pos = (skin.children[0] as Mesh).geometry.attributes.position
  const bone = loaded.scene.getObjectByName('Spine2')!
  let drift = 0
  for (let i = 0; i < 30; i++) {
    bone.position.z = 0.08 * Math.sin(i / 9)
    actor.update(1 / 60)
    expect(pos.getZ(0)).toBeCloseTo(-0.14 + bone.position.z, 6)
    drift = Math.max(drift, Math.abs(pos.getZ(98) + 0.19 - bone.position.z))
  }
  expect(drift).toBeGreaterThan(0.02)
  actor.dispose()
})

it('ignores malformed metadata and arbitrarily large imports', () => {
  const { scene, mesh } = surface()
  for (const broken of [
    { version: 2 },
    { pins: [NaN] },
    { pins: [-1] },
    { height: Infinity },
    { tether: 2 },
    { thickness: 0.8 }
  ]) {
    const info = mesh.userData.workshopFabric
    mesh.userData.workshopFabric = { ...info, ...broken }
    expect(createFabric(scene).count).toBe(0)
    mesh.userData.workshopFabric = info
  }
  expect(() => markFabric(mesh, [], { height: 1.75 })).toThrow()
  expect(mesh.children).toHaveLength(0)
  mesh.geometry.setIndex([0, 1, 2, 2, 1, 2])
  expect(createFabric(scene).count).toBe(0)
  mesh.geometry.setIndex(new Array(3 * 8193).fill(0))
  expect(createFabric(scene).count).toBe(0)
})

it('skips panels with invalid skin joint references before allocating a simulator', () => {
  const { mesh, scene } = surface()
  mesh.geometry.attributes.skinIndex.setX(0, 200)
  expect(createFabric(scene).count).toBe(0)
  expect(mesh.children).toHaveLength(0)
})

import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { refineHands, type HandSample } from './scanHands'
import type { Camera, Surface } from './scanSurface'
import { finishMaps } from './scanFinish'
import { rigScan } from './scanRig'
import { fillFingerGaps, paint } from './scanTexture'

// A closed, undifferentiated scan at each wrist. Only the simulated
// camera observations contain the five separate digits.
function fixture(end = 0.83, verticalScale?: number) {
  const vertices: number[] = [],
    faces: number[] = []
  function column(x: number, y: number, end: number, r: number) {
    const rows = 80,
      cols = 20,
      start = vertices.length / 3
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = (j * 2 * Math.PI) / cols
        vertices.push(x + r * Math.cos(a), y + ((end - y) * i) / rows, r * Math.sin(a))
        if (i === rows) continue
        const u = start + i * cols + j,
          v = start + i * cols + ((j + 1) % cols)
        faces.push(u, v, u + cols, v, v + cols, u + cols)
      }
    const top = vertices.push(x, y, 0) / 3 - 1
    const bottom = vertices.push(x, end, 0) / 3 - 1
    for (let i = 0; i < cols; i++) {
      const a = start + i,
        b = start + ((i + 1) % cols)
      faces.push(top, b, a, bottom, a + rows * cols, b + rows * cols)
    }
  }
  const joints = Array.from({ length: 33 }, () => [0, 0, 0])
  const cameras: Camera[] = [0, 0.8, 1.35, 2, 2.7].map((angle) => ({
    width: 900,
    height: 1200,
    mask: new Uint8Array(),
    pixels: new Uint8ClampedArray(),
    pose: [],
    cx: 450,
    cy: 600,
    scale: 560,
    verticalScale,
    distance: 5,
    cos: Math.cos(angle),
    sin: Math.sin(angle)
  }))
  const samples: HandSample[] = []
  column(0, 1.78, 0.85, 0.13)
  for (const i of [0, 1]) {
    const s = i === 0 ? 1 : -1,
      x = 0.42 * s
    column(x, 1.34, end, 0.034)
    joints[7 + i] = [s * 0.063, 1.64, 0]
    joints[11 + i] = [0.18 * s, 1.46, 0]
    joints[13 + i] = [x, 1.24, 0]
    joints[15 + i] = [x, 1, 0]
    joints[23 + i] = [0.11 * s, 0.96, 0]
    joints[25 + i] = [0.144 * s, 0.536, 0]
    joints[27 + i] = [0.14 * s, 0.11, 0]
    const points = [
      joints[15 + i],
      [x - 0.01 * s, 0.984, 0.034],
      [x - 0.022 * s, 0.956, 0.05],
      [x - 0.026 * s, 0.93, 0.062],
      [x - 0.03 * s, 0.91, 0.071]
    ]
    for (let j = 0; j < 4; j++)
      for (const y of [0.925, 0.89, 0.867, 0.846])
        points.push([x, y + (j === 3 ? 0.009 : 0), (0.032 - j * 0.021) * (1 + (1 - y) * 0.36)])
    cameras.forEach(({ cx, cy, cos, sin, scale, distance }, frame) => {
      samples.push({
        frame,
        side: i,
        quality: 0.9,
        points: points.map(([x, y, z]) => {
          const f = scale / (1 - (x * sin + z * cos) / distance)
          return [cx + f * (x * cos - z * sin), cy + (verticalScale ?? f) * (0.89 - y)]
        })
      })
    })
  }
  const surface: Surface = { positions: new Float32Array(vertices), indices: new Uint32Array(faces) }
  return { surface, joints, cameras, samples }
}

describe('Multi-view hands', () => {
  it('keeps each ring on its reconstructed finger after a second wrist cut, UV splits and skinning', () => {
    const { surface, joints, cameras, samples } = fixture()
    const hands = refineHands(surface, cameras, joints, samples)
    const painted = paint(surface, cameras, 1024)
    const tags = painted.fingerTags
    const ids = new Set(Array.from(tags, Math.floor))
    expect([...ids].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(painted.positions, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(painted.uv, 2))
    geometry.setIndex(Array.from(painted.indices))
    const scene = rigScan(
      geometry,
      new MeshStandardMaterial(),
      joints.map((p) => new Vector3().fromArray(p)),
      hands,
      tags
    )
    const body = scene.getObjectByName('Wolf3D_Body') as SkinnedMesh
    const { position, uv, skinIndex, skinWeight } = body.geometry.attributes
    const key = (x: number, y: number, z: number, u: number, v: number) => [x, y, z, u, v].join('/')
    const stored = new Map(
      Array.from(tags, (tag, i) => [
        key(
          painted.positions[3 * i],
          painted.positions[3 * i + 1],
          painted.positions[3 * i + 2],
          painted.uv[i * 2],
          painted.uv[i * 2 + 1]
        ),
        tag
      ])
    )
    let checked = 0
    for (let i = 0; i < position.count; i++) {
      const tag = stored.get(key(position.getX(i), position.getY(i), position.getZ(i), uv.getX(i), uv.getY(i)))
      if (!tag || tag % 1 < 0.08) continue
      const digit = Math.floor(tag) - 1
      const prefix = (digit < 5 ? 'Left' : 'Right') + 'Hand' + ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'][digit % 5]
      for (let k = 0; k < 4; k++)
        if (skinWeight.getComponent(i, k) > 0.00001) {
          const name = body.skeleton.bones[skinIndex.getComponent(i, k)].name
          expect(name.startsWith(prefix)).toBe(true)
        }
      checked++
    }
    expect(checked).toBeGreaterThan(2500)
  })
  it('replaces each fused hand with continuous geometry and moves one fingertip independently of its neighbours', () => {
    const { surface, joints, cameras, samples } = fixture()
    const before = surface.positions.length
    const hands = refineHands(surface, cameras, joints, samples)
    expect(hands.map((h) => h.length)).toEqual([21, 21])
    expect(surface.positions.length).toBeGreaterThan(before)
    const { positions, indices } = surface
    const count = positions.length / 3
    const edges = new Map<number, number>()
    const adjacent = Array.from({ length: count }, () => new Set<number>())
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i],
        b = indices[i % 3 === 2 ? i - 2 : i + 1]
      const key = Math.min(a, b) * count + Math.max(a, b)
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1))
      adjacent[a].add(b)
    }
    expect([...edges.values()].every((v) => v === 0)).toBe(true)
    expect(edges.size * 2).toBe(indices.length)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(Array.from(indices))
    geometry.computeVertexNormals()
    const scene = rigScan(
      geometry,
      new MeshStandardMaterial(),
      joints.map((p) => new Vector3().fromArray(p)),
      hands
    )
    const mesh = scene.getObjectByName('Wolf3D_Body') as SkinnedMesh
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes
    const active = mesh.skeleton.bones.filter(
      (bone, i) =>
        /Hand.+[123]$/.test(bone.name) && skinIndex.array.some((id, k) => id === i && skinWeight.array[k] > 0.5)
    )
    expect(active).toHaveLength(30)
    const closest = (tip: number) => {
      const target = new Vector3().fromArray(hands[0][tip])
      const p = new Vector3()
      let distance = Infinity,
        result = -1
      for (let i = 0; i < position.count; i++) {
        const d = p.fromBufferAttribute(position, i).distanceTo(target)
        if (d < distance) {
          distance = d
          result = i
        }
      }
      expect(distance).toBeLessThan(0.006)
      return result
    }
    const index = closest(8),
      middle = closest(12)
    const point = (i: number) => mesh.getVertexPosition(i, new Vector3())
    const rest = point(index),
      neighbour = point(middle)
    scene.getObjectByName('LeftHandIndex1')!.rotateX(0.86)
    scene.updateMatrixWorld(true)
    expect(point(index).distanceTo(rest)).toBeGreaterThan(0.046)
    expect(point(middle).distanceTo(neighbour)).toBeLessThan(0.0001)
    // Traverse from the fingertip across the webs and seam into the arm.
    const start = Array.from({ length: count }, (_, i) => i).find(
      (i) => new Vector3().fromArray(positions, i * 3).distanceTo(rest) < 0.0001
    )!
    const reached = new Set([start])
    for (const i of reached) for (const j of adjacent[i]) reached.add(j)
    expect([...reached].some((i) => positions[i * 3 + 1] > 1.3 && positions[i * 3] > 0.4)).toBe(true)
  })
  it('aligns a moving wrist and fills only finger outliers from the observed colors', () => {
    const { surface, joints, cameras, samples } = fixture()
    for (const { frame, points } of samples) for (const pt of points) pt[1] += frame % 2 ? 12 : -12
    const hands = refineHands(surface, cameras, joints, samples)
    expect(hands[0]).toHaveLength(21)
    expect(hands[0][0][1] - hands[0][12][1]).toBeCloseTo(0.154, 2)
    const color = [81, 108, 72, 255]
    for (const view of cameras) {
      view.mask = new Uint8Array(view.width * view.height).fill(1)
      view.pixels = new Uint8ClampedArray(view.width * view.height * 4)
      for (let i = 0; i < view.pixels.length; i += 4) view.pixels.set(color, i)
    }
    const texture = paint(surface, cameras, 1024)
    // Fit radiance from photographs before the atlas reuses its colour
    // buffers for signed corrections. This constant surface has zero correction.
    const id = texture.splat.findIndex((v, i) => i % 4 === 3 && v > 0.1) - 3
    expect(id).toBeGreaterThanOrEqual(0)
    expect(Array.from(texture.splat.slice(id, id + 3), (v) => v & 255)).toEqual(color.slice(0, 3))
    const { uv, pixels, positions, size } = texture
    const tip = new Vector3().fromArray(hands[0][8])
    let index = -1
    for (let i = 0; i < positions.length; i += 3) {
      if (new Vector3().fromArray(positions, i).distanceTo(tip) > 0.005) continue
      const u = Math.floor(uv[(i / 3) * 2] * size),
        v = Math.floor(uv[(i / 3) * 2 + 1] * size)
      index = 4 * (v * size + u)
      break
    }
    expect(index).toBeGreaterThan(0)
    const other = [0, 255, 255, 255]
    pixels.set(other, index)
    pixels.set(other, 0)
    fillFingerGaps(texture, hands)
    expect(Array.from(pixels.slice(index, index + 4))).toEqual(color)
    expect(Array.from(pixels.slice(0, 4))).toEqual(other)
    // If the projected atlas missed the entire hand, nearest atlas
    // neighbours are all wrong. Recover from the actual camera pixels.
    for (let i = 0; i < pixels.length; i += 4) pixels.set(other, i)
    const polish = fillFingerGaps(texture, hands, cameras, samples)
    const { roughness, side } = finishMaps(texture, cameras, polish)
    let restored = 0
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] === color[0] && pixels[i + 1] === color[1] && pixels[i + 2] === color[2]) restored++
    expect(restored).toBeGreaterThan(400)
    expect(Array.from(pixels.slice(0, 4))).toEqual(other)
    // The fixture has the left hand's back facing +X. The terminal
    // plates should lighten only the dorsal side, including at UV splits.
    const nailRoughness: number[] = [],
      padRoughness: number[] = []
    const dorsal: number[] = [],
      pads: number[] = []
    texture.fingerTags.forEach((tag, i) => {
      if (tag < 2 || tag >= 6 || tag % 1 < 0.39 || tag % 1 > 0.45) return
      const facing = texture.normals[i * 3]
      if (Math.abs(facing) < 0.84) return
      const x = Math.floor(uv[i * 2] * size),
        y = Math.floor(uv[i * 2 + 1] * size)
      const value = pixels[(x + y * size) * 4]
      const texel = Math.floor(uv[i * 2] * side) + Math.floor(uv[i * 2 + 1] * side) * side
      ;(facing > 0 ? nailRoughness : padRoughness).push(roughness[texel * 4 + 1])
      if (facing > 0) dorsal.push(value)
      else pads.push(value)
    })
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
    expect(mean(dorsal)).toBeGreaterThan(mean(pads) + 4)
    expect(mean(nailRoughness)).toBeLessThan(mean(padRoughness) - 25)
  })
  it('lofts a short wrist gap but never adds a floating hand to a missing forearm', () => {
    for (const end of [1.031, 1.14]) {
      const { surface, joints, cameras, samples } = fixture(end)
      const original = surface.positions
      const hands = refineHands(surface, cameras, joints, samples)
      if (end > 1.1) {
        expect(hands).toEqual([[], []])
        expect(surface.positions === original).toBe(true)
        continue
      }
      expect(hands.map((h) => h.length)).toEqual([21, 21])
      const { positions, indices } = surface
      let longest = 0
      const seen = new Set<number>()
      const n = positions.length / 3
      for (let i = 0; i < indices.length; i++) {
        const a = indices[i],
          b = indices[i % 3 === 2 ? i - 2 : i + 1]
        if (!seen.delete(a * n + b)) seen.add(b * n + a)
        if (positions[a * 3] < 0.3 || positions[a * 3 + 1] < 0.98 || positions[a * 3 + 1] > 1.08) continue
        longest = Math.max(
          longest,
          new Vector3().fromArray(positions, a * 3).distanceTo(new Vector3().fromArray(positions, b * 3))
        )
      }
      expect(seen.size).toBe(0)
      expect(longest).toBeLessThan(0.033)
    }
  })
  it('uses the rectified vertical scale of a stacked photo rig for finger length', () => {
    const { surface, joints, cameras, samples } = fixture(0.83, 720)
    const hands = refineHands(surface, cameras, joints, samples)
    for (const hand of hands) {
      expect(hand).toHaveLength(21)
      expect(hand[0][1] - hand[12][1]).toBeCloseTo(0.154, 4)
    }
  })
  it('repairs an occluded video palm and bare wrist without changing the visible sleeve', () => {
    const { surface, cameras, joints, samples } = fixture()
    const skin = [94, 66, 53, 255],
      sleeve = [7, 38, 119, 255]
    const views = samples.filter((s) => s.side === 0)
    for (const { frame, points } of views) {
      const c = cameras[frame]
      c.moving = true
      c.mask = new Uint8Array(c.width * c.height).fill(1)
      const f = c.scale / (1 - (0.42 * c.sin) / c.distance)
      c.pose[13] = { x: points[0][0], y: points[0][1] - f * 0.24, z: 0, visibility: 1 }
      const edge = (points[0][1] - f * 0.059) * c.width
      c.pixels = new Uint8ClampedArray(c.mask.length * 4)
      for (let i = 0; i < c.mask.length; i++) c.pixels.set(i < edge ? sleeve : skin, i * 4)
    }
    const hands = refineHands(surface, cameras, joints, views)
    const texture = paint(surface, cameras, 1024)
    const { pixels, positions, uv, size } = texture
    for (let i = 0; i < pixels.length; i += 4) pixels.set(sleeve, i)
    fillFingerGaps(texture, hands, cameras, views)
    const redAt = (y: number) => {
      const values = []
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] < 0.37 || Math.abs(positions[i + 1] - y) > 0.009) continue
        const x = Math.floor(uv[(i / 3) * 2] * size),
          v = Math.floor(uv[(i / 3) * 2 + 1] * size)
        values.push(pixels[(x + v * size) * 4])
      }
      expect(values.length).toBeGreaterThan(10)
      return values.sort((a, b) => a - b)[values.length >> 1]
    }
    expect(redAt(0.955)).toBe(skin[0])
    expect(redAt(1.024)).toBe(skin[0])
    expect(redAt(1.092)).toBe(sleeve[0])
    // A change of exposure between the body and the registered hand
    // should fade over the bare wrist instead of forming a visible band.
    for (const c of cameras) c.moving = false
    const arm = [140, 112, 99, 255]
    for (let i = 0; i < pixels.length; i += 4) pixels.set(arm, i)
    fillFingerGaps(texture, hands, cameras, views)
    expect(redAt(0.955)).toBe(skin[0])
    expect(redAt(0.999)).toBeGreaterThan(100)
    expect(redAt(0.999)).toBeLessThan(135)
    expect(redAt(1.055)).toBe(arm[0])
    // A contrasting sleeve immediately above the palm must block
    // that transition even if the original atlas is badly exposed.
    for (const { frame, points } of views) {
      const c = cameras[frame]
      for (let i = 0; i < (points[0][1] - 1) * c.width; i++) c.pixels.set(sleeve, i * 4)
    }
    for (let i = 0; i < pixels.length; i += 4) pixels.set(sleeve, i)
    fillFingerGaps(texture, hands, cameras, views)
    expect(redAt(1.024)).toBe(sleeve[0])
    expect(redAt(0.955)).toBe(skin[0])
  })
  it('tapers an inflated moving cuff without changing the upper arm or the adjacent torso', () => {
    const { surface, cameras, joints, samples } = fixture()
    const source = surface.positions
    for (let i = 0; i < source.length; i += 3) {
      // A silhouette moving outwards admits too much volume on one side.
      if (source[i] > 0.42 && source[i + 1] > 1 && source[i + 1] < 1.15) source[i] += (source[i] - 0.42) * 1.15
      else if (Math.abs(source[i]) < 0.14) source[i] += 0.21
    }
    const unaffected = (positions: Float32Array) => {
      const observed: number[] = []
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i + 1] > 1.2 || (positions[i] > 0 && positions[i] < 0.345 && positions[i + 1] > 1.05))
          observed.push(...positions.subarray(i, i + 3))
      }
      return observed
    }
    const radius = (positions: Float32Array) => {
      let max = 0
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] > 0.42 && positions[i + 1] > 1.02 && positions[i + 1] < 1.09)
          max = Math.max(max, Math.hypot(positions[i] - 0.42, positions[i + 2]))
      }
      return max
    }
    expect(radius(source)).toBeGreaterThan(0.07)
    cameras[0].moving = true
    expect(refineHands(surface, cameras, joints, samples)[0]).toHaveLength(21)
    expect(radius(surface.positions)).toBeLessThan(0.051)
    expect(unaffected(surface.positions)).toEqual(unaffected(source))
  })
  it('keeps the original geometry intact on repeated views or an implausible detection', () => {
    const { surface, joints, cameras, samples } = fixture()
    const original = surface.positions
    const invalid = samples.map((s) =>
      s.side ? { ...s, frame: 0 } : { ...s, points: s.points.map(() => s.points[0]) }
    )
    expect(refineHands(surface, cameras, joints, invalid)).toEqual([[], []])
    expect(surface.positions === original).toBe(true)
    expect(
      refineHands(
        surface,
        cameras,
        joints,
        samples.filter((s) => s.side === 1)
      ).map((h) => h.length)
    ).toEqual([0, 21])
  })
})

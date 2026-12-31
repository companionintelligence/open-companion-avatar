import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  MeshStandardMaterial,
  Scene,
  Skeleton,
  SkinnedMesh,
  Vector3
} from 'three'
import { describe, it, expect } from 'vitest'
import { strandGroom, attachGroom } from './scanHair'
import { extendHair } from './scanHairCapture'
import type { Camera } from './scanSurface'

function view(angle: number): Camera {
  const width = 340,
    height = 460
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) pixels.set([85 + (i % 4) * 13, 63, 42, 255], 4 * i)
  return {
    width,
    height,
    mask: new Uint8Array(width * height).fill(1),
    pixels,
    pose: [],
    cx: width / 2,
    cy: 230,
    sin: Math.sin(angle),
    cos: Math.cos(angle),
    distance: 5,
    scale: 220,
    hair: { x: 0, y: 0, width, confidence: new Uint8Array(width * width).fill(250) }
  }
}

// A long lock from the crown down past shoulder height. A second
// disjoint patch at the same colour simulates a false garment detection.
function curtain() {
  const xyz: number[] = [],
    norm: number[] = []
  for (let i = 0; i <= 65; i++)
    for (let j = 0; j < 12; j++) {
      xyz.push(0.008 * j - 0.04, 1.74 - 0.008 * i, 0.015)
      norm.push(0, 0, 1)
    }
  xyz.push(0.23, 1.19, 0)
  norm.push(0, 0, 1)
  return {
    fingerTags: new Float32Array(xyz.length / 3),
    splat: new Float32Array((xyz.length / 3) * 4),
    viewChecks: [],
    positions: new Float32Array(xyz),
    normals: new Float32Array(norm),
    indices: new Uint32Array(),
    uv: new Float32Array((xyz.length / 3) * 2),
    pixels: new Uint8ClampedArray(4),
    size: 1
  }
}

describe('Individual scan strands', () => {
  it('retains fine directional contrast in the measured hair surface under sparse strand geometry', () => {
    const mesh = curtain()
    mesh.size = 192
    mesh.pixels = new Uint8ClampedArray(mesh.size ** 2 * 4)
    for (let i = 0; i < mesh.size ** 2; i++) mesh.pixels.set([105, 63, 42, 255], i * 4)
    const ids: number[] = []
    for (let y = 0; y <= 11; y++)
      for (let x = 0; x <= 11; x++) {
        const i = (8 + y) * 12 + x
        mesh.uv.set([(0.5 + x) / 12, (0.5 + y) / 12], i * 2)
        if (x < 11 && y < 11) ids.push(i, i + 1, i + 12, i + 1, i + 13, i + 12)
      }
    mesh.indices = new Uint32Array(ids)
    strandGroom(mesh, [view(-0.42), view(0.42)])
    let across = 0,
      along = 0
    for (let y = 16; y < 176; y++)
      for (let x = 16; x < 176; x++) {
        const i = 4 * (y * mesh.size + x) + 1
        across += Math.abs(mesh.pixels[i] - mesh.pixels[i + 4])
        along += Math.abs(mesh.pixels[i] - mesh.pixels[i + 4 * mesh.size])
      }
    expect(across / 160 ** 2).toBeGreaterThan(0.6)
    expect(across).toBeGreaterThan(2 * along)
    expect(mesh.pixels[1]).toBe(63)
  })
  it('follows low-contrast horizontal fibres observed from opposing oblique views', () => {
    const frames = [view(-0.43), view(0.43)]
    for (const c of frames) {
      for (let i = 0; i < c.width * c.height; i++) {
        const v = Math.floor(i / c.width) % 4 < 2 ? 20 : 23
        c.pixels.set([v, v, v, 255], 4 * i)
      }
    }
    const g = strandGroom(curtain(), frames)!
    let swept = 0
    for (let first = 0; first < g.positions.length / 3; ) {
      let end = first + 1
      while (end < g.positions.length / 3 && g.uv[end * 2] === g.uv[first * 2]) end++
      const delta = new Vector3()
        .fromArray(g.positions, (end - 1) * 3)
        .sub(new Vector3().fromArray(g.positions, first * 3))
      if (Math.abs(delta.x) > 4 * Math.abs(delta.y)) swept++
      first = end
    }
    expect(swept).toBeGreaterThan(g.count * 0.72)
  })
  it('repairs a clipped subpixel crown facet only from independent hair views', () => {
    const mesh = curtain()
    mesh.size = 32
    mesh.pixels = new Uint8ClampedArray(mesh.size ** 2 * 4).fill(255)
    mesh.indices = new Uint32Array([0, 1, 12])
    for (let i = 0; i < 72; i++) {
      mesh.normals.set([0, 1, 0], 3 * i)
      mesh.uv.set([0.5 + (i % 2) * 0.001, 0.5], i * 2)
    }
    const a = view(-0.37),
      b = view(0.4)
    const centre = (16 * mesh.size + 16) * 4
    expect(strandGroom(mesh, [a, a])).toBeUndefined()
    expect(mesh.pixels[centre]).toBe(255)
    expect(strandGroom(mesh, [a, b])?.count).toBeGreaterThan(0)
    expect(mesh.pixels[centre]).toBeLessThan(150)
    expect(mesh.pixels[centre + 1]).toBeLessThan(80)
    expect(mesh.pixels[centre + 3]).toBe(255)
    expect(mesh.pixels[0]).toBe(255)
  })
  it('does not carry horizontal highlights across the lower edge of a short cut', () => {
    const frames = [view(Math.PI - 0.43), view(Math.PI + 0.43)]
    const mesh = curtain()
    mesh.positions = mesh.positions.slice(0, 3 * 26 * 12)
    for (let i = 2; i < mesh.positions.length; i += 3) mesh.normals[i] = -1
    for (const c of frames) {
      for (let i = 0; i < c.width * c.height; i++) {
        const v = Math.floor(i / c.width) % 4 < 2 ? 20 : 23
        c.pixels.set([v, v, v, 255], 4 * i)
      }
    }
    const g = strandGroom(mesh, frames)!
    let atNape = 0,
      across = 0
    for (let first = 0; first < g.positions.length / 3; ) {
      let end = first + 1
      while (end < g.positions.length / 3 && g.uv[end * 2] === g.uv[first * 2]) end++
      if (g.positions[first * 3 + 1] < 1.553) {
        atNape++
        if (Math.abs(g.positions[first * 3] - g.positions[(end - 1) * 3]) > 0.014) across++
      }
      first = end
    }
    expect(atNape).toBeGreaterThan(30)
    expect(across).toBeLessThan(atNape * 0.1)
  })
  it('extends the tight segmentation only through connected hair in the wider crop', () => {
    const head = { x: 8, y: 0, width: 16, confidence: new Uint8Array(256) }
    const wide = { x: 0, y: 0, width: 32, confidence: new Uint8Array(1024) }
    for (let y = 4; y < 16; y++) head.confidence[16 * y + 8] = 250
    for (let y = 11; y < 27; y++) wide.confidence[32 * y + 16] = 236
    wide.confidence[32 * 22 + 21] = 255
    const merged = extendHair(head, wide)
    expect(merged.width).toBe(32)
    expect(merged.confidence[32 * 6 + 16]).toBe(250)
    expect(merged.confidence[32 * 26 + 16]).toBe(236)
    expect(merged.confidence[32 * 22 + 21]).toBe(0)
  })
  it('follows long hair with closed, tapered curves and a bounded, repeatable colour atlas', () => {
    const source = curtain()
    const a = view(-0.39),
      b = view(0.43)
    expect(strandGroom(source, [a, a])).toBeUndefined()
    const g = strandGroom(source, [a, b])!
    const repeat = strandGroom(source, [a, b])!
    expect(g.count).toBeGreaterThan(500)
    expect(g.positions.every((x, i) => repeat.positions[i] === x)).toBe(true)
    expect(g.positions.length / 3).toBeLessThan(60000)
    expect(g.colors.length).toBeLessThanOrEqual(512 * 1024 * 4)
    expect(g.uv.length).toBe((g.positions.length * 2) / 3)
    expect(g.uv.every((v) => v > 0 && v < 1)).toBe(true)
    expect(g.positions.every((v, i) => i % 3 !== 0 || v < 0.11)).toBe(true)
    const p = (i: number) => new Vector3().fromArray(g.positions, i * 3)
    const edges = new Set<number>()
    const n = g.positions.length / 3
    for (let i = 0; i < g.indices.length; i++) {
      const a = g.indices[i],
        b = g.indices[i % 3 === 2 ? i - 2 : i + 1]
      if (!edges.delete(b * n + a)) edges.add(a * n + b)
    }
    expect(edges.size).toBe(0)
    let long = 0,
      lower = 0,
      count = 0
    const tint = new Set<number>()
    for (let start = 0; start < n; ) {
      let end = start + 1
      while (end < n && g.uv[end * 2] === g.uv[start * 2]) end++
      const from = p(start),
        to = p(end - 1)
      if (from.distanceTo(to) > 0.1) long++
      if (to.y < 1.32) lower++
      expect(p(start + 1).distanceTo(p(start + 2))).toBeGreaterThan(p(end - 2).distanceTo(p(end - 3)))
      const x = Math.floor(g.uv[2 * start] * 512),
        y = Math.floor((g.uv[2 * start + 1] * g.colors.length) / (4 * 512))
      const k = (y * 512 + x) * 4
      expect(g.colors[k]).toBeGreaterThan(g.colors[k + 2])
      expect(g.colors[k + 3]).toBe(255)
      tint.add(g.colors[k])
      count++
      start = end
    }
    expect(count).toBe(g.count)
    expect(tint.size).toBeGreaterThan(10)
    expect(lower).toBeGreaterThan(0)
    expect(long).toBeGreaterThan(0)
  })
  it('deforms the separate strand mesh with the source scan skeleton', () => {
    const scene = new Scene()
    const head = new Bone()
    head.name = 'Head'
    scene.add(head)
    const source = curtain()
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(source.positions, 3))
    const count = source.positions.length / 3
    g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count * 4), 4))
    g.setAttribute(
      'skinWeight',
      new BufferAttribute(
        Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
        4
      )
    )
    const body = new SkinnedMesh(g, new MeshStandardMaterial())
    body.name = 'Wolf3D_Body'
    scene.add(body)
    body.bind(new Skeleton([head]), new Matrix4())
    attachGroom(scene, undefined)
    expect(scene.getObjectByName('Studio_Strands')).toBeUndefined()
    attachGroom(scene, strandGroom(source, [view(0), view(0.5)]))
    const strands = scene.getObjectByName('Studio_Strands') as SkinnedMesh
    expect(strands.skeleton === body.skeleton).toBe(true)
    const before = strands.getVertexPosition(0, new Vector3())
    head.position.x = 0.2
    scene.updateMatrixWorld(true)
    expect(strands.getVertexPosition(0, new Vector3()).x - before.x).toBeCloseTo(0.2)
  })
})

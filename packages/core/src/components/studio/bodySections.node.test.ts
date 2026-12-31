import { readFileSync } from 'node:fs'
import { Texture, Vector3, type SkinnedMesh } from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { assemble } from './assemble'
import { measureBody, combineBody } from './bodyFit'
import {
  bodyViews,
  changeFace,
  fabricWidth,
  fabricHeight,
  importDesign,
  isDesign,
  legSections,
  mapHeight,
  mapWidth,
  start,
  torsoSections,
  type BodyFit,
  type BodyView
} from './design'

// Use pixel-exact synthetic masks. The legs are separate from the front,
// and overlap in a profile. The camera sees 400 pixels from nose to ankles.
function sample(view: BodyView, chest: number, waist: number) {
  const width = 256,
    height = 500
  const image = { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData
  const mask = new Float32Array(width * height)
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.1, z: 0, visibility: 1 }))
  const side = view === 'left' || view === 'right'
  for (const [i, span, y] of [
    [11, 46, 0.22],
    [13, 66, 0.34],
    [15, 78, 0.49],
    [23, 26, 0.5],
    [25, 26, 0.7],
    [27, 26, 0.9]
  ]) {
    for (let j = 0; j < 2; j++) {
      const direction = j === 0 ? 1 : -1
      points[i + j].x += (direction * (side ? 0 : view === 'front' ? span : -span)) / width
      points[i + j].y = y
      points[i + j].z = side ? direction * (view === 'left' ? -0.2 : 0.2) : 0
    }
  }
  for (let y = 0; y < height; y++) {
    const span = y < 170 ? chest : y < 262 ? waist : (y < 350 ? 36 : 24) + (side ? 10 : 0)
    const row = y * width
    for (const x of side || y < 262 ? [128] : [102, 154]) mask.fill(1, row + x - span / 2, row + x + span / 2)
  }
  return measureBody(image, points, mask)!
}

const design = (body: BodyFit) => ({
  ...start,
  fit: {
    chin: 0,
    eyeSize: 0,
    noseWidth: 0,
    mouthWidth: 0,
    lipHeight: 0,
    mouthLevel: 0,
    browLevel: 0,
    pixels: 'A'.repeat(mapWidth * mapHeight * 4),
    body
  }
})

async function load(loader: GLTFLoader, path: string) {
  loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
  const bytes = readFileSync(new URL('../../../../..' + path, import.meta.url))
  return loader.parseAsync(Uint8Array.from(bytes).buffer, '')
}

describe('Multi-angle body contours', () => {
  it('uses opposed views equally, without confusing a rear view with a front or counting gaps between legs', () => {
    const front = sample('front', 84, 74)
    const back = sample('back', 92, 78)
    const left = sample('left', 64, 56)
    const right = sample('right', 72, 60)
    expect([front, back, left, right].map((s) => s.view)).toEqual(bodyViews)
    expect(combineBody([back, left, right])).toBeUndefined()
    expect(combineBody([front])!.body.silhouette!.depths.every((n) => !n)).toBe(true)
    const { body } = combineBody([front, front, front, back, left, right, right])!
    expect(body).toMatchObject({ fronts: 3, backs: 1, profiles: 3 })
    const { widths, depths } = body.silhouette!
    expect([widths[2], widths[5], widths[9], widths[14]]).toEqual([2200, 1900, 900, 600])
    expect([depths[2], depths[5], depths[9], depths[14]]).toEqual([1700, 1450, 1150, 850])
  })

  it('bounds dimensions, camera counts and fixed-size fabric maps while retaining old designs', async () => {
    const { body } = combineBody([sample('front', 84, 74)])!
    const old = { ...body }
    delete old.silhouette
    expect(isDesign(design(old))).toBe(true)
    const map = 'A'.repeat(fabricWidth * fabricHeight * 4)
    const fabricMaps = Object.fromEntries(bodyViews.map((view) => [view, map]))
    const file = (body: BodyFit) => new File([' '.repeat(2 ** 21), JSON.stringify(design(body))], 'test.json')
    await expect(importDesign(file(old))).rejects.toThrow(/valid Avatar/)
    const imported = await importDesign(file({ ...body, backs: 8, profiles: 15, fabricMaps }))
    expect(imported.fit!.body!.fabricMaps!.left).toHaveLength(map.length)
    const shape = body.silhouette!
    for (const patch of [
      { backs: 9, profiles: 15 },
      { backs: -1 },
      { fabricMaps: {} },
      { fabricMaps: { foo: map } },
      { fabricMaps: { left: map.slice(1) } },
      { fabricMaps: { back: '!' + map.slice(1) } },
      { silhouette: { ...shape, widths: shape.widths.slice(1) } },
      { silhouette: { ...shape, depths: shape.depths.map(() => 4001) } },
      { silhouette: { ...shape, href: 'test' } }
    ])
      expect(isDesign(design({ ...body, ...patch } as BodyFit))).toBe(false)
  })

  for (const face of ['Cara', 'Greg'] as const) {
    it(`fits width and depth independently to ${face} while keeping bind pose, feet and controls`, async () => {
      const base = { ...changeFace(start, face), cape: true }
      const body: BodyFit = {
        fronts: 1,
        profiles: 1,
        arms: 0,
        shoulders: 0,
        waist: 0,
        hips: 0,
        knee: 0,
        depth: 0,
        silhouette: {
          widths: [...torsoSections.map(() => 3150), ...legSections.map(() => 1400)],
          depths: [...torsoSections.map(() => 950), ...legSections.map(() => 420)]
        }
      }
      const d = { ...base, fit: design(body).fit }
      const before = (await assemble(base, load)).gltf.scene
      const {
        gltf: { scene },
        style
      } = await assemble(d, load)
      for (const name of ['LeftEye', 'LeftFoot', 'RightFoot']) {
        const joint = scene.getObjectByName(name)!.getWorldPosition(new Vector3())
        expect(joint.distanceTo(before.getObjectByName(name)!.getWorldPosition(new Vector3()))).toBeLessThan(0.0001)
      }
      for (const part of ['Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom']) {
        const mesh = scene.getObjectByName(part) as SkinnedMesh
        const positions = mesh.geometry.attributes.position
        const old = (before.getObjectByName(part) as SkinnedMesh).geometry.attributes.position
        const top = part.endsWith('Top')
        let width = 0,
          depth = 0,
          priorWidth = 0,
          priorDepth = 0
        for (let i = 0; i < positions.count; i++) {
          const p = new Vector3().fromBufferAttribute(positions, i)
          if (i % 100 === 0) expect(mesh.getVertexPosition(i, new Vector3()).distanceTo(p)).toBeLessThan(0.0001)
          if (top ? Math.abs(p.y - 1.21) > 0.08 || Math.abs(old.getX(i)) > 0.19 : Math.abs(p.y - 0.54) > 0.12) continue
          width = Math.max(width, p.x)
          priorWidth = Math.max(priorWidth, old.getX(i))
          depth = Math.max(depth, p.z)
          priorDepth = Math.max(priorDepth, old.getZ(i))
        }
        expect(width).toBeGreaterThan(priorWidth + 0.003)
        expect(depth).toBeLessThan(priorDepth - 0.003)
      }
      const position = (scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh).geometry.attributes.position
      const rest = position.array.slice()
      style({ ...d, build: 70 })
      expect(position.array.some((v, i) => v !== rest[i])).toBe(true)
      style(d)
      expect(position.array.every((v, i) => v === rest[i])).toBe(true)
    })
  }
})

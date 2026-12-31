import { BufferGeometry, Float32BufferAttribute, Int16BufferAttribute } from 'three'
import { FaceLandmarker } from '@mediapipe/tasks-vision'
import { dynamicNormals } from './normals'
import { reconstruct, expandPortrait, portraitShape } from './photograph'
import projections from './headProjections.json'
import { captureHair } from './photoHair'
import { describe, expect, it } from 'vitest'
import { anchors, type Point } from './anchors'
import { changeFace, importDesign, detailWidth, detailHeight, isDesign, mapHeight, mapWidth, start } from './design'
import { fitFace } from './likeness'

// A synthetic head and flat field let us vary the position, proportions and texture
// independently, with no identifying photos in the test or model assets.
function fixture(face: Parameters<typeof anchors>[0] = 'Cara', angle = 0) {
  const size = 400
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < pixels.length; i += 4) pixels.set([203, 136, 103, 255], i)
  const image = { width: size, height: size, data: pixels } as ImageData
  const ref = anchors(face)
  ref[151] = { x: 0, y: -27, z: 0 }
  const points = ref.map(
    ({ x, y, z }): Point => ({
      x: 0.5 + (x * Math.cos(angle) - y * Math.sin(angle)) / size,
      y: 0.45 + (x * Math.sin(angle) + y * Math.cos(angle)) / size,
      z: z / size
    })
  )
  return { points, image }
}

describe('Local portrait fit', () => {
  it('preserves the normals of sub-millimetre features and restores degenerate faces', () => {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0.0004, 0, 0, 0, 0.0004, 0, 0, 0, 0], 3))
    g.setAttribute('normal', new Int16BufferAttribute([0, 32767, 0, 0, 32767, 0, 0, 32767, 0, 0, 32767, 0], 3, true))
    g.setIndex([0, 1, 2])
    const field = dynamicNormals(g)
    field.update()
    expect(g.attributes.normal.getZ(0)).toBeCloseTo(1)
    expect(g.attributes.normal.getY(3)).toBeCloseTo(1)
    field.restore()
    expect(g.attributes.normal.getY(0)).toBeCloseTo(1)
    const original = g.attributes.normal
    dynamicNormals(g)
    expect(g.attributes.normal).toBe(original)
  })

  it('registers a detailed portrait, transfers a masked short cut and verifies compressed data on import', async () => {
    const { image } = fixture()
    const raw = projections.Cara
    const points = Array.from({ length: 468 }, (_, i) => ({
      x: 200 + raw[i * 3] / 2,
      y: 180 + raw[i * 3 + 1] / 2,
      z: raw[i * 3 + 2] / 2
    }))
    points.push({ ...points[33] }, ...points.slice(0, 4), { ...points[263] })
    points[1].z -= 6
    const fit = await reconstruct('Cara', points, image, FaceLandmarker.FACE_LANDMARKS_TESSELATION, '#cb8867')
    const rgba = await expandPortrait(fit.pixels)
    expect(rgba.length).toEqual(detailWidth * detailHeight * 4)
    expect(rgba[3]).toBe(0)
    expect(rgba[(detailWidth * 300 + 256) * 4 + 3]).toBe(255)
    expect(fit.offsets).toHaveLength(1404)
    expect(fit.offsets![5]).toBeLessThan(-15)
    const other = fixture().image
    for (let i = 0; i < other.data.length; i += 4) other.data[i] = 75
    const changed = points.map((p) => ({ ...p }))
    changed[1].z += 5
    const combined = await reconstruct('Cara', points, image, FaceLandmarker.FACE_LANDMARKS_TESSELATION, '#cb8867', [
      { points: changed, image: other, yaw: 0.48, quality: 170 }
    ])
    expect(combined.views).toBe(2)
    expect(combined.offsets![5]).toBeGreaterThan(fit.offsets![5])
    expect(combined.pixels === fit.pixels).toBe(false)
    const rest = Float32Array.from([0, 1.599, 0.145, 0, 1.599, -0.04])
    portraitShape('Cara', fit.offsets!)(rest)
    expect(rest[2]).toBeGreaterThan(0.145)
    expect(rest[5]).toBeCloseTo(-0.04)
    const mask = new Float32Array(image.width * image.height)
    expect(captureHair(image, points, mask)).toBeUndefined()
    mask.fill(1, 0, 110 * image.width)
    const hair = captureHair(image, points, mask)!
    expect(hair.map).toHaveLength(320000)
    expect(isDesign({ ...start, hair: 'photo', fit })).toBe(false)
    fit.hairMap = hair.map
    const d = { ...start, hair: 'photo' as const, fit }
    const file = (design: unknown) => new File([JSON.stringify(design)], 'design.json')
    expect(await importDesign(file(d))).toMatchObject(d)
    expect(isDesign(changeFace(d, 'Brit'))).toBe(true)
    expect(changeFace(d, 'Brit').fit).toBeUndefined()
    for (const patch of [
      { offsets: [1] },
      { offsets: Array(1404).fill(-200) },
      { hairMap: 'data:bad' },
      { pixels: 'AAAA' }
    ])
      await expect(importDesign(file({ ...d, fit: { ...fit, ...patch } }))).rejects.toThrow()
  })

  it('normalizes roll, chooses a compatible rig and never adds a baked beard', () => {
    const { points, image } = fixture('Greg', 0.28)
    const fit = fitFace(start, points, image)
    expect(fit.face).toBe('Greg')
    expect(isDesign(fit)).toBe(true)
    expect(fit.skin).toBe(2)
    expect(fit.tone).toBe('#cb8867')
    expect(fit.fit!.pixels.length).toBe(mapWidth * mapHeight * 4)
    const beardless = fitFace(start, fixture('Brad').points, image)
    expect(beardless.face).not.toBe('Brad')
    expect(changeFace(fit, 'Cara').fit).toBeUndefined()
  })

  it('uses color from the irises, leaving the center of the pupil out', () => {
    const { image, points } = fixture()
    const tint = [80, 100, 132, 255]
    for (const i of [468, 473]) {
      const p = points[i]
      points[i + 1] = { ...p, x: p.x + 0.02 }
      points[i + 3] = { ...p, x: p.x - 0.02 }
      for (let dx = -7; dx <= 7; dx++)
        if (Math.abs(dx) > 3)
          image.data.set(
            tint,
            ((Math.round(p.y * image.height) + 1) * image.width + Math.round(p.x * image.width) + dx) * 4
          )
    }
    const fitted = fitFace(start, points, image)
    expect(fitted.iris).toBe('#506484')
    expect(isDesign({ ...fitted, iris: 'red' })).toBe(false)
    expect(isDesign({ ...fitted, tone: 'url(file.jpg)' })).toBe(false)
  })

  it('responds to landmark changes and keeps the facial texture bounded', () => {
    const { points, image } = fixture()
    const initial = fitFace(start, points, image)
    points[1].z -= 0.025
    points[152].y += 0.013
    const reshaped = fitFace(start, points, image)
    expect(reshaped.nose).toBeGreaterThan(initial.nose)
    expect(reshaped.fit!.chin).toBeGreaterThan(initial.fit!.chin)
    expect(isDesign(reshaped)).toBe(true)
    for (const patch of [
      { chin: 101 },
      { unknown: true },
      { pixels: reshaped.fit!.pixels.slice(1) },
      { pixels: '!' + reshaped.fit!.pixels.slice(1) }
    ])
      expect(isDesign({ ...reshaped, fit: { ...reshaped.fit, ...patch } })).toBe(false)
  })

  it('keeps skin detail and omits the eye, mouth opening and background from the transferable map', () => {
    const { points, image } = fixture()
    const input = fitFace(start, points, image)
    const dab = (id: number) => {
      const x = Math.round(points[id].x * image.width),
        y = Math.round(points[id].y * image.height)
      for (let j = y - 2; j <= y + 2; j++)
        for (let i = x - 2; i <= x + 2; i++) image.data.set([255, 255, 255, 255], (j * image.width + i) * 4)
    }
    dab(13)
    dab(468)
    image.data.fill(0, 0, 400)
    expect(fitFace(start, points, image).fit!.pixels).toBe(input.fit!.pixels)
    dab(101)
    expect(fitFace(start, points, image).fit!.pixels === input.fit!.pixels).toBe(false)
  })

  it('rejects missing landmarks, distant and nonfrontal faces', () => {
    const { points, image } = fixture()
    expect(() => fitFace(start, [], image)).toThrow('closer')
    expect(() =>
      fitFace(
        start,
        points.map((p) => ({ ...p, x: p.x / 4 })),
        image
      )
    ).toThrow('closer')
    points[1].x += 0.14
    expect(() => fitFace(start, points, image)).toThrow('front-facing')
  })
})

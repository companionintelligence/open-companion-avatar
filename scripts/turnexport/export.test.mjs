import { test, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readProfile, fitField } from './profile.mjs'
import { exportAvatar } from './export.mjs'
import { fitPrimitive, fitSkeleton } from './geometry.mjs'
import { faceDetail, paintAtlas } from './textures.mjs'
import { sharp } from '../sharp.mjs'

function job(t) {
  const dir = mkdtempSync(join(tmpdir(), 'turntable-test-'))
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const save = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data))
  mkdirSync(join(dir, 'fit'))
  const manifest = {
    format: 'companion.turntable',
    version: 1,
    consent: true,
    heightMeters: 1.83,
    hairColor: '#3456AB',
    outfitColor: '#775533'
  }
  save('job.json', manifest)
  save('fit/fit.json', { heightM: 1.83, hairColor: '#000011', shirtColor: '#000055' })
  return { dir, save, manifest }
}

test('capture colours take precedence, unconsented and stale jobs stop before rendering', async (t) => {
  const { dir, save, manifest } = job(t)
  expect(readProfile(dir).palette).toMatchObject({ hair: '#3456AB', outfit: '#775533' })
  save('job.json', { ...manifest, consent: false })
  await expect(exportAvatar(dir)).rejects.toThrow(/consented/)
  save('job.json', { ...manifest, heightMeters: 1.92 })
  expect(() => readProfile(dir)).toThrow(/height/)
  save('job.json', { ...manifest, hairColor: 'rgb(100,2,3)' })
  expect(() => readProfile(dir)).toThrow(/colour/)
})

test('an existing export cannot be replaced, and an uncertain portrait is not read', async (t) => {
  const { dir } = job(t)
  const folder = join(dir, 'export')
  mkdirSync(folder)
  const file = join(folder, 'avatar.glb')
  writeFileSync(file, 'keep')
  await expect(exportAvatar(dir)).rejects.toThrow(/already exists/)
  expect(readFileSync(file, 'utf8')).toBe('keep')
  expect(
    await faceDetail(dir, {
      pupils: [
        [0.5, 0.5],
        [0.53, 0.5]
      ]
    })
  ).toBeUndefined()
})

test('a portrait that is a link to another file is not read', async (t) => {
  const { dir } = job(t)
  try {
    symlinkSync(join(dir, 'job.json'), join(dir, 'fit', 'face.jpg'))
  } catch (error) {
    // Windows lets only administrators and people with Developer Mode on make a link to a file.
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    t.skip('Windows did not allow a link to a file')
  }
  await expect(
    faceDetail(dir, {
      pupils: [
        [0.33, 0.49],
        [0.66, 0.51]
      ]
    })
  ).rejects.toThrow(/local portrait/)
})

test('GNM residuals stay bounded, taper before the hairline, and leave the body alone', () => {
  const profile = { height: 1.723, fit: {} }
  const base = fitField(profile)
  const deltas = Array.from({ length: 81 }, () => [0, 0.012, 0.06])
  const warp = fitField({ ...profile, fit: { faceOffsets: { cols: 9, rows: 9, deltas } } })
  const center = [0, 1.6121, 0.04]
  const v = warp(center)
  expect(v[1] - base(center)[1]).toBeCloseTo(0.222 * 0.012, 6)
  expect(v[2] - base(center)[2]).toBeCloseTo(0.006, 6)
  for (const p of [
    [0.078, 1.61, 0.045],
    [0, 1.6, -0.021],
    [0.01, 0.99, 0.03]
  ])
    expect(warp(p)).toEqual(base(p))
  expect(() => fitField({ ...profile, fit: { faceOffsets: { cols: 9, rows: 9, deltas: [] } } })).toThrow(/offsets/)
})

test('morphs follow the warped neutral surface and preserve bone rotations', () => {
  const warp = fitField({ height: 1.81, fit: { headWidthM: 0.185, eyeDistanceRatio: 0.44, jawWidthRatio: 0.8 } })
  const point = [0.031, 1.544, 0.05],
    delta = [0.003, -0.008, 0.005],
    v = (a) => Float64Array.from(a)
  const mesh = fitPrimitive(
    {
      position: v(point),
      normal: v([0, 0, 1]),
      bind: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      targets: [{ position: v(delta), normal: v([0, 0.01, -0.00005]) }]
    },
    warp
  )
  const moved = warp(point.map((x, i) => x + delta[i]))
  for (const [i, x] of mesh.position.entries()) expect(x + mesh.targets[0].position[i]).toBeCloseTo(moved[i], 7)
  expect(Math.hypot(...mesh.normal)).toBeCloseTo(1, 7)
  const gltf = {
    nodes: [{ children: [1] }, { translation: point, rotation: [0, 0, 0, 1] }],
    scenes: [{ nodes: [0] }],
    skins: [{ joints: [1] }]
  }
  const [bind] = fitSkeleton(gltf, warp)
  expect(gltf.nodes[1].rotation).toEqual([0, 0, 0, 1])
  for (const [i, x] of mesh.position.entries()) expect(bind[12 + i]).toBeCloseTo(-x, 6)
})

test('garment and ponytail changes follow the capture silhouette without stretching hands or scalp', () => {
  const base = fitField({ height: 1.72, fit: {} })
  const fitted = fitField({ height: 1.72, fit: { waistWidthM: 0.27, hipWidthM: 0.364, tailLengthRatio: 0.5 } })
  for (const p of [
    [0.52, 1.04, 0.05],
    [0.075, 1.615, -0.04]
  ])
    expect(fitted(p)).toEqual(base(p))
  const hip = [0.145, 0.899, 0],
    waist = [0.14, 1.058, 0.05],
    tip = [-0.015, 1.498, -0.21]
  expect(fitted(hip)[0]).toBeGreaterThan(base(hip)[0])
  expect(fitted(waist)[0]).toBeLessThan(base(waist)[0])
  expect(fitted(tip)[1]).toBeLessThan(base(tip)[1])
})

test('a matching lit cheek preserves the original albedo, including the neck seam', async () => {
  const pixel = Buffer.from([218, 168, 142, 255])
  const tile = await sharp(pixel, { raw: { width: 1, height: 1, channels: 4 } })
    .png()
    .toBuffer()
  const images = ['f007_head_color', 'f007_body_color'].map((name) => ({ name, bufferView: 0 }))
  const source = { json: { images }, views: [tile] }
  async function samples(skin) {
    const atlas = await paintAtlas(source, { palette: { skin } })
    return Promise.all(atlas.map((image) => image.raw().toBuffer()))
  }
  expect(await samples('#bf8567')).toEqual([pixel, pixel])
  const [head, collar] = await samples('#845639')
  expect(head).toEqual(collar)
  expect(head[0]).toBeLessThan(pixel[0])
  expect(head[3]).toBe(255)
})

test('manual mouth marks deform the front lip region only and never duplicate the linear fit', () => {
  const height = 1.723
  const fit = { method: 'silhouette+manual', eyeRowRatio: 0.5, lipWidthRatio: 0.285, lipRowRatio: 0.793 }
  const base = fitField({ height, fit: {} })
  const unchanged = fitField({ height, fit })
  const corner = [0.02293, 1.54533, 0.04554]
  expect(unchanged(corner)).toEqual(base(corner))
  const moved = { ...fit, lipWidthRatio: 0.285 + 6 / 512, lipRowRatio: 0.793 + 6 / 512 }
  const warp = fitField({ height, fit: moved })
  expect(warp(corner)[0]).toBeGreaterThan(base(corner)[0])
  expect(warp(corner)[1]).toBeLessThan(base(corner)[1])
  for (const p of [
    [0, 1.6121, 0.045],
    [0.03, 1.543, -0.04],
    [0, 1, 0.045]
  ])
    expect(warp(p)).toEqual(base(p))
  const extreme = fitField({ height, fit: { ...fit, lipWidthRatio: 1, lipRowRatio: 1 } })
  expect(Math.abs(extreme(corner)[0] - base(corner)[0])).toBeLessThanOrEqual(0.003)
  expect(Math.abs(extreme(corner)[1] - base(corner)[1])).toBeCloseTo(0.003, 6)
  for (const method of ['silhouette+vision', 'silhouette+manual+gnm-linear'])
    expect(fitField({ height, fit: { ...moved, method } })(corner)).toEqual(base(corner))
  expect(() => fitField({ height, fit: { ...fit, lipWidthRatio: NaN } })).toThrow(/mouth/)
})

import { deflateSync } from 'node:zlib'
import { Bone, Group, Skeleton, SkinnedMesh } from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  crownHeight,
  crownWidth,
  detailHeight,
  detailWidth,
  hairViewHeight,
  hairViewWidth,
  importDesign,
  isDesign,
  start
} from './design'
import { addPhotoHair, captureHairView, hairCropSize, hairRegion } from './photoHair'

// The dark half is camera-left. Outside the mask is a bright background.
function crop() {
  const n = hairCropSize
  const data = new Uint8ClampedArray(n * n * 4).fill(255)
  const mask = new Float32Array(n * n)
  for (let y = -127; y < 35; y++) {
    for (let x = -90; x <= 90; x++) {
      const index = (y + n / 2) * n + x + n / 2
      const l = x < 0 ? 60 : 120
      data.set([l, l, l, 255], index * 4)
      mask[index] = 1
    }
  }
  return { image: { width: n, height: n, data } as ImageData, mask }
}

function solid(width: number, height: number, l: number) {
  const bytes = Buffer.alloc(width * height * 2, 255)
  for (let i = 0; i < bytes.length; i += 2) bytes[i] = l
  return bytes.toString('base64')
}

describe('Side and rear short-hair transfer', () => {
  it('uses the visible ear in profile, rejects reversed poses, small frames and unreliable landmarks', () => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.13, z: 0, visibility: 1 }))
    p[11].y = p[12].y = 0.24
    p[7].x = 0.438
    p[8].x = 0.562
    expect(hairRegion('back', p, 0.8, 1000, 1900)).toMatchObject({ x: 308, y: 43, size: hairCropSize })
    expect(hairRegion('back', p, 0.8, 250, 475)).toBeUndefined()
    p[7].x = 0.5
    p[0].x = 0.4
    p[8].visibility = 0.2
    expect(hairRegion('left', p, 0.8, 1000, 1900)?.x).toBe(308)
    expect(hairRegion('back', p, 0.8, 1000, 1900)).toBeUndefined()
    p[0].x = 0.6
    expect(hairRegion('left', p, 0.8, 1000, 1900)).toBeUndefined()
  })

  it('excludes pose background, cheeks, unsegmented pixels and long hair', () => {
    const { image, mask } = crop()
    const invisible = (hairCropSize / 2 - 8) * hairCropSize + hairCropSize / 2
    image.data[invisible * 4 + 3] = 0
    const packed = captureHairView(image, mask, 'left')!
    const pixels = Buffer.from(packed, 'base64')
    expect(pixels).toHaveLength(hairViewWidth * hairViewHeight * 2)
    const sample = (x: number, y: number) => {
      const i = ((y + 144) * hairViewWidth + x + hairViewWidth / 2) * 2
      return [pixels[i], pixels[i + 1]]
    }
    expect(sample(0, -8)).toEqual([0, 0])
    expect(sample(105, -45)).toEqual([0, 0])
    expect(sample(-65, 0)).toEqual([0, 0])
    expect(sample(65, 0)[1]).toBe(255)
    const nape = (hairCropSize / 2 + 105) * hairCropSize + hairCropSize / 2
    mask.fill(1, nape - 40, nape + 40)
    expect(captureHairView(image, mask, 'back')).toBeUndefined()
    mask.fill(0.55)
    expect(captureHairView(image, mask, 'back')).toBeUndefined()
  })

  it('recovers a connected rear hair region from a crown seed without copying the neck or background', () => {
    const { image, mask } = crop()
    const n = hairCropSize
    mask.fill(0, (n / 2 - 106) * n)
    const gap = n * (n / 2 - 14) + n / 2 + 21
    image.data[gap * 4 + 3] = 0
    for (let i = (n / 2 + 26) * n; i < n * n; i++) image.data.set([125, 78, 62, 255], i * 4)
    const packed = captureHairView(image, mask, 'back')
    expect(packed).toBeDefined()
    const pixels = Buffer.from(packed!, 'base64')
    const alpha = (x: number, y: number) => pixels[2 * ((y + 144) * hairViewWidth + x + hairViewWidth / 2) + 1]
    expect(alpha(21, -14)).toBe(0)
    expect(alpha(21, -30)).toBeGreaterThan(150)
    expect(alpha(0, 39)).toBe(0)
  })

  it('uses distinct side and rear pixels on the skinned shell and keeps the front hairline', () => {
    const { image, mask } = crop()
    const back = captureHairView(image, mask, 'back')!
    const root = new Group()
    const body = new SkinnedMesh()
    const head = new Bone()
    head.name = 'Head'
    root.add(body, head)
    body.bind(new Skeleton([head]))
    const atlas = new Uint8ClampedArray(1024 * 512 * 4)
    const canvas = { getContext: () => ({ createImageData: () => ({ data: atlas }), putImageData: () => {} }) }
    vi.stubGlobal('document', { createElement: () => canvas })
    try {
      addPhotoHair(body, 'Cara', solid(crownWidth, crownHeight, 137), {
        back,
        left: solid(hairViewWidth, hairViewHeight, 190),
        right: solid(hairViewWidth, hairViewHeight, 80)
      })
      const hair = root.getObjectByName('Studio_Hair') as SkinnedMesh
      expect(hair.skeleton).toBe(body.skeleton)
      const light = (x: number) => atlas[(203 * 1024 + x) * 4]
      expect([light(256), light(512), light(767)]).toEqual([80, 137, 190])
      expect(light(34)).toBeGreaterThan(light(989) + 85)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('imports only bounded side and back samples paired with a primary hair map', async () => {
    const side = solid(hairViewWidth, hairViewHeight, 127)
    const fit = {
      chin: 0,
      eyeSize: 0,
      noseWidth: 0,
      mouthWidth: 0,
      lipHeight: 0,
      mouthLevel: 0,
      browLevel: 0,
      offsets: Array(468 * 3).fill(0),
      pixels: deflateSync(Buffer.alloc(detailWidth * detailHeight * 4)).toString('base64'),
      hairMap: solid(crownWidth, crownHeight, 145)
    }
    expect(isDesign({ ...start, fit })).toBe(true)
    const design = { ...start, fit: { ...fit, hairViews: { left: side, back: side, right: side } } }
    const file = new File([' '.repeat(2 ** 21), JSON.stringify(design)], 'hair.json')
    const loaded = await importDesign(file)
    expect(loaded.fit?.hairViews?.back?.length).toBe(side.length)
    for (const hairViews of [{}, { front: side }, { left: side.slice(1) }, { right: '!' + side.slice(1) }])
      expect(isDesign({ ...start, fit: { ...fit, hairViews } })).toBe(false)
    expect(isDesign({ ...start, fit: { ...design.fit, hairMap: undefined } })).toBe(false)
  })
})

import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three'
import { expect, it, vi } from 'vitest'
import { createAvatar, disposeAvatar, people } from './index'
import {
  bakePortrait,
  compareSkin,
  compositePortrait,
  projectPortrait,
  validBake,
  type PortraitView,
} from './portraitBake'

// Two quadrilaterals with the same projection. The smaller occluder doesn't
// share the face island and becomes disjoint in the second camera.
function plane() {
  const g = new BufferGeometry()
  const vertices = [
    [0, 0, 0],
    [524, 0, 0],
    [524, 436, 0],
    [0, 436, 0],
    [245, 112, 0.02],
    [295, 112, 0.02],
    [295, 162, 0.02],
    [245, 162, 0.02],
  ]
  g.setIndex([0, 1, 2, 2, 3, 0, 4, 5, 6, 6, 7, 4])
  g.setAttribute('position', new Float32BufferAttribute(vertices.flat(), 3))
  g.setAttribute(
    'normal',
    new Float32BufferAttribute(
      vertices.flatMap(() => [0, 0, 1]),
      3,
    ),
  )
  g.setAttribute(
    'uv',
    new Float32BufferAttribute(
      vertices.flatMap(([x, y, z]) => (z ? [0, 0] : [(x + 1480) / 2048, 1 - (y + 840) / 2048])),
      2,
    ),
  )
  return g
}
function source(gain = 1): PortraitView {
  const width = 524,
    height = 436
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i += 4) {
      const light = (0.75 + (0.5 * y) / height) * gain
      const mark = x >= 284 && x < 289 && y >= 284 && y < 289 ? 0.64 : 1
      data[i] = 160 * light * mark
      data[i + 1] = 105 * light * mark
      data[i + 2] = 80 * light * mark
      data[i + 3] = 255
    }
  return {
    image: { width, height, data } as ImageData,
    landmarks: [],
    direction: { x: 0, y: 0, z: 1 },
  }
}
const project = (view: number, x: number, y: number, z: number) => ({ x: x + view * 5000 * z, y })
const key = (x: number, y: number) => 4 * (y * 524 + x)
it('checks camera depth, fills disoccluded skin from another view, and rejects backfaces', () => {
  const g = plane()
  const first = source(),
    second = source(0.68),
    away = source()
  away.direction.z = -1
  const sample = key(263, 135)
  const one = projectPortrait(g, [first], project)
  expect(one.pixels[sample + 3]).toBe(0)
  const two = projectPortrait(g, [first, second, away], project)
  expect(two.coverage[0]).toBeGreaterThan(70000)
  expect(two.coverage[1]).toBeGreaterThan(70000)
  expect(two.coverage[2]).toBe(0)
  expect(two.pixels[sample + 3]).toBeGreaterThan(195)
  expect(Math.abs(two.pixels[sample] - two.pixels[key(304, 135)])).toBeLessThan(8)
  expect(() => projectPortrait(g, [away], project)).toThrow(/visible skin/)
})

it('compares identical visible reference regions without fitting colour to the held-out image', () => {
  const view = source()
  const same = view.image.data.slice()
  same.fill(220)
  // A constant scene makes the expected raw camera error exact.
  view.image.data.fill(195)
  const match = view.image.data.slice()
  const result = compareSkin(plane(), view, project, same, match)
  expect(result.texels).toBeGreaterThan(1000)
  expect(result.baseMAE).toBeCloseTo(25)
  expect(result.fittedMAE).toBeCloseTo(0)
  view.image.data.fill(0)
  expect(() => compareSkin(plane(), view, project, same, match)).toThrow(/visible skin/)
})

it('suppresses broad lighting while retaining small local detail and protecting moving facial parts', () => {
  const image = source()
  const { pixels, tone } = projectPortrait(plane(), [image], project)
  expect(tone[0]).toBeGreaterThan(144)
  expect(tone[0]).toBeLessThan(178)
  expect(Math.abs(pixels[key(315, 125)] - pixels[key(315, 311)])).toBeLessThan(11)
  expect(pixels[key(286, 286)]).toBeLessThan(pixels[key(296, 286)] - 34)
  expect(pixels[key(235, 147) + 3]).toBe(0)
  expect(pixels[key(381, 218) + 3]).toBe(0)
  expect(pixels[key(399, 218) + 3]).toBeGreaterThan(100)
  expect(pixels[key(268, 2) + 3]).toBe(0)
  const base = new Uint8ClampedArray(2048 * 2048 * 4).fill(210)
  compositePortrait(base, pixels, tone)
  expect([...base.slice(0, 3)]).toEqual(tone)
  const mark = 4 * ((840 + 286) * 2048 + 1480 + 286)
  expect(base[mark]).toBeLessThan(base[0] - 30)
  expect(base[mark + 3]).toBe(210)
})

it('rejects a moving glint, shadow and colour cast while retaining a mark across exposures', () => {
  const g = plane()
  const photos = [source(), source(0.83), source(1.09)]
  const clean = projectPortrait(g, photos, project).pixels
  // Only one camera sees each lighting artifact. The final reflection
  // obscures the small pigmented mark at (286, 286) in that camera.
  const spots = [
    [0, 315, 274, 228, 172, 143],
    [1, 304, 309, 73, 48, 36],
    [2, 270, 265, 214, 112, 132],
    [0, 286, 286, 218, 162, 138],
  ]
  for (const [id, x, y, r, green, b] of spots)
    for (let j = y - 3; j <= y + 3; j++)
      for (let i = x - 3; i <= x + 3; i++) photos[id].image.data.set([r, green, b, 255], key(i, j))
  const { pixels } = projectPortrait(g, photos, project)
  const errors = spots.map(([, x, y]) => {
    const k = key(x, y)
    expect(pixels[k + 3]).toBeGreaterThan(210)
    return Math.max(...[0, 1, 2].map((c) => Math.abs(pixels[k + c] - clean[k + c])))
  })
  // The confidence-weighted average alone missed by 18, 27, 9 and 33 levels.
  expect(Math.max(...errors)).toBeLessThanOrEqual(4)
  expect(pixels[key(286, 286)]).toBeLessThan(pixels[key(296, 286)] - 34)
})

it('keeps the best view when two near-hidden samples agree on a different shade', () => {
  const g = plane()
  const face = source()
  const edge = source()
  const k = key(315, 274)
  for (let y = 271; y <= 277; y++)
    for (let x = 312; x <= 318; x++) edge.image.data.set([88, 58, 44, 12], key(x, y))
  const clean = projectPortrait(g, [face], project).pixels
  const { pixels } = projectPortrait(g, [edge, face, edge], project)
  expect(Math.abs(pixels[k] - clean[k])).toBeLessThan(10)
  expect(pixels[k + 3]).toBeGreaterThan(210)
})

it('matches broad skin colour across the patch boundary while retaining small markings', () => {
  const base = new Uint8ClampedArray(2048 * 2048 * 4).fill(150)
  const pixels = new Uint8ClampedArray(524 * 436 * 4)
  for (let y = 126; y < 310; y++)
    for (let x = 241; x < 321; x++) pixels.set([185, 150, 150, 255], key(x, y))
  pixels[key(263, 250)] = 126
  compositePortrait(base, pixels, [150, 150, 150])
  const sample = (x: number) => base[4 * ((840 + 250) * 2048 + 1480 + x)]
  // Interior hue differences should survive regrading even on smooth skin.
  expect(sample(281)).toBeGreaterThan(160)
  expect(Math.abs(sample(240) - sample(241))).toBeLessThan(11)
  expect(sample(264) - sample(263)).toBeGreaterThan(43)
})

it('cuts the source contours before reprojecting even if eyes and mouth are offset', () => {
  const image = source()
  const lm = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }))
  const loop = (ids: number[], cx: number, cy: number, rx: number, ry: number) =>
    ids.forEach((id, i) => {
      const theta = (2 * Math.PI * i) / ids.length
      lm[id] = { x: (cx + rx * Math.cos(theta)) / 524, y: (cy + ry * Math.sin(theta)) / 436 }
    })
  loop(
    [
      10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
      148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
    ],
    262,
    218,
    198,
    182,
  )
  loop(
    [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    271,
    304,
    9,
    14,
  )
  loop(
    [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
    405,
    223,
    9,
    15,
  )
  // The source mouth sits 19 pixels above the rig's neutral cleft.
  // A direct transfer would leave a second closed mouth on the upper lip.
  image.landmarks = lm
  const { pixels } = projectPortrait(plane(), [image], project)
  expect(pixels[key(271, 304) + 3]).toBe(0)
  expect(pixels[key(405, 223) + 3]).toBe(0)
  expect(pixels[key(308, 304) + 3]).toBeGreaterThan(200)
  const bands = [
    [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291],
    [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308],
    [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308],
    [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291],
  ]
  bands.forEach((line, band) =>
    line.forEach(
      (id, j) => (lm[id] = { x: [341, 357, 366, 382][band] / 524, y: (218 + (j - 5) * 9) / 436 }),
    ),
  )
  for (let y = 181; y < 255; y++)
    for (let x = 341; x < 382; x++) {
      const lip = x < 357 || x >= 366
      image.image.data.set(lip ? [196, 65, 63, 255] : [239, 235, 232, 255], key(x, y))
    }
  const fitted = projectPortrait(plane(), [image], project).pixels
  expect(fitted[key(365, 218) + 1]).toBeLessThan(81)
  expect(fitted[key(365, 218) + 3]).toBeGreaterThan(100)
  expect(fitted[key(381, 218) + 3]).toBe(0)
  expect(fitted[key(401, 218) + 3]).toBeGreaterThan(100)
  expect(fitted[key(354, 218) + 3]).toBeLessThan(85)

  // Offset the source lips onto an otherwise unobstructed portion of the
  // cheek. The outer band must not appear twice after lip registration.
  for (const id of new Set(bands.flat())) {
    lm[id].x -= 60 / 524
    lm[id].y += 72 / 436
  }
  const moved = projectPortrait(plane(), [image], project).pixels
  expect(moved[key(288, 290) + 3]).toBe(0)
  expect(moved[key(336, 290) + 3]).toBeGreaterThan(150)
})

it('projects the real rig into the sideways HM08 island from opposing camera positions', () => {
  const scene = createAvatar(people[0].recipe)
  try {
    const g = (scene.getObjectByName('Expression') as Mesh).geometry
    const eye = scene.getObjectByName('LeftEye')!.getWorldPosition(new Vector3())
    const views = [source(), source()]
    views.forEach((v, i) => (v.direction = { x: i ? 0.6 : -0.6, y: 0, z: 0.8 }))
    const { pixels, coverage } = projectPortrait(g, views, (i, x, y, z) => ({
      x: 262 + 1900 * (x * 0.8 - views[i].direction.x * (z - eye.z)),
      y: 191 - 1900 * (y - eye.y),
    }))
    for (const visible of coverage) expect(visible).toBeGreaterThan(30000)
    for (const row of [102, 334]) expect(pixels[key(277, row) + 3]).toBeGreaterThan(100)
  } finally {
    disposeAvatar(scene)
  }
})
function patchHeader() {
  const png = new Uint8Array(40)
  png.set([137, 80, 78, 71, 13, 10, 26, 10])
  png.set([73, 72, 68, 82], 12)
  const view = new DataView(png.buffer)
  view.setUint32(16, 524)
  view.setUint32(20, 436)
  const encode = () => 'data:image/png;base64,' + btoa(String.fromCharCode(...png))
  return { encode, view }
}

it('uses a lossless encoder for subpixel skin marks and the matching relief input', () => {
  const { encode } = patchHeader()
  const toDataURL = vi.fn(encode)
  vi.stubGlobal('ImageData', class {})
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ putImageData() {} }), toDataURL }),
  })
  try {
    const bake = bakePortrait(plane(), [source()], project)
    expect(toDataURL).toHaveBeenCalledWith('image/png')
    expect(validBake(bake)).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('rejects external locations, oversized data, invalid tone and mismatched dimensions', () => {
  const tone = [124, 81, 62]
  for (const patch of [
    'https://example.test/image.png',
    'data:image/svg+xml;base64,AAAA',
    'data:image/webp;base64,' + 'a'.repeat(1500000),
  ])
    expect(validBake({ patch, tone })).toBe(false)
  const { encode, view } = patchHeader()
  expect(validBake({ patch: encode(), tone: [-1, 2, 3] })).toBe(false)
  expect(validBake({ patch: encode(), tone })).toBe(true)
  view.setUint32(16, 8048)
  expect(validBake({ patch: encode(), tone })).toBe(false)
})

it('aligns a shared fine skin feature before mixing displaced views without filling occlusions', () => {
  const photos = [-2, 0, 2].map((offset) => {
    const image = source()
    if (offset) for (let k = 3; k < image.image.data.length; k += 4) image.image.data[k] = 219
    const data = image.image.data
    for (let y = 241; y < 291; y++)
      for (let x = 114; x < 169; x++) {
        const d = (x - offset - 142) ** 2 + (y + offset - 264) ** 2
        const mark = 1 - 0.21 * Math.exp(-d / 2.2)
        for (let c = 0; c < 3; c++) data[key(x, y) + c] *= mark
      }
    return image
  })
  const g = plane()
  const face = projectPortrait(g, [photos[1]], project).pixels
  const combined = projectPortrait(g, photos, project).pixels
  const contrast = (data: Uint8ClampedArray) => data[key(152, 264)] - data[key(142, 264)]
  expect(contrast(face)).toBeGreaterThan(23)
  expect(contrast(combined)).toBeGreaterThan(contrast(face) * 0.82)
  expect(combined[key(144, 262)] - combined[key(142, 264)]).toBeGreaterThan(20)
  expect(combined[key(271, 304) + 3]).toBeGreaterThan(140)
})

it('replaces a broad donor cheek stain inside measured skin and retains the donor outside', () => {
  const base = new Uint8ClampedArray(2048 * 2048 * 4).fill(160)
  const pixels = new Uint8ClampedArray(524 * 436 * 4)
  const atlas = (x: number, y: number) => 4 * ((840 + y) * 2048 + 1480 + x)
  for (let y = 206; y < 358; y++)
    for (let x = 218; x < 370; x++) {
      pixels.set([160, 160, 160, 233], key(x, y))
      if (Math.abs(y - 282) < 34 && Math.abs(x - 294) < 34)
        base.set([123, 112, 121, 255], atlas(x, y))
    }
  base.set([123, 112, 121, 255], atlas(410, 289))
  const regraded = base.slice()
  compositePortrait(regraded, new Uint8ClampedArray(pixels.length), [160, 160, 160])
  compositePortrait(base, pixels, [160, 160, 160])
  expect(base[atlas(294, 282) + 1]).toBeGreaterThan(137)
  expect(base[atlas(410, 289) + 1]).toBe(regraded[atlas(410, 289) + 1])
})

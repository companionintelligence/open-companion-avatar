import {
  DataTexture,
  NoColorSpace,
  MeshPhysicalMaterial,
  Scene,
  ShaderLib,
  type WebGLRenderer,
} from 'three'
import { expect, it, vi } from 'vitest'
import { humanForm } from './realBody'
import { eyes } from './realExpressionEyes'
import { people } from './portraits'
import { refineSkin } from './realSkin'

it('keeps the moving corneal glint tighter than sclera highlights without baking it into eye pigment', () => {
  const { points } = humanForm(new Scene(), people[4].recipe)
  vi.stubGlobal('Image', class {})
  try {
    const [geometry, material] = eyes(points, '#432a18')
    try {
      const finish = material.roughnessMap as DataTexture
      expect(finish).toBeInstanceOf(DataTexture)
      expect(finish.colorSpace).toBe(NoColorSpace)
      const { width, height, data } = finish.image
      const texel = (u: number, v: number) =>
        data![4 * (Math.floor(v * height) * width + Math.floor(u * width)) + 1]
      for (const at of [0.25, 0.75]) {
        expect(texel(at, 0.5)).toBeLessThan(texel(at + 0.184, 0.5) - 35)
        expect(texel(at, 0.5)).toBeGreaterThan(125)
      }
    } finally {
      geometry.dispose()
      material.map?.dispose()
      material.roughnessMap?.dispose()
      material.dispose()
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('varies fine pigmentation between skin sources and preserves measured skin and atlas borders', () => {
  const width = 524,
    height = 436
  const render = (seed: number, mask: boolean) => {
    const data = new Uint8ClampedArray(4 * width * height).fill(159)
    const canvas = {
      getImageData: () => ({ data }),
      putImageData: () => {},
    } as unknown as CanvasRenderingContext2D
    const photo = mask
      ? {
          pixels: new Uint8ClampedArray(data.length).fill(255),
          relief: new Float32Array(0),
          roughness: new Uint8ClampedArray(0),
        }
      : undefined
    refineSkin(canvas, false, photo, 52, seed)
    return data
  }
  const left = render(1, false)
  const right = render(4, false)
  expect(left.every((v, i) => v === right[i])).toBe(false)
  const repeat = render(1, false)
  expect(left.every((v, i) => v === repeat[i])).toBe(true)
  const measured = render(1, true),
    other = render(4, true)
  expect(measured.every((v, i) => v === other[i])).toBe(true)
  let peak = 0
  for (let i = 0; i < left.length; i++) {
    const x = (i >> 2) % width,
      y = (i >> 2) / width
    const d = Math.abs(left[i] - right[i])
    if (d && (i % 4 === 3 || x < 4 || x > width - 4 || y < 4 || y > height - 4))
      throw Error('Pigment reached an atlas border or the alpha channel')
    peak = Math.max(peak, d)
  }
  expect(peak).toBeGreaterThan(8)
  expect(peak).toBeLessThan(39)
})

it('keeps the PBR light response while filtering only the skin diffuse term', async () => {
  const { softenSkin } = await import('./realSkinScatter')
  const skin = new MeshPhysicalMaterial()
  const shader = { fragmentShader: ShaderLib.physical.fragmentShader }
  softenSkin(skin)
  skin.onBeforeCompile(shader as Parameters<typeof skin.onBeforeCompile>[0], {} as WebGLRenderer)
  expect(shader.fragmentShader).toContain('#define RE_Direct skinLight')
  expect(shader.fragmentShader).toContain('#include <lights_physical_pars_fragment>')
  expect(shader.fragmentShader).toContain('#include <normal_fragment_maps>')
  expect(shader.fragmentShader).not.toContain('accum.directSpecular')
  expect(skin.customProgramCacheKey()).not.toBe(new MeshPhysicalMaterial().customProgramCacheKey())
  skin.dispose()
})

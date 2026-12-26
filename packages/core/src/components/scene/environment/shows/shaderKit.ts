import {
  CustomBlending,
  Data3DTexture,
  DataTexture,
  LinearFilter,
  MathUtils,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Vector4,
  type IUniform,
  type ShaderMaterialParameters,
  type WebGLRenderer
} from 'three'
import { seededRandom } from '../../avatar/orb/orbRandom'
import { GRAIN } from '../grain'

export { GRAIN }

/**
 * Shared pieces for the shows of the scenes: fire, smoke, skies, portals.
 *
 * A show is a component here that `scenes/rooms.tsx` draws besides the room. It reads how strongly each thing is on from
 * `levels.ts`, whose numbers are uniforms, so most shows need no code of their own that runs every frame. What stands
 * still for a visitor who asked for less motion is then the same for all: `sceneTime`.
 */

/** What every show is given: whether this is a phone or a tablet, which gets fewer sparks and shorter loops. */
export interface ShowProps {
  small?: boolean
}

/** No show is touched by the visitor's pointer, or by the camera as it looks for walls. */
export const untouched = () => {}

/**
 * `renderOrder` for what one can see through. The avatar's hair is drawn at 0 to 19: what is always behind them comes
 * before it, and shows between the strands. What can be in front of them comes after it.
 */
export const behindAvatar = -5
export const beforeAvatar = 20

/**
 * Noise. `hash` and `noise` are arithmetic, for vertex shaders and for a few looks. Where a fragment needs many, read
 * `noisePicture` instead: it repeats every 1.0, and has four kinds that have nothing to do with each other.
 *
 * The three hashes are from "Hash without Sine" (shadertoy.com/view/4djSRW, MIT, (c) 2014 David Hoskins).
 */
export const NOISE = /* glsl */ `
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash13(vec3 q) { q = fract(q * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
vec3 hash31(float p) { vec3 q = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
/** Soft noise from 0 to 1. */
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`

/**
 * The end of every fragment shader of a show: the app's tone curve and colours, each as the target of the moment needs
 * it, and the grain.
 */
export const FINISH = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${GRAIN}
`

/**
 * Points and lines are measured in dots, so they need to know how many there are from the lower edge of the picture to
 * its upper one. `measure` is their `onBeforeRender`: each eye of a headset, and each picture that the app draws, has a
 * height of its own.
 */
export function pointSize(): { tall: IUniform<number>; measure: (gl: WebGLRenderer) => void } {
  const tall = { value: 720 }
  const view = new Vector4()
  return {
    tall,
    measure: (gl) => {
      tall.value = gl.getCurrentViewport(view).w
    }
  }
}

/** Where each of `count` places along a side is on a grid that goes round: the seats before and after it, and how far between. */
const along = (count: number, cells: number) =>
  Array.from({ length: count }, (_, n) => {
    const at = (n / count) * cells
    const seat = Math.floor(at)
    return { before: seat, after: (seat + 1) % cells, share: MathUtils.smoothstep(at - seat, 0, 1) }
  })

/** As bytes, and spread out: sums of noise crowd round the middle. */
function bytesOf(sums: Float64Array): Uint8Array {
  const bytes = new Uint8Array(sums.length)
  for (let i = 0; i < sums.length; i++) bytes[i] = Math.round(255 * Math.min(1, Math.max(0, (sums[i] - 0.5) * 1.7 + 0.5)))
  return bytes
}

const sides = 256
let noise: IUniform<DataTexture> | undefined

/** Four soft noises in one picture, each with three sizes in it. All shows share it, and it is never put away. */
export function noisePicture(): IUniform<DataTexture> {
  if (noise) return noise
  const random = seededRandom(20261225)
  const sizes = [8, 16, 32]
  const grids = Array.from({ length: 4 }, () =>
    sizes.map((cells) => Float32Array.from({ length: cells * cells }, random))
  )
  const sums = new Float64Array(sides * sides * 4)
  sizes.forEach((cells, k) => {
    const places = along(sides, cells)
    const loud = [0.57, 0.29, 0.14][k]
    grids.forEach((sized, kind) => {
      const seats = sized[k]
      let at = kind
      for (const y of places) {
        const [low, high] = [y.before * cells, y.after * cells]
        for (const x of places) {
          const below = seats[low + x.before] * (1 - x.share) + seats[low + x.after] * x.share
          const above = seats[high + x.before] * (1 - x.share) + seats[high + x.after] * x.share
          sums[at] += (below * (1 - y.share) + above * y.share) * loud
          at += 4
        }
      }
    })
  })
  const picture = new DataTexture(bytesOf(sums), sides, sides, RGBAFormat)
  picture.wrapS = picture.wrapT = RepeatWrapping
  picture.minFilter = picture.magFilter = LinearFilter
  picture.needsUpdate = true
  return (noise = { value: picture })
}

const depth = 32
let volume: IUniform<Data3DTexture> | undefined

/**
 * The same in three dimensions, for flames and smoke that a ray goes through: `sampler3D`, repeats every 1.0. Two sizes
 * of noise are in each of its four kinds, so two looks at it, one four times finer, make a cloud.
 */
export function noiseVolume(): IUniform<Data3DTexture> {
  if (volume) return volume
  const random = seededRandom(20261226)
  const sizes = [4, 8]
  const grids = Array.from({ length: 4 }, () => sizes.map((cells) => Float32Array.from({ length: cells ** 3 }, random)))
  const sums = new Float64Array(depth ** 3 * 4)
  sizes.forEach((cells, k) => {
    const places = along(depth, cells)
    const loud = [0.65, 0.35][k]
    grids.forEach((sized, kind) => {
      const seats = sized[k]
      let at = kind
      for (const z of places)
        for (const y of places) {
          // The four rows of seats round this row of places, and what each counts.
          const [a, b] = [(z.before * cells + y.before) * cells, (z.before * cells + y.after) * cells]
          const [c, d] = [(z.after * cells + y.before) * cells, (z.after * cells + y.after) * cells]
          const [p, q] = [(1 - y.share) * (1 - z.share), y.share * (1 - z.share)]
          const [r, s] = [(1 - y.share) * z.share, y.share * z.share]
          for (const { before, after, share } of places) {
            const near = seats[a + before] * p + seats[b + before] * q + seats[c + before] * r + seats[d + before] * s
            const next = seats[a + after] * p + seats[b + after] * q + seats[c + after] * r + seats[d + after] * s
            sums[at] += (near * (1 - share) + next * share) * loud
            at += 4
          }
        }
    })
  })
  const picture = new Data3DTexture(bytesOf(sums), depth, depth, depth)
  picture.format = RGBAFormat
  picture.wrapS = picture.wrapT = picture.wrapR = RepeatWrapping
  picture.minFilter = picture.magFilter = LinearFilter
  picture.needsUpdate = true
  return (volume = { value: picture })
}

/**
 * A material for light and smoke. Its colour is already multiplied by its cover: with an alpha of 0 it only adds light,
 * with an alpha of 1 it hides what is behind it, and anything between is a glowing smoke. So one material does both, and
 * nothing has to be sorted. `gl_FragColor` ends in `FINISH`.
 */
export const showMaterial = (parameters: ShaderMaterialParameters): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    ...parameters
  })

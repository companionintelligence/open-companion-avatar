import {
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  SRGBColorSpace
} from 'three'
import type { HumanOutfit } from './humanOutfit'

// Both torso charts use chest-height coordinates. The cape occupies a single
// chart, with no cuts in the cloth. Work in sRGB for the authored dye colours.
type Dye = [number, number, number]
function channels(hex: string): Dye {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}
function weave(size: number, paint: (u: number, v: number, tick: number) => Dye) {
  const texels = new Uint8ClampedArray(4 * size * size)
  let seed = 139
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const k = 4 * (i + j * size)
      const pixel = paint((i + 0.5) / size, (j + 0.5) / size, j)
      // Interleaved warp and weft with a deterministic variation in the yarn.
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const light = 1 + ((i + (j >> 1)) % 3 === 0 ? 0.043 : -0.022) + 0.08 * (seed / 4294967296 - 0.5)
      for (let c = 0; c < 3; c++) texels[k + c] = pixel[c] * light
      texels[k + 3] = 255
    }
  const map = new DataTexture(new Uint8Array(texels.buffer), size, size)
  map.colorSpace = SRGBColorSpace
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}
export function hem(outfit: HumanOutfit) {
  return outfit === 'vest' ? 0.507 : outfit === 'cape' ? 0.444 : 0.453
}
export function topMaterial(outfit: HumanOutfit, color: string, accent: string) {
  const body = channels(color),
    trim = channels(accent)
  const edge: Dye = [31, 34, 39]
  const light: Dye = [239, 231, 207]
  const map = weave(1024, (u, v, tick) => {
    const x = (u - 0.5) * 0.6,
      a = Math.abs(x),
      front = v < 0.5,
      y = 0.42 + ((v * 2) % 1) * 0.46
    const h = y - hem(outfit)
    let color = body,
      shade = 1
    if (outfit === 'jersey') {
      // Contrast raglan shoulder, double chest sash and framed back number.
      const sash = y - 0.692 - x * 0.43
      if (a > 0.056 + (0.819 - y) * 0.58 && y > 0.655) shade = 0.67
      if (front && a < 0.136 && (Math.abs(sash) < 0.018 || Math.abs(sash + 0.027) < 0.003)) color = trim
      if (front && Math.abs(sash - 0.024) < 0.0028) color = light
      const digitX = x < 0 ? x + 0.034 : x - 0.034
      if (
        !front &&
        y > 0.625 &&
        y < 0.73 &&
        (Math.abs(digitX) < 0.007 || (y > 0.699 && Math.abs(y - 0.721 + digitX * 1.05) < 0.009))
      )
        color = trim
    } else if (outfit === 'cape') {
      const band = Math.abs(y - 0.704 - a * 0.77)
      if (front && a < 0.11 && (band < 0.009 || Math.abs(band - 0.02) < 0.002)) color = trim
      if (front && y > 0.71 + a * 0.77) shade = 0.73
      if (a > 0.083) shade *= 0.7
      const jewel = Math.abs(y - 0.717) + a * 1.45
      if (front && jewel < 0.035) color = jewel > 0.026 ? edge : jewel > 0.013 ? trim : light
      if (y > 0.55 && y < 0.573) {
        color = Math.abs(y - 0.5615) < 0.0085 ? edge : trim
        if (front && a < 0.017 && (a > 0.013 || Math.abs(y - 0.5615) > 0.006)) color = trim
      }
    } else if (outfit === 'apron') {
      color = light
      if (a > 0.098) shade = 0.87
      if (front && a < 0.054 + (0.714 - y) * 0.22 && y <= 0.714 && y > 0.581) {
        color = body
        if (y > 0.71 || a > 0.051 + (0.714 - y) * 0.22) shade = 0.81
        if (x > 0.013 && x < 0.044 && Math.abs(y - 0.686) < 0.009) color = trim
      }
      if (Math.abs(a - 0.046) < 0.005 && y > 0.705) color = trim
      if (Math.abs(y - 0.591) < 0.008 && a < 0.13) color = trim
    } else {
      const vest = outfit === 'vest'
      if (vest) {
        const seam = Math.abs((((y + 0.2 * a) / 0.036) % 1) - 0.5)
        shade = 0.845 + 0.2 * Math.sqrt(seam * 2)
        if (seam < 0.055) shade *= 0.68
        if (a > 0.079) shade *= 0.68
      } else {
        const line = y - 0.716 - 0.19 * a
        if (line > 0.005) shade = 0.73
        if (Math.abs(line) < 0.005) color = trim
        if (Math.abs(line + 0.011) < 0.0013) color = light
      }
      if (front) {
        const welt = y - 0.588 - (a - 0.05) * 1.5
        if (a > 0.036 && a < 0.067 && Math.abs(welt) < 0.011) color = Math.abs(welt) > 0.007 ? trim : edge
        if (a < 0.0034) color = a < 0.0014 && tick % 4 < 2 ? light : edge
        if (a > 0.005 && a < 0.0059 && tick % 6 < 4) color = trim
        if (a < 0.0022 && y > 0.757 && y < 0.772) color = trim
        if (x > 0.026 && x < 0.062 && Math.abs(y - 0.693) < 0.009) {
          color = edge
          if (Math.abs(y - 0.693) < 0.004 && x > 0.03 && x < 0.058 && (x * 310) % 1 < 0.66) color = trim
        }
      }
    }
    if (h < 0.016) {
      shade = 0.68 + (tick % 3) * 0.044
      if (h > 0.011 && h < 0.014) color = trim
    }
    return [color[0] * shade, color[1] * shade, color[2] * shade]
  })
  const material = new MeshStandardMaterial({
    map,
    vertexColors: true,
    roughness: outfit === 'vest' ? 0.57 : 0.84,
    metalness: 0
  })
  material.name = 'Tailored_' + outfit
  return material
}
export function drapeMaterial(color: string, accent: string, apron: boolean) {
  const base = channels(color),
    trim = channels(accent)
  const map = weave(512, (u, v) => {
    const a = Math.abs(u - 0.5)
    const border = Math.min(0.5 - a, (1 - v) * 2)
    if (apron) {
      if (border < 0.01 || v < 0.025) return trim
      if (a < 0.35 && v > 0.184 && v < 0.47) {
        if (v < 0.195 || ((a > 0.337 || v > 0.464 || a < 0.007) && (v * 154) % 1 < 0.68)) return trim
        return [base[0] * 0.81, base[1] * 0.81, base[2] * 0.81]
      }
      return base
    }
    if ((border > 0.012 && border < 0.027) || (border > 0.043 && border < 0.048)) return trim
    const badge = a + Math.abs(v - 0.29) * 1.7
    if ((badge > 0.153 && badge < 0.17) || (badge > 0.094 && badge < 0.106) || badge < 0.038) return trim
    return base
  })
  const material = new MeshStandardMaterial({
    map,
    side: DoubleSide,
    roughness: 0.68,
    metalness: 0
  })
  material.name = apron ? 'Apron' : 'Mantle'
  return material
}

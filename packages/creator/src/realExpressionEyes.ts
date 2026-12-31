import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  MeshPhysicalMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { animateSkinNormals } from './realSkinNormals'

// Vertex IDs of the outer lid margins in HM08. Keep the tear duct bare.
export const lids = [
  {
    side: 'Left',
    sign: 1,
    upper: [6886, 6844, 6841, 6838, 6785, 6784, 6790, 6793, 6796, 6799, 6802, 6805],
    lower: [6837, 11695, 6834, 6831, 6828, 6825, 6820, 6817, 6814, 11693, 6811],
  },
  {
    side: 'Right',
    sign: -1,
    upper: [102, 60, 57, 54, 1, 0, 6, 9, 12, 15, 18, 21],
    lower: [53, 5080, 50, 47, 44, 41, 36, 33, 30, 5078, 27],
  },
] as const

const smooth = MathUtils.smoothstep
const sq = (v: number) => v * v

// Each eye has its own iris, collarette and capillaries. Keep reflections
// out of the colour texture so that the lights and viewer position drive them.
function irisMap(hex: string) {
  const size = 256
  const pixels = new Uint8Array(2 * size * size * 4)
  // Reuse the same UVs on the gaze morph so the sharper tear-film lobe
  // travels with the iris. Avoid creating image maps for headless fitting.
  const finish = typeof Image !== 'undefined' ? new Uint8Array(pixels.length) : null
  const rgb = new Color(hex).convertLinearToSRGB().toArray()
  const random = sequence()
  for (let y = 0, i = 0; y < size; y++)
    for (let x = 0; x < 2 * size; x++) {
      const u = ((x % size) + 0.5 - size * 0.5) / (size * 0.18),
        v = (y + 0.5 - size * 0.5) / (size * 0.18)
      const r = Math.hypot(u, v),
        a = Math.atan2(v, u) + (x >= size ? 2.38 : 0)
      const pupil = smooth(r + 0.005 * Math.cos(21 * a), 0.341, 0.392)
      const sclera = smooth(r, 0.938, 1.085)
      const grain = random() - 0.5
      const rim = 1 - 0.66 * smooth(r + grain * 0.03, 0.81, 0.983)
      let fibres = 0,
        ring = 0,
        vessel = 0
      if (r < 1.085) {
        const curve = a + 0.034 * Math.sin(6 * a + 4 * r) + 0.012 * Math.cos(19 * a - 6 * r)
        fibres =
          0.133 * Math.cos(48 * curve - 2 * r) +
          0.11 * Math.sin(79 * curve) +
          0.095 * Math.sin(127 * a + 5 * r) +
          0.105 * Math.cos(27 * a - 6 * r) * Math.sin(12 * r) +
          0.136 * grain
        const band = 0.551 + 0.034 * Math.cos(13 * a) + 0.035 * Math.sin(29 * curve)
        ring = Math.exp(-sq((r - band) / 0.059))
        // Small dark openings between stromal fibres around the collarette,
        // and interrupted contraction furrows near the limbus.
        const holes = smooth(Math.cos(curve * 43 + 0.8 * Math.sin(a * 22)), 0.28, 0.94)
        const crypt = Math.exp(-sq((r - band - 0.056) / 0.096)) * holes
        const furrow = Math.sin((r + 0.009 * Math.sin(13 * a)) * 92) * smooth(r, 0.67, 0.84)
        fibres -= 0.33 * crypt + 0.079 * furrow * smooth(Math.sin(6 * a), -0.8, 0.32)
      } else {
        const bend = 2.1 * Math.sin(4 * a + 7 * r) + Math.cos(6 * a + 13 * r)
        vessel = Math.max(0, Math.sin(29 * a + bend)) ** 36 * smooth(r, 1.13, 1.99)
      }
      // Branching temporal/nasal vessels approach the limbus from the
      // canthi. Keep the fine branches off the cornea and avoid a regular
      // radial pattern around the iris.
      if (r > 1 && Math.abs(v) < 1.4) {
        const depth = Math.abs(u)
        const phase = (x >= size ? 3.9 : 1.7) + (u > 0 ? 5.8 : 0)
        const branch = v + 0.058 * Math.sin(10 * depth + phase + 7 * v)
        const path = branch + 0.095 * Math.cos(5 * depth + phase)
        const arc = (z: number) => Math.exp(-sq(z * 41))
        const fork = Math.max(0, 1.83 - depth)
        vessel =
          0.33 * vessel +
          smooth(r, 1.07, 1.66) *
            (arc(path - 0.29) +
              0.78 * arc(branch + 0.19 + 0.14 * fork) +
              0.61 * arc(path - 0.29 + 0.31 * fork) +
              0.42 * arc(branch - 0.005))
      }
      const glow = 0.936 - 0.206 * MathUtils.clamp(v, -1, 1) + fibres
      const haze = Math.exp(-sq((r - 1.07) / 0.115))
      for (let j = 0; j < 3; j++) {
        const pigment = rgb[j] * glow + 0.062 * ring * (2 - j)
        const body = (1 - pupil) * (0.034 + 0.008 * j) + pupil * pigment * rim
        const white =
          0.755 -
          0.013 * j -
          vessel * (j === 0 ? 0.014 : 0.118) +
          0.015 * grain -
          haze * (0.126 - 0.036 * j)
        const tone = body * (1 - sclera) + white * sclera
        pixels[i++] = MathUtils.clamp(Math.round(255 * tone), 0, 255)
      }
      pixels[i++] = 255
      if (finish) {
        // glTF roughness occupies G. Use the same map in the metalness
        // slot to avoid an extra image when exporting metallic-roughness.
        finish[i - 4] = 255
        finish[i - 3] = 164 + 74 * smooth(r, 0.72, 1.43) + 10 * grain
        finish[i - 1] = 255
      }
    }
  const map = new DataTexture(pixels, 2 * size, size)
  map.colorSpace = SRGBColorSpace
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  const roughness = finish ? new DataTexture(finish, 2 * size, size) : null
  if (roughness) {
    roughness.magFilter = LinearFilter
    roughness.minFilter = LinearMipmapLinearFilter
    roughness.generateMipmaps = true
    roughness.needsUpdate = true
  }
  return { map, roughness }
}

// Sample the actual lid curves in face space, including the slant of a
// fitted eye. Contact shadow falls away in millimetres from the lash line.
function margin(p: Float32Array, ids: readonly number[], sign: number) {
  const sorted = Array.from(ids).sort((a, b) => sign * (p[3 * a] - p[3 * b]))
  return (x: number) => {
    const next = sorted.findIndex((id) => sign * (p[3 * id] - x) > 0)
    if (next <= 0) return p[3 * sorted[next === 0 ? 0 : sorted.length - 1] + 1]
    const a = 3 * sorted[next - 1],
      b = 3 * sorted[next]
    return MathUtils.lerp(p[a + 1], p[b + 1], (x - p[a]) / (p[b] - p[a]))
  }
}

const point = (p: Float32Array, id: number) => new Vector3().fromArray(p, 3 * id)

export function eyes(points: Float32Array, iris: string): [BufferGeometry, MeshPhysicalMaterial] {
  const geo = new BufferGeometry(),
    pos: number[] = [],
    uv: number[] = [],
    index: number[] = [],
    color: number[] = []
  const columns = 52,
    rows = 36,
    count = (columns + 1) * (rows + 1)
  geo.morphAttributes.position = []
  for (const { side, sign, upper, lower } of lids) {
    const upperLid = margin(points, upper, sign),
      lowerLid = margin(points, lower, sign)
    const top = point(points, upper[4]),
      bottom = point(points, lower[4])
    const center = top.clone().lerp(bottom, 0.5)
    const end = point(points, upper[11]),
      start = point(points, upper[0])
    const width = Math.max(0.006, Math.abs(end.x - center.x))
    const tilt = MathUtils.clamp(
      (sign * (end.y - start.y)) / Math.max(0.01, Math.abs(end.x - start.x)),
      -0.25,
      0.25,
    )
    const height = Math.max(0.003, top.y - bottom.y)
    const depth = Math.max(0.003, center.z - end.z)
    const radius = MathUtils.clamp(width * 0.477, 0.00535, 0.0069)
    // A convex corneal cap fitted to the socket and the lateral canthus.
    // The moving patch tapers off inside the lids for continuous gaze.
    const cx = -sign * 0.00029,
      cy = height * 0.074
    function surface(x: number, y: number, gazeX = 0, gazeY = 0) {
      const nx = (sign * x) / width
      const sides =
        nx > 0
          ? Math.min(depth, 0.004) * nx * nx + Math.max(0, depth - 0.004) * nx ** 3
          : 0.0054 * nx * nx
      const ny = (y - tilt * x) / height
      const retreat =
        0.004 * smooth(-ny, 0.36, 0.84) +
        0.003 * smooth(ny, 0.62, 1.2) +
        0.003 * smooth(Math.abs(nx), 0.7, 1.12)
      // Keep the sclera fixed in its socket. Only the small convex dome
      // covering the iris follows the pupil when the gaze moves.
      const d2 = sq((x - cx - gazeX) / radius) + sq((y - cy - gazeY) / radius)
      const dome = 0.0011 * sq(Math.max(0, 1 - 0.76 * d2))
      return center.z - 0.00143 - retreat - sides + dome - 27 * y * y
    }
    const base = pos.length / 3
    const close = new Float32BufferAttribute(2 * count * 3, 3)
    close.name = 'eyeBlink' + side
    geo.morphAttributes.position.push(close)
    const gaze = [
      ['In', -sign * radius * 0.82, 0],
      ['Out', sign * radius * 0.82, 0],
      ['Up', 0, radius * 0.54],
      ['Down', 0, -radius * 0.52],
    ] as const
    const targets = gaze.map(([dir]) => {
      const attr = new Float32BufferAttribute(2 * count * 3, 3)
      attr.name = 'eyeLook' + dir + side
      geo.morphAttributes.position!.push(attr)
      return attr
    })
    for (let row = 0; row <= rows; row++)
      for (let col = 0; col <= columns; col++) {
        const u = (2 * col) / columns - 1,
          v = (2 * row) / rows - 1
        const x = u * width * 1.18,
          y = v * 0.013
        const z = surface(x, y)
        const i = pos.length / 3
        pos.push(center.x + x, center.y + y, z)
        close.setXYZ(i, 0, 0, -0.0024)
        uv.push(
          (sign > 0 ? 0.25 : 0.75) + 0.09 * MathUtils.clamp((x - cx) / radius, -2.68, 2.68),
          0.5 + (0.18 * (y - cy)) / radius,
        )
        const above = upperLid(center.x + x) - (center.y + y)
        const below = center.y + y - lowerLid(center.x + x)
        const socket = Math.max(
          0.12,
          (1 - 0.51 * smooth(Math.abs(x) / width, 0.28, 1)) *
            (0.18 + 0.82 * smooth(above, 0.0004, 0.0052)) *
            (0.44 + 0.56 * smooth(below, 0, 0.0027)),
        )
        const duct = smooth((-sign * x) / width, 0.52, 0.89)
        color.push(
          socket * (1 + 0.11 * duct),
          socket * (1 - 0.48 * duct),
          socket * (1 - 0.4 * duct),
        )
        if (i >= base + columns + 1 && col > 0)
          index.push(i - columns - 2, i - columns - 1, i - 1, i - 1, i - columns - 1, i)
        const mask = (1 - smooth(Math.abs(u), 0.29, 1)) * (1 - smooth(Math.abs(v), 0.32, 1))
        gaze.forEach(([, dx, dy], k) => {
          const tx = dx * mask,
            ty = dy * mask
          targets[k].setXYZ(i, tx, ty, surface(x + tx, y + ty, dx, dy) - z)
        })
      }
  }
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new Float32BufferAttribute(color, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()
  animateSkinNormals(geo)
  const { map, roughness } = irisMap(iris)
  return [
    geo,
    new MeshPhysicalMaterial({
      map,
      roughnessMap: roughness,
      metalnessMap: roughness,
      vertexColors: true,
      // Standard glTF keeps a broad wet reflection. KHR_materials_clearcoat
      // adds a small, high-frequency glint that moves with the corneal dome.
      roughness: roughness ? 0.397 : 0.29,
      ior: 1.38,
      clearcoat: 0.52,
      clearcoatRoughness: 0.158,
    }),
  ]
}

function sequence() {
  let seed = 173
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

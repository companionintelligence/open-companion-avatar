import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three'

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

// A single iris map for both eyes. Fiber contrast changes at the
// collarette and fades into the limbus at the outer edge.
function irisMap(hex: string) {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  const tint = new Color(hex).convertLinearToSRGB()
  const rgb = tint.toArray()
  const random = sequence()
  for (let y = 0, i = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5 - size * 0.5) / (size * 0.18),
        v = (y + 0.5 - size * 0.5) / (size * 0.18)
      const r = Math.hypot(u, v),
        a = Math.atan2(v, u)
      const pupil = smooth(r, 0.396, 0.442)
      const sclera = smooth(r, 0.96, 1.06)
      const rim = 1 - 0.61 * smooth(r, 0.79, 0.98)
      const curve = a + 0.024 * Math.sin(6 * a + 4 * r) + 0.012 * Math.cos(19 * a - 6 * r)
      const fibers =
        0.17 * Math.cos(48 * curve - 2 * r) +
        0.14 * Math.sin(79 * curve) +
        0.11 * Math.sin(127 * a + 5 * r) +
        0.14 * (random() - 0.5)
      const ring = Math.exp(-sq((r - 0.56 - 0.044 * Math.cos(14 * a)) / 0.08))
      const glow = 0.95 - 0.296 * Math.max(-1, Math.min(1, v)) + fibers
      const window = Math.exp(-sq((u + 0.32) / 0.147) - sq((v - 0.094) / 0.126))
      const glint = Math.exp(-sq((u - 0.39) / 0.083) - sq((v - 0.08) / 0.078))
      const shine = Math.min(
        1,
        window * 3.68 +
          glint * 1.16 +
          0.09 * Math.exp(-sq((v - 0.26) / 0.14) - sq((u + 0.25) / 0.59)),
      )
      const blood = Math.max(0, Math.sin(39 * a + 3 * Math.cos(r * 4))) ** 30 * smooth(r, 1.08, 2.2)
      for (let j = 0; j < 3; j++) {
        const pigment = rgb[j] * glow + 0.064 * ring * (2 - j)
        const body = (1 - pupil) * (0.042 + 0.009 * j) + pupil * pigment * rim
        const white = 0.713 - 0.012 * j - blood * j * 0.042 + 0.009 * (random() - 0.5)
        const tone = body * (1 - sclera) + white * sclera
        pixels[i++] = MathUtils.clamp(Math.round(255 * (tone + (1 - tone) * shine)), 0, 255)
      }
      pixels[i++] = 255
    }
  const map = new DataTexture(pixels, size, size)
  map.colorSpace = SRGBColorSpace
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

const point = (p: Float32Array, id: number) => new Vector3().fromArray(p, 3 * id)

export function eyes(points: Float32Array, iris: string): [BufferGeometry, MeshStandardMaterial] {
  const geo = new BufferGeometry(),
    pos: number[] = [],
    uv: number[] = [],
    index: number[] = [],
    color: number[] = []
  const columns = 40,
    rows = 26,
    count = (columns + 1) * (rows + 1)
  geo.morphAttributes.position = []
  for (const { side, sign, upper, lower } of lids) {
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
    const radius = MathUtils.clamp(width * 0.469, 0.0052, 0.0069)
    // A convex corneal cap fitted to the socket and the lateral canthus.
    // The moving patch tapers off inside the lids for continuous gaze.
    function surface(x: number, y: number) {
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
      return center.z - 0.00123 - retreat - sides + 0.055 * y - 25 * y * y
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
          0.5 + (0.18 * (x + sign * 0.00029)) / radius,
          0.5 + (0.18 * (y - height * 0.06)) / radius,
        )
        const socket = Math.max(
          0.12,
          1 -
            0.68 * smooth(Math.abs(x) / width, 0.29, 0.91) -
            0.66 * smooth((y - tilt * x) / height, 0.06, 0.43) -
            0.25 * smooth((tilt * x - y) / height, 0.28, 0.48),
        )
        const duct = smooth((-sign * x) / width, 0.55, 0.95)
        color.push(
          socket * (1 + 0.11 * duct),
          socket * (1 - 0.36 * duct),
          socket * (1 - 0.32 * duct),
        )
        if (i >= base + columns + 1 && col > 0)
          index.push(i - columns - 2, i - columns - 1, i - 1, i - 1, i - columns - 1, i)
        const mask = (1 - smooth(Math.abs(u), 0.29, 1)) * (1 - smooth(Math.abs(v), 0.32, 1))
        gaze.forEach(([, dx, dy], k) => {
          const tx = dx * mask,
            ty = dy * mask
          targets[k].setXYZ(i, tx, ty, surface(x + tx, y + ty) - z)
        })
      }
  }
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new Float32BufferAttribute(color, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setIndex(index)
  return [
    geo,
    new MeshStandardMaterial({
      map: irisMap(iris),
      vertexColors: true,
      roughness: 0.214,
    }),
  ]
}

function sequence() {
  let seed = 173
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

import {
  BufferAttribute,
  BufferGeometry,
  type Color,
  Mesh,
  MeshPhysicalMaterial,
  Vector3,
} from 'three'

const { sin, cos, PI } = Math
const turn = 2 * PI
const smooth = (x: number) => x * x * (3 - 2 * x)

// The outer fibres use real, independently curved solids. Three vertices per
// cross-section keep even the coils inside one 16-bit index buffer. No lines,
// billboard orientation, transparency, UV map or custom shader is needed.
export function strandGroom(
  dye: Color,
  centre: Vector3,
  clear?: (p: Vector3) => Vector3,
  bind?: (path: Vector3[]) => void,
  name: 'HairFibres' | 'HairWisps' = 'HairFibres',
) {
  const capacity = 65535
  const positions = new Float32Array(3 * capacity)
  const normals = new Float32Array(3 * capacity)
  const colors = new Float32Array(3 * capacity)
  const indices = new Uint16Array(6 * capacity)
  let vertices = 0,
    cursor = 0,
    count = 0
  const axis = new Vector3(),
    normal = new Vector3(),
    sideways = new Vector3()
  const ring = new Vector3(),
    cross = new Vector3(),
    tip = new Vector3()
  // Independent streams avoid perfect pairs when both layers grow from
  // the same guide. A wisp uses a finer shaft and remains close to its lock.
  const wisp = name === 'HairWisps'
  let seed = wisp ? 0x7e9215 : 0x9b3457
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  // Rotation-minimizing frames prevent the triangular cross-section from
  // flipping as the tangent turns through the crown or a coil.
  function frame(path: Vector3[], i: number, initial: Vector3) {
    axis.subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(0, i - 1)])
    if (axis.lengthSq() < 1e-16) axis.set(0, 1, 0)
    axis.normalize()
    if (!i) normal.copy(initial)
    normal.addScaledVector(axis, -axis.dot(normal))
    if (normal.lengthSq() < 1e-8) {
      if (Math.abs(axis.x) < 0.8) normal.set(1, 0, 0)
      else normal.set(0, 0, 1)
      normal.addScaledVector(axis, -axis.dot(normal))
    }
    normal.normalize()
    sideways.crossVectors(axis, normal)
  }

  function fibre(path: Vector3[], fine = false) {
    const n = path.length
    if (clear) path.forEach(clear)
    if (vertices + 3 * n > capacity) throw new RangeError('Hair fibre budget exceeded.')
    bind?.(path)
    const base = vertices
    const phase = random() * turn
    const width = wisp
      ? (0.000043 + random() * 0.000035) * (fine ? 0.82 : 1)
      : (0.000099 + random() * 0.000083) * (fine ? 0.78 : 1)
    const variation = 0.55 + 1.8 * random() ** 2
    const warmth = random() * 0.26 - 0.13
    const root = path[0].clone().sub(centre).normalize()
    for (let i = 0; i < n; i++) {
      frame(path, i, root)
      const t = i / (n - 1)
      // Thickest above the follicle, then taper towards the free tip.
      const radius =
        width *
        (0.78 + 0.22 * Math.min(1, t * 6)) *
        (1 - 0.91 * smooth(Math.max(0, (t - 0.56) / 0.44)))
      const lum =
        variation * (0.28 + 0.83 * smooth(Math.min(1, t * 4)) + 0.085 * sin(phase + t * 7))
      for (let side = 0; side < 3; side++) {
        const angle = phase + (turn * side) / 3
        ring.copy(normal).multiplyScalar(cos(angle)).addScaledVector(sideways, sin(angle))
        const j = vertices * 3
        tip.copy(path[i]).addScaledVector(ring, radius).toArray(positions, j)
        ring.toArray(normals, j)
        colors[j] = Math.min(1, dye.r * lum * (1 + warmth))
        colors[j + 1] = Math.min(1, dye.g * lum)
        colors[j + 2] = Math.min(1, dye.b * lum * (1 - warmth))
        if (i > 0) {
          const a = vertices - 3
          const b = side === 2 ? a - 2 : a + 1
          indices[cursor++] = a
          indices[cursor++] = b
          indices[cursor++] = a + 3
          indices[cursor++] = a + 3
          indices[cursor++] = b
          indices[cursor++] = b + 3
        }
        vertices++
      }
    }
    indices[cursor++] = base
    indices[cursor++] = base + 2
    indices[cursor++] = base + 1
    indices[cursor++] = vertices - 3
    indices[cursor++] = vertices - 2
    indices[cursor++] = vertices - 1
    count++
  }

  // Grow a neighbouring fibre along an authored guide. Displacement in
  // both transverse directions separates the curves within a clump. Short
  // wisps have their own growth pattern at the hairline.
  function follow(guide: Vector3[], width: number, samples = guide.length) {
    const initial = guide[0].clone().sub(centre).normalize()
    const loose = random() < 0.23
    const end = wisp ? 0.91 + 0.09 * random() : 0.81 + 0.19 * random()
    const offset = (random() - 0.5) * width * 0.75
    const phase = random() * turn
    const frizz = (loose ? 0.0036 : 0.00104) * random() * (wisp ? 0.74 : 1)
    const rise = wisp
      ? 0.00045 + random() * (loose ? 0.0055 : 0.00175)
      : 0.00085 + random() * (loose ? 0.0065 : 0.0028)
    const waves = turn * (0.98 + random() * 0.84)
    const path: Vector3[] = []
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1),
        p = t * end * (guide.length - 1)
      const j = Math.floor(p)
      const mid = guide[j].clone().lerp(guide[j + 1], p - j)
      frame(guide, j, initial)
      cross.subVectors(mid, centre)
      cross.y = Math.max(0, cross.y)
      cross.normalize()
      const lift = rise * sin(PI * t * 0.91)
      mid.addScaledVector(cross, lift)
      mid.addScaledVector(sideways, offset * (0.1 + t) + frizz * t * sin(phase + waves * t))
      mid.addScaledVector(normal, frizz * t * cos(phase + waves * t))
      path.push(mid)
    }
    fibre(path)
  }

  function finish() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions.slice(0, vertices * 3), 3))
    geometry.setAttribute('normal', new BufferAttribute(normals.slice(0, vertices * 3), 3))
    geometry.setAttribute('color', new BufferAttribute(colors.slice(0, vertices * 3), 3))
    geometry.setIndex(new BufferAttribute(indices.slice(0, cursor), 1))
    const mesh = new Mesh(
      geometry,
      new MeshPhysicalMaterial({
        vertexColors: true,
        roughness: wisp ? 0.44 : 0.515,
        specularIntensity: wisp ? 0.62 : 0.43,
      }),
    )
    mesh.name = name
    mesh.userData.fibres = count
    return mesh
  }

  return { follow, fibre, finish }
}

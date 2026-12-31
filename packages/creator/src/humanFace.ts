import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  type Scene,
  type BufferAttribute,
  type Skeleton
} from 'three'
import type { View } from './humanMask'
import { faceFit, type FaceFit } from './humanFaceFit'
import { faceMesh, sculpt, type Corner } from './humanFaceMesh'
import { displace } from './humanFaceMorph'
export { humanExpressions, humanFaceTracks, poseHumanFace } from './humanFaceMotion'

function skin(vertices: Corner[], triangles: number[], height: number) {
  const geometry = new BufferGeometry()
  geometry.setIndex(triangles)
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      vertices.flatMap((p) => [p.x * height, p.y * height, p.z * height]),
      3
    )
  )
  geometry.setAttribute(
    'skinIndex',
    new Uint16BufferAttribute(
      vertices.flatMap((p) => p.joints),
      4
    )
  )
  geometry.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(
      vertices.flatMap((p) => p.weights),
      4
    )
  )
  geometry.morphTargetsRelative = true
  return geometry
}
function bind(
  scene: Scene,
  name: string,
  geometry: BufferGeometry,
  skeleton: Skeleton,
  material: MeshStandardMaterial,
  targets: Map<string, Float32Array>
) {
  geometry.morphAttributes.position = Array.from(targets, ([key, values]) => {
    const target = new Float32BufferAttribute(values, 3)
    target.name = key
    return target
  })
  const mesh = new SkinnedMesh(geometry, material)
  mesh.name = name
  scene.add(mesh)
  mesh.bind(skeleton)
}

// Between the actual lip edges, build a recessed oral cavity with bands
// for gums, enamel and tongue. Everything folds into the slit at rest.
function oralCavity(
  scene: Scene,
  skeleton: Skeleton,
  fit: FaceFit,
  height: number,
  vertices: Corner[],
  seam: number[][],
  targets: Map<string, Float32Array>
) {
  if (!seam.length) return
  const rows = [
    [0, 0, '#441c25'],
    [0.055, 0.027, '#59242a'],
    [0.072, 0.032, '#aa8c82'],
    [0.223, 0.04, '#e4d2bd'],
    [0.267, 0.065, '#31151c'],
    [0.58, 0.102, '#190d13'],
    [0.73, 0.086, '#58272e'],
    [0.842, 0.062, '#873845'],
    [0.891, 0.039, '#511e28'],
    [1, 0, '#59202a']
  ] as const
  const teeth = rows.map((q) => new Color(q[2]))
  const colors: number[] = [],
    indices: number[] = [],
    corners: Corner[] = []
  const columns = new Map<number, number>()
  const source: {
    upper: number
    lower: number
    t: number
    d: number
    tongue: number
    cut: number
  }[] = []
  for (const [u0, l0, u1, l1] of seam) {
    function column(upper: number, lower: number) {
      if (columns.has(upper)) return columns.get(upper)!
      const p = vertices[upper],
        start = corners.length
      const u = (p.px - fit.mouth.x) / fit.lipRadius
      const cut = Math.max(0, 1 - u * u)
      // Individual incisors have short, softly rounded edges. The dental
      // arch recedes toward the mouth corners behind the moving lips.
      const notch = Math.abs(Math.cos((u * 3.2 + u * u * u * 0.7) * Math.PI)) ** 8
      const edge = 0.024 * cut - 0.039 * notch
      const tongueRidge = Math.exp(-(((Math.abs(u) - 0.2) / 0.24) ** 2))
      columns.set(upper, start)
      rows.forEach(([t, d], row) => {
        // Slight recession while closed, leaving the photographed lips intact.
        corners.push({ ...p, z: p.z - 0.12 * d * fit.scale * cut })
        const shade = row === 2 || row === 3 ? 0.82 * (1 - Math.abs(u) ** 2 * 0.61) * (0.98 - 0.45 * notch) : 1
        colors.push(...teeth[row].clone().multiplyScalar(Math.max(0.1, shade)).toArray())
        source.push({
          upper,
          lower,
          t: row === 3 || row === 4 ? t + edge : row === 6 || row === 7 ? t - 0.066 * tongueRidge : t,
          d: row === 2 || row === 3 ? d + 0.032 * (1 - cut) : d,
          tongue: row === 6 || row === 7 ? 1 : row === 5 ? 0.72 : 0,
          cut
        })
      })
      return start
    }
    const a = column(u0, l0),
      b = column(u1, l1)
    for (let j = 1; j < rows.length; j++) indices.push(a + j - 1, a + j, b + j - 1, b + j - 1, a + j, b + j)
  }
  const cavity = skin(corners, indices, height)
  cavity.setAttribute('color', new Float32BufferAttribute(colors, 3))
  cavity.setAttribute(
    'normal',
    new Float32BufferAttribute(
      corners.flatMap(() => [0, 0, 1]),
      3
    )
  )
  const oral = new Map<string, Float32Array>()
  for (const [key, shift] of targets) {
    if (!/^(viseme_|mouth|jaw|tongue|cheek|nose)/.test(key)) continue
    const a = new Float32Array(source.length * 3)
    source.forEach(({ upper, lower, t, d, tongue, cut }, i) => {
      for (let k = 0; k < 3; k++) a[i * 3 + k] = (1 - t) * shift[upper * 3 + k] + t * shift[lower * 3 + k]
      const gap = shift[upper * 3 + 1] - shift[lower * 3 + 1]
      a[i * 3 + 2] -= Math.max(0, gap) * d * 2.45
      if (tongue && /^(tongueOut|viseme_(TH|DD|nn|kk|I|E))$/.test(key)) {
        const advance = key === 'tongueOut' ? 0.235 : key === 'viseme_TH' ? 0.06 : key === 'viseme_kk' ? -0.018 : 0.01
        a[i * 3 + 2] += fit.scale * height * cut * advance * tongue
        // Tongue tip contacts the incisors on dental and alveolar sounds.
        const lift = key === 'viseme_DD' || key === 'viseme_nn' ? 0.275 : 0.18
        a[i * 3 + 1] += Math.max(0, gap) * lift * tongue
      }
    })
    oral.set(key, a)
  }
  bind(
    scene,
    'CapturedMouth',
    cavity,
    skeleton,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.61 }),
    oral
  )
}

export function addHumanFace(scene: Scene, front: View, height: number) {
  const body = scene.getObjectByName('CapturedBody')
  if (!(body instanceof SkinnedMesh) || scene.getObjectByName('CapturedFace')) return 'none'
  const fit = faceFit(front)
  const cut = faceMesh(body.geometry, front, height, fit)
  if (!cut) return 'none'
  const { vertices, triangles, seam, remainder } = cut
  body.geometry.dispose()
  body.geometry = remainder
  const fade = sculpt(vertices, fit, front)
  const geometry = skin(vertices, triangles, height)
  geometry.setAttribute(
    'uv',
    new Float32BufferAttribute(
      vertices.flatMap((p) => [p.u, p.v]),
      2
    )
  )
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal as BufferAttribute
  const targets = new Map<string, Float32Array>()
  vertices.forEach((p, i) => {
    // Preserve the original scan normals at the shared boundary.
    const t = fit.found ? 0.68 * fade[i] : 0
    const nx = p.nx * (1 - t) + normals.getX(i) * t,
      ny = p.ny * (1 - t) + normals.getY(i) * t,
      nz = p.nz * (1 - t) + normals.getZ(i) * t
    const norm = Math.hypot(nx, ny, nz)
    if (norm < 1e-7) normals.setXYZ(i, 0, 0, 1)
    else normals.setXYZ(i, nx / norm, ny / norm, nz / norm)
    const weight = fit.scale * height * fade[i]
    if (weight <= 0) return
    const deltas = displace(fit, p.px, p.y, p.lower)
    for (const key in deltas) {
      const [x, y, z] = deltas[key]
      if (!targets.has(key)) targets.set(key, new Float32Array(vertices.length * 3))
      const v = targets.get(key)!
      v[3 * i] = weight * x
      v[3 * i + 1] = weight * y
      v[3 * i + 2] = weight * z
    }
  })
  bind(scene, 'CapturedFace', geometry, body.skeleton, body.material, targets)
  oralCavity(scene, body.skeleton, fit, height, vertices, seam, targets)
  return fit.found ? 'landmarks' : 'estimated'
}

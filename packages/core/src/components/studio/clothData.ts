import { MathUtils, Vector3, type SkinnedMesh, type Object3D } from 'three'
import { layerDistance } from '../../../studio-assets/CompanionClothPortable.mjs'
import { frameOf, type Design } from './design'
import { rowSize } from './cape'

export function isGarment(obj: Object3D): obj is SkinnedMesh {
  return !!(obj as SkinnedMesh).isSkinnedMesh && /^(Wolf3D_Outfit_(Top|Bottom)|Studio_Cape)$/.test(obj.name)
}

const fabrics = {
  Cotton: { stretch: 0.82, bend: 0.19, drag: 0.982, pressure: 7.5, tether: 0.032 },
  Silk: { stretch: 0.74, bend: 0.055, drag: 0.971, pressure: 11, tether: 0.016 },
  Denim: { stretch: 0.95, bend: 0.48, drag: 0.958, pressure: 4.5, tether: 0.072 }
}
const capsules: [string, string, number][] = [
  ['Hips', 'Spine2', 0.164],
  ['LeftArm', 'RightArm', 0.11],
  ['LeftUpLeg', 'RightUpLeg', 0.127],
  ['Spine2', 'Neck', 0.137],
  ['LeftUpLeg', 'LeftLeg', 0.109],
  ['RightUpLeg', 'RightLeg', 0.109],
  ['LeftLeg', 'LeftFoot', 0.079],
  ['RightLeg', 'RightFoot', 0.079],
  ['LeftArm', 'LeftForeArm', 0.074],
  ['RightArm', 'RightForeArm', 0.074],
  ['LeftForeArm', 'LeftHand', 0.061],
  ['RightForeArm', 'RightHand', 0.061],
  ['LeftHand', 'LeftHandMiddle3', 0.065],
  ['RightHand', 'RightHandMiddle3', 0.065]
]

// The scene's extras describe the simulation in terms of ordinary glTF data.
// A particle refers to its bind vertex (POSITION, NORMAL, JOINTS_0, WEIGHTS_0).
// Pairs index particles. Their lengths come from the bind positions, in metres.
function panel(mesh: SkinnedMesh, face: Design['face']) {
  const g = mesh.geometry
  const { position } = g.attributes
  const columns = mesh.name === 'Studio_Cape' ? rowSize : 0
  const top = mesh.name.endsWith('_Top')
  const origin = frameOf(face).eyes
  const points: Vector3[] = []
  const vertices: number[] = []
  const inverseMass: number[] = []
  const cells = new Map<string, number>()
  // Weld UV seams and integrate a coarse lattice on dense fitted meshes. Apply
  // the resulting displacement to all source vertices, keeping texture detail.
  const particleByVertex = Array.from({ length: position.count }, (_, i) => {
    const key = columns
      ? String(i)
      : [position.getX(i), position.getY(i), position.getZ(i)].map((x) => Math.round(x / 0.034)).join('/')
    const id = cells.get(key)
    if (id !== undefined) return id
    const point = new Vector3().fromBufferAttribute(position, i)
    const hang = origin - point.y
    const side = MathUtils.smoothstep(Math.abs(point.x), 0.13, 0.29)
    const mass = columns
      ? Number(i >= columns)
      : top
        ? MathUtils.smoothstep(hang, 0.23, 0.55) * (0.35 + 0.65 * side) +
          0.65 * MathUtils.smoothstep(hang, 0.47, 0.66) * (1 - side)
        : MathUtils.smoothstep(hang, 0.66, 1.1)
    cells.set(key, points.length)
    vertices.push(i)
    inverseMass.push(Math.min(mass, 1))
    points.push(point)
    return points.length - 1
  })
  // A captured garment shares its border with the neighbouring surface.
  // Pin the whole welded cell to keep the two sides coincident.
  if (Array.isArray(mesh.userData.scanPins))
    for (const i of mesh.userData.scanPins)
      if (Number.isInteger(i) && i >= 0 && i < position.count) inverseMass[particleByVertex[i]] = 0
  const stretchPairs: number[] = [],
    bendPairs: number[] = []
  const near = points.map(() => new Set<number>())
  const connected = new Set<number>()
  function link(i: number, j: number, bending = false) {
    if (i === j) return
    const key = Math.min(i, j) * points.length + Math.max(i, j)
    if (connected.has(key)) return
    connected.add(key)
    if (bending) bendPairs.push(i, j)
    else {
      near[i].add(j)
      near[j].add(i)
      stretchPairs.push(i, j)
    }
  }
  const index = g.index!.array
  for (let j = 0; j < index.length; j += 3) {
    const a = particleByVertex[index[j]],
      b = particleByVertex[index[j + 1]],
      c = particleByVertex[index[j + 2]]
    link(a, b)
    link(b, c)
    link(c, a)
  }
  // Complete the shear lattice.
  if (columns) for (let i = columns; i < points.length; i++) if (i % columns) link(i - 1, i - columns)
  // Second-neighbour flexion springs bridge adjacent triangles. Choose pairs
  // opposite each other across the central particle, avoiding a rigid sheet.
  const delta = new Vector3(),
    other = new Vector3()
  near.forEach((adjacent, k) => {
    if (adjacent.size > 128) throw new Error('Unsupported garment topology.')
    for (const i of adjacent) {
      delta.subVectors(points[i], points[k]).normalize()
      for (const j of adjacent)
        if (j > i && delta.dot(other.subVectors(points[j], points[k]).normalize()) < -0.8) link(i, j, true)
    }
  })
  return {
    node: mesh.name,
    columns,
    selfCollisionDistance: layerDistance(columns),
    iterations: columns ? 6 : 3,
    travel: columns ? 1.4 : top ? 0.032 : 0.021,
    vertices,
    inverseMass,
    particleByVertex,
    stretchPairs,
    bendPairs
  }
}

export function buildClothData(root: Object3D, face: Design['face']) {
  const panels: ReturnType<typeof panel>[] = []
  root.traverse((mesh) => {
    if (isGarment(mesh)) panels.push(panel(mesh, face))
  })
  return {
    version: 1,
    solver: 'position-based',
    stepHz: 60,
    gravityY: -9.81,
    fabrics: structuredClone(fabrics),
    capsules: capsules.map(([start, end, radius]) => ({ start, end, radius })),
    panels
  }
}

type Panel = ReturnType<typeof panel>
export type ClothData = Omit<ReturnType<typeof buildClothData>, 'panels'> & {
  panels: Array<Omit<Panel, 'selfCollisionDistance'> & { selfCollisionDistance?: number }>
}
const within = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max
const index = (i: number, count: number) => Number.isInteger(i) && i >= 0 && i < count

// Imported data can tune the solver but cannot supply code, arbitrary work
// budgets, invalid particle references, or extra meshes to write to.
function validPanel(p: ClothData['panels'][number], mesh: SkinnedMesh) {
  const count = mesh.geometry.attributes.position.count
  if (
    !p ||
    p.node !== mesh.name ||
    !Array.isArray(p.vertices) ||
    !p.vertices.length ||
    p.vertices.length > Math.min(count, 8192)
  )
    return false
  const n = p.vertices.length
  const validPairs = (pairs: number[]) =>
    Array.isArray(pairs) && pairs.length % 2 === 0 && pairs.length <= n * 32 && pairs.every((i) => index(i, n))
  return (
    Number.isInteger(p.iterations) &&
    within(p.iterations, 1, 8) &&
    within(p.travel, 0, mesh.name === 'Studio_Cape' ? 1.5 : 0.05) &&
    (p.selfCollisionDistance === undefined || within(p.selfCollisionDistance, 0, 0.02)) &&
    (mesh.name === 'Studio_Cape' ? p.columns === rowSize && n === count && n % p.columns === 0 : p.columns === 0) &&
    Array.isArray(p.inverseMass) &&
    p.inverseMass.length === n &&
    p.inverseMass.every((mass, i) => within(mass, 0, 1) && (i >= p.columns || mass === 0)) &&
    Array.isArray(p.particleByVertex) &&
    p.particleByVertex.length === count &&
    p.particleByVertex.every((i) => index(i, n)) &&
    p.vertices.every((v, i) => index(v, count) && p.particleByVertex[v] === i && (!p.columns || i === v)) &&
    validPairs(p.stretchPairs) &&
    validPairs(p.bendPairs)
  )
}

export function readClothData(root: Object3D, garments: SkinnedMesh[]): ClothData | undefined {
  const data: ClothData = root.userData.companionClothSolver
  if (data === undefined) return
  if (
    !data ||
    data.version !== 1 ||
    data.solver !== 'position-based' ||
    data.stepHz !== 60 ||
    !within(data.gravityY, -30, 30) ||
    !Array.isArray(data.capsules) ||
    data.capsules.length > 32 ||
    !data.capsules.every(
      (c) => c && typeof c.start === 'string' && typeof c.end === 'string' && within(c.radius, 0, 0.5)
    ) ||
    !Object.keys(fabrics).every((name) => {
      const f = data.fabrics?.[name as keyof typeof fabrics]
      return (
        f &&
        within(f.stretch, 0, 1) &&
        within(f.bend, 0, 1) &&
        within(f.drag, 0, 1) &&
        within(f.pressure, 0, 25) &&
        within(f.tether, 0, 1)
      )
    }) ||
    !Array.isArray(data.panels) ||
    data.panels.length !== garments.length ||
    !garments.every((mesh) => data.panels.some((p) => validPanel(p, mesh)))
  )
    throw new Error('Unsupported cloth solver data. Export the avatar again in Studio.')
  return data
}

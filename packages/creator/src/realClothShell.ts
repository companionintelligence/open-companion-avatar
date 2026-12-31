import { MathUtils, Matrix4, Vector3, type BufferGeometry, type SkinnedMesh } from 'three'
import { fittedTransfer } from './fabricFitted'
import type { Portrait } from './portraits'

// Coarse welded cages follow the measured T-pose clothing, not the chart
// boundaries of its UVs. Each sleeve, trouser leg and the torso or skirt has
// an independent moving surface. Displacements transfer back to the complete
// textured mesh after skinning. Height, frame and contour are already fitted.
const { clamp, lerp, smoothstep } = MathUtils
const tau = 2 * Math.PI
const tailoring = {
  // Shape retention (per 1/60 s), permitted travel in metres, thickness.
  tee: [0.097, 0.024, 0.002],
  winter: [0.24, 0.017, 0.0045],
  shirt: [0.104, 0.025, 0.002],
  denim: [0.17, 0.019, 0.0031],
  tailoring: [0.165, 0.021, 0.0033],
  skirt: [0.078, 0.029, 0.0021],
} as const
type Cut = Portrait['look']
export function portraitMaterial(look: Cut) {
  if (!Object.hasOwn(tailoring, look)) return
  const [tether, travel, thickness] = tailoring[look]
  return { tether, travel, thickness }
}

type Panel = 'torso' | 'arm' | 'leg'
type Ring = { x: number; z: number; rx: number; rz: number }
type Shell = { base: number; low: number; high: number; rings: Ring[]; cols: number }

// Both the fitted cage and portable particles use the same attachments.
// Measure the shoulder and belt in bind pose even if a clip is playing.
function garmentMobility(mesh: SkinnedMesh) {
  const { position } = mesh.geometry.attributes
  const height = (name: string, fallback: number) => {
    const i = mesh.skeleton.bones.findIndex((b) => b.name === name)
    return i < 0 ? fallback : mesh.skeleton.boneInverses[i].clone().invert().elements[13]
  }
  const eye = height('LeftEye', 1.6)
  const hip = height('Hips', 0.9)
  return (i: number) => {
    const y = position.getY(i)
    const sleeve = smoothstep(Math.abs(position.getX(i)), 0.16, 0.44)
    const body = smoothstep(eye - y, 0.18, 0.48)
    const waist = smoothstep(Math.abs(y - hip - 0.035), 0.012, 0.12)
    return Math.max(0.66 * sleeve, body * waist)
  }
}

export function garmentParticles(mesh: SkinnedMesh) {
  const { position } = mesh.geometry.attributes
  const pins: number[] = mesh.userData.workshopFabric?.pins ?? []
  // Start with welded UV seams. Only reduce dense garments, never crossing
  // the particle budget shared by the engine adapters.
  const vertices: number[] = []
  const particleByVertex: number[] = []
  const cells = new Map<string, number>()
  for (let cell = 0.00001; ; cell = Math.max(0.012, cell * 1.35)) {
    cells.clear()
    vertices.length = 0
    for (let i = 0; i < position.count; i++) {
      const key = [0, 1, 2].map((k) => Math.round(position.getComponent(i, k) / cell)).join('/')
      if (!cells.has(key)) {
        cells.set(key, vertices.length)
        vertices.push(i)
      }
      particleByVertex[i] = cells.get(key)!
    }
    if (vertices.length <= 8192) break
    if (cell > 0.1) throw Error('The garment exceeds the portable cloth budget.')
  }
  // Attach shoulders, collar and waistband. Leave more travel at hems
  // and cuffs. Each duplicate in a welded seam shares one binding.
  const inverseMass = vertices.map(garmentMobility(mesh))
  for (const i of pins) inverseMass[particleByVertex[i]] = 0
  return { vertices, particleByVertex, inverseMass }
}

export function portraitShell(mesh: SkinnedMesh, look: Cut) {
  const material = portraitMaterial(look)
  if (!material) return
  const { travel: allowance } = material
  const { position } = mesh.geometry.attributes
  const n = position.count
  const joints = mesh.skeleton.bones
  if (joints.length > 256) return
  const id = (name: string) => joints.findIndex((j) => j.name === name)
  const pivot = (joint: number) =>
    new Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[joint].clone().invert())
  const spine = ['Hips', 'Spine', 'Spine1', 'Spine2'].map(id)
  const limbs = ['Left', 'Right'].map((name) =>
    ['Arm', 'ForeArm', 'UpLeg', 'Leg'].map((s) => id(name + s)),
  )
  if ([...spine, ...limbs.flat()].includes(-1)) return
  const bindScale = joints[spine[0]].parent?.scale.y ?? 1
  if (!Number.isFinite(bindScale) || bindScale < 0.1 || bindScale > 10) return
  const hip = pivot(spine[0]).y
  const shoulder = pivot(limbs[0][0])
  const pelvis = pivot(limbs[0][2])
  const skirt = look === 'skirt'
  if (!(hip > 0.5 && hip < 1.55 && shoulder.y > hip + 0.18 && shoulder.y < 2.35)) return
  const waist = hip + 0.047
  const root = clamp(shoulder.x + 0.046, 0.19, 0.32)
  const length = skirt ? hip + 0.025 : pelvis.y - 0.05
  let hem = hip,
    cuff = root
  for (let i = 0; i < n; i++) {
    hem = Math.min(hem, position.getY(i))
    cuff = Math.max(cuff, Math.abs(position.getX(i)))
  }
  if (!(hem < length - 0.04 && cuff > root + 0.012)) return
  const rest: Vector3[] = [],
    indices: number[] = [],
    anchors: number[] = [],
    travel: number[] = [],
    gain: number[] = []
  const radial: Vector3[] = [],
    direction: Vector3[] = [],
    collar: number[] = []
  const drivers: [number, number, number][] = []
  const across: number[] = [],
    along: number[] = []
  const sideSign = [1, -1]

  function shell(
    panel: Panel,
    side: number,
    low: number,
    high: number,
    cols: number,
    rows: number,
  ): Shell {
    const rings: Ring[] = []
    const base = rest.length
    const arm = panel === 'arm',
      leg = panel === 'leg'
    const pair = limbs[side === 1 ? 0 : 1]
    const elbow = Math.abs(pivot(pair[1]).x)
    const knee = pivot(pair[3]).y
    const extent = (high - low) / (rows - 1)
    for (let row = 0; row < rows; row++) {
      const t = row / (rows - 1),
        s = lerp(low, high, t)
      let left = Infinity,
        right = -Infinity,
        front = -Infinity,
        back = Infinity
      for (let j = 0; j < n; j++) {
        const x = position.getX(j),
          y = position.getY(j),
          z = position.getZ(j)
        if (Math.abs((arm ? side * x : y) - s) > extent * 0.7) continue
        if (leg && side * x < 0) continue
        if (!side && Math.abs(x) > root) continue
        const u = arm ? y : x
        left = Math.min(left, u)
        right = Math.max(right, u)
        back = Math.min(back, z)
        front = Math.max(front, z)
      }
      const ring = Number.isFinite(left)
        ? {
            x: (left + right) * 0.5,
            z: (back + front) * 0.5,
            rx: clamp((right - left) * 0.455, 0.022, arm ? 0.074 : leg ? 0.078 : root - 0.012),
            rz: clamp((front - back) * 0.455, 0.025, arm ? 0.069 : leg ? 0.095 : 0.15),
          }
        : (rings[row - 1] ?? { x: arm ? shoulder.y : side * pelvis.x, z: 0, rx: 0.045, rz: 0.043 })
      if (leg) ring.x = side * Math.max(side * ring.x, ring.rx + 0.007)
      rings.push(ring)
      for (let j = 0; j < cols; j++) {
        const i = rest.length,
          angle = (j * tau) / cols
        const x = Math.cos(angle),
          z = Math.sin(angle)
        const p = new Vector3(ring.x + ring.rx * x, s, ring.z + ring.rz * z)
        const normal = new Vector3(x / ring.rx, 0, z / ring.rz).normalize()
        if (arm) {
          p.set(side * s, p.x, p.z)
          normal.set(0, normal.x, normal.z)
        }
        rest.push(p)
        radial.push(normal)
        direction.push(normal.clone())
        const next = base + row * cols + ((j + 1) % cols)
        across.push(next)
        along.push(row === rows - 1 ? i - cols : i + cols)
        if (row) indices.push(i - cols, i, next, next, next - cols, i - cols)
        if (arm) drivers.push([pair[0], pair[1], smoothstep(s, elbow - 0.06, elbow + 0.06)])
        else if (leg) drivers.push([pair[3], pair[2], smoothstep(s, knee - 0.066, knee + 0.066)])
        else if (skirt && s < hip) {
          // Bridge the two thighs instead of following a single leg at the
          // skirt centre. At the hip the weight returns to the waistband.
          const right = smoothstep(-p.x, -0.085, 0.085)
          drivers.push([limbs[0][2], limbs[1][2], right])
        } else {
          let a = 0
          while (a < 2 && s > pivot(spine[a + 1]).y) a++
          drivers.push([
            spine[a],
            spine[a + 1],
            smoothstep(s, pivot(spine[a]).y, pivot(spine[a + 1]).y),
          ])
        }
        // Attach shoulder seams and trouser tops. Keep the neck and belt
        // anchored while the lower skirt can travel further at the hem.
        const belt = skirt && !side && Math.abs(s - waist) < extent * 0.5
        if (arm ? row === 0 : row === rows - 1 || belt) anchors.push(i)
        const loose = skirt && !side ? 1 - smoothstep(s, hem, waist) : 0
        const ease = leg ? 0.64 : 1
        travel.push(ease * (allowance + 0.028 * loose))
        gain.push((leg ? 1.3 : 1) - 0.54 * loose)
        if (panel === 'torso') collar.push(i)
      }
    }
    return { base, rings, cols, low, high }
  }
  const torso = shell('torso', 0, skirt ? hem : hip - 0.04, shoulder.y + 0.045, 12, skirt ? 11 : 7)
  const sleeves = sideSign.map((side) =>
    shell(
      'arm',
      side,
      root,
      cuff,
      6,
      Math.max(3, Math.min(7, Math.ceil((cuff - root) / 0.073) + 1)),
    ),
  )
  const legs = skirt ? [] : sideSign.map((side) => shell('leg', side, hem, length, 6, 9))
  const ids = new Uint16Array(n * 8),
    coeffs = new Float32Array(n * 8)
  // Bilinear interpolation across longitude and adjacent cross sections.
  // Only positions determine the mapping, so coincident seams stay welded.
  function bind(k: number, m: Shell, x: number, y: number, z: number, amount: number) {
    const t = clamp((y - m.low) / (m.high - m.low), 0, 1) * (m.rings.length - 1)
    const row = Math.min(m.rings.length - 2, Math.floor(t))
    for (let j = 0; j <= 1; j++) {
      const ring = m.rings[row + j]
      const a = m.cols * (1 + Math.atan2((z - ring.z) / ring.rz, (x - ring.x) / ring.rx) / tau)
      const u = Math.floor(a),
        v = amount * (j ? t - row : 1 - (t - row))
      for (let d = 0; d <= 1; d++) {
        ids[k] = m.base + (row + j) * m.cols + ((u + d) % m.cols)
        coeffs[k++] = v * (d ? a - u : 1 - (a - u))
      }
    }
  }
  // Dense outfits group several render vertices under one exported particle.
  // Respect the entire welded group, including UV duplicates of each pin.
  const { particleByVertex, inverseMass } = garmentParticles(mesh)
  for (let i = 0; i < n; i++) {
    if (!inverseMass[particleByVertex[i]]) continue
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i),
      side = x > 0 ? 0 : 1
    const arm =
      smoothstep(Math.abs(x), root - 0.014, root + 0.046) *
      smoothstep(y, shoulder.y - 0.21, shoulder.y - 0.11)
    if (arm)
      bind(
        i * 8,
        sleeves[side],
        y,
        Math.abs(x),
        z,
        arm *
          (1 -
            0.78 *
              smoothstep(
                Math.abs(x),
                cuff - (skirt ? 0.154 : 0.064),
                cuff - (skirt ? 0.062 : 0.004),
              )),
      )
    if (arm >= 1) continue
    if (!skirt && y < length)
      bind(i * 8, legs[side], x, y, z, 1 - smoothstep(y, length - 0.07, length))
    if (y > torso.low) {
      const belt = skirt
        ? smoothstep(Math.abs(y - waist), 0.004, 0.054)
        : smoothstep(y, torso.low, waist)
      // Blend the fitted yoke into the anchored neck. Near the opening
      // even a small inward sweep can exceed the gap over the clavicle.
      const collar = 1 - smoothstep(y, shoulder.y - 0.135, shoulder.y + 0.018)
      bind(i * 8 + 4, torso, x, y, z, (1 - arm) * belt * collar)
    }
  }
  const matrices = joints.map(() => new Matrix4())
  const world = new Matrix4(),
    axis = new Vector3(),
    v = new Vector3()
  function targets(out: Vector3[], offset: number) {
    world.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
    for (let i = 0; i < matrices.length; i++)
      matrices[i]
        .multiplyMatrices(joints[i].matrixWorld, mesh.skeleton.boneInverses[i])
        .multiply(mesh.bindMatrix)
        .premultiply(world)
    for (let i = 0; i < rest.length; i++) {
      const [a, b, w] = drivers[i]
      const q = out[offset + i]
      q.copy(rest[i]).applyMatrix4(matrices[a]).lerp(v.copy(rest[i]).applyMatrix4(matrices[b]), w)
      direction[i]
        .copy(radial[i])
        .transformDirection(matrices[a])
        .lerp(v.copy(radial[i]).transformDirection(matrices[b]), w)
        .normalize()
    }
    // Leave room for a swept contact when starting in a closed pose. Move
    // the driver shells only, never the character's actual skin or sleeve.
    for (const [k, sleeve] of sleeves.entries()) {
      axis.set(sideSign[k], 0, 0).transformDirection(matrices[spine[3]])
      let outer = -Infinity,
        inner = Infinity
      for (const i of collar) outer = Math.max(outer, out[offset + i].dot(axis))
      const end = sleeve.base + sleeve.rings.length * sleeve.cols
      for (let i = sleeve.base; i < end; i++) inner = Math.min(inner, out[offset + i].dot(axis))
      const margin = outer + 0.008 * bindScale - inner
      if (margin > 0)
        for (let i = sleeve.base; i < end; i++) out[offset + i].addScaledVector(axis, margin)
    }
  }
  const displacement = rest.map(() => new Vector3())
  const normalDelta = rest.map(() => new Vector3())
  const transfer = fittedTransfer(matrices, displacement, ids, coeffs, normalDelta)
  function draw(
    geometry: BufferGeometry,
    start: number,
    p: Vector3[],
    target: Vector3[],
    local: Matrix4,
  ) {
    // The change in slope of a deformed patch tilts its authored normals.
    // Stay continuous through UV borders and preserve baked weave details.
    for (const m of matrices) m.premultiply(local)
    axis.setFromMatrixPosition(local)
    for (let i = 0; i < rest.length; i++) {
      displacement[i]
        .subVectors(p[start + i], target[start + i])
        .applyMatrix4(local)
        .sub(axis)
    }
    for (let i = 0; i < rest.length; i++) {
      normalDelta[i].set(0, 0, 0)
      for (let j = 0; j < 2; j++) {
        const neighbor = j ? across[i] : along[i]
        const edge = axis.subVectors(target[start + neighbor], target[start + i])
        const slope = v
          .subVectors(p[start + neighbor], p[start + i])
          .sub(edge)
          .dot(direction[i])
        normalDelta[i].addScaledVector(edge, -slope / Math.max(0.0004, edge.lengthSq()))
      }
      normalDelta[i].clampLength(0, 0.45).applyMatrix4(local).sub(axis.setFromMatrixPosition(local))
    }
    transfer(mesh, geometry, 0)
  }
  return {
    rest,
    indices,
    anchors,
    targets,
    draw,
    bindScale,
    trim: undefined,
    travel,
    gain,
    direction,
  }
}

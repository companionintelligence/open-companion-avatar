import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type Scene,
  type Skeleton
} from 'three'

export type XYZ = [number, number, number]
export type Deltas = Record<string, XYZ>
export const tau = 2 * Math.PI

// Draw a whole accessory group in one call. All points are expressed in head
// radii from the centre of the cranium. Bake the transform into bind space.
export class Batch {
  width = 1
  section = ''
  bindings?: import('./hair').HairWeights
  private xyz: number[] = []
  private colors: number[] = []
  private joints: number[] = []
  private weights: number[] = []
  private triangles: number[] = []
  private morphs = new Map<string, number[]>()
  private joint: number
  private readonly skeleton: Skeleton
  private readonly scale: number
  private readonly deform?: (x: number, y: number, z: number) => Deltas | undefined

  constructor(skeleton: Skeleton, scale: number, deform?: Batch['deform']) {
    this.skeleton = skeleton
    this.scale = scale
    this.deform = deform
    this.joint = this.bone('Head')
  }
  bone(name: string) {
    const i = this.skeleton.bones.findIndex((b) => b.name === name)
    if (i < 0) throw new Error('Missing joint ' + name)
    return i
  }
  bind(name: string) {
    this.joint = this.bone(name)
  }
  point([x, y, z]: XYZ, shade: Color, deltas?: Deltas) {
    deltas ??= this.deform?.(x, y, z)
    const i = this.xyz.length
    this.xyz.push(this.width * this.scale * x, 1.59 + this.scale * y, this.scale * z)
    this.colors.push(shade.r, shade.g, shade.b)
    const blend = this.bindings?.get(this.section)?.(x, y, z)
    if (blend) {
      const [a, b, t] = blend
      this.joints.push(t === 1 ? 0 : a, t === 0 ? 0 : b, 0, 0)
      this.weights.push(1 - t, t, 0, 0)
    } else {
      this.joints.push(this.joint, 0, 0, 0)
      this.weights.push(1, 0, 0, 0)
    }
    if (deltas)
      for (const key in deltas) {
        let data = this.morphs.get(key)
        if (!data) {
          data = []
          this.morphs.set(key, data)
        }
        const d = deltas[key]
        data[i] = d[0] * this.scale * this.width
        data[i + 1] = d[1] * this.scale
        data[i + 2] = d[2] * this.scale
      }
  }
  sheet(columns: number, rows: number, emit: (u: number, row: number) => void) {
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i <= columns; i++) {
        const next = this.xyz.length / 3,
          prev = next - columns - 1
        if (row > 0 && i > 0) this.triangles.push(prev - 1, prev, next - 1, prev, next, next - 1)
        emit(i / columns, row)
      }
    }
  }
  // A row can terminate at a single pole to avoid zero-area triangles.
  rings(sides: number, steps: number, emit: (angle: number, t: number) => void, base = true, tip = true) {
    let last = 0,
      count = 0
    for (let j = 0; j <= steps; j++) {
      const start = this.xyz.length / 3
      const size = (j === 0 && base) || (j === steps && tip) ? 1 : sides
      for (let i = 0; i < size; i++) emit((i * tau) / sides, j / steps)
      if (j)
        for (let i = 0; i < sides; i++) {
          const next = (i + 1) % sides
          if (count > 1) this.triangles.push(last + i, last + next, start + (i % size))
          if (size > 1) this.triangles.push(last + (next % count), start + next, start + i)
        }
      count = size
      last = start
    }
  }
  // Polar disk with +Z winding.
  disk(sides: number, rings: number, emit: (u: number, v: number, r: number) => void) {
    this.rings(
      sides,
      rings,
      (theta, t) => {
        const r = 1 - t
        emit(Math.cos(theta) * r, Math.sin(theta) * r, r)
      },
      false,
      true
    )
  }
  oval([x, y, z]: XYZ, [w, h, d]: XYZ, color: Color, turn = 0, detail = 16) {
    const c = Math.cos(turn),
      s = Math.sin(turn)
    this.rings(detail, Math.ceil(detail * 0.6), (a, t) => {
      const v = Math.cos(t * Math.PI),
        r = Math.sin(t * Math.PI)
      const dx = w * r * Math.sin(a),
        dy = -h * v
      this.point([x + c * dx - s * dy, y + s * dx + c * dy, z + d * r * Math.cos(a)], color)
    })
  }
  // Swept volumes with continuously transported frames. The first and
  // last cross sections taper to a point to close the mesh.
  sweep(path: XYZ[], radius: number | ((t: number) => number), color: Color, segments = 16, depth = 1, sides = 8) {
    const line = new CatmullRomCurve3(path.map((p) => new Vector3(...p)))
    const frame = line.computeFrenetFrames(segments, false)
    const centers = line.getSpacedPoints(segments)
    this.rings(sides, segments, (angle, t) => {
      const i = Math.round(t * segments),
        p = centers[i]
      const bevel = Math.min(1, Math.sin(Math.PI * t) * segments * 0.36)
      const r = (typeof radius === 'number' ? radius : radius(t)) * bevel
      const q = p
        .clone()
        .addScaledVector(frame.normals[i], Math.cos(angle) * r)
        .addScaledVector(frame.binormals[i], Math.sin(angle) * r)
      this.point([q.x, q.y, p.z + depth * (q.z - p.z)], color)
    })
  }
  finish(scene: Scene, name: string, roughness = 0.66, metalness = 0) {
    if (!this.xyz.length) return
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    g.setAttribute('skinIndex', new Uint16BufferAttribute(this.joints, 4))
    g.setAttribute('skinWeight', new Float32BufferAttribute(this.weights, 4))
    g.setIndex(this.triangles)
    g.computeVertexNormals()
    if (this.morphs.size) {
      g.morphTargetsRelative = true
      g.morphAttributes.position = Array.from(this.morphs, ([key, delta]) => {
        const values = new Float32Array(this.xyz.length)
        for (let i = 0; i < delta.length; i++) values[i] = delta[i] ?? 0
        const a = new Float32BufferAttribute(values, 3)
        a.name = key
        return a
      })
    }
    const m = new SkinnedMesh(g, new MeshStandardMaterial({ vertexColors: true, roughness, metalness }))
    m.name = name
    m.bind(this.skeleton)
    m.frustumCulled = false
    scene.add(m)
  }
}

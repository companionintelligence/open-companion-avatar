import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  MeshStandardMaterial,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3
} from 'three'

type Pair = [number, number, number]
export type Weights = (position: Vector3) => Pair
export type Binding = Weights | number
export type Point = [x: number, y: number, z: number]
export type Profile = [at: number, radius: number, depth?: number, forward?: number, across?: number, color?: Color]

// Blend across a band on either side of a joint. Each key is the centre
// of the transition from the previous joint to this one.
export function blend(first: number, axis: (p: Vector3) => number, ...keys: [number, number, number][]): Weights {
  return (position) => {
    const t = axis(position)
    let joint = first
    for (const [next, middle, width] of keys) {
      if (t < middle - width) break
      if (t < middle + width) {
        const x = (t - middle + width) / (2 * width)
        return [joint, next, x * x * (3 - 2 * x)]
      }
      joint = next
    }
    return [joint, joint, 0]
  }
}

const signedPower = (v: number, n: number) => Math.sign(v) * Math.pow(Math.abs(v), n)

// Build each material as a single indexed skin. Rings are authored in
// world coordinates, so borders shared by different materials can use
// the same weight functions. The inverse bind matrices do the rest.
export class Fabric {
  private xyz: number[] = []
  private indices: number[] = []
  private color: number[] = []
  private joints: number[] = []
  private weights: number[] = []

  private point(p: Vector3, color: Color, bind: Binding) {
    const [a, b, w] = typeof bind === 'number' ? [bind, bind, 0] : bind(p)
    this.joints.push(w < 1 ? a : 0, w > 0 ? b : 0, 0, 0)
    this.weights.push(1 - w, w, 0, 0)
    this.color.push(color.r, color.g, color.b)
    this.xyz.push(p.x, p.y, p.z)
  }

  // Sweep a set of elliptical cross sections. The optional power gives
  // squared shoulders, boot soles or padded panels without hard edges.
  loft(
    color: Color,
    bind: Binding,
    profile: Profile[],
    {
      origin = [0, 0, 0],
      along = [0, 1, 0],
      front = [0, 0, 1],
      count = 24,
      power = 1,
      adjust
    }: {
      origin?: Point
      along?: Point
      front?: Point
      count?: number
      power?: number
      adjust?: (point: Vector3, row: number) => void
    } = {}
  ) {
    const at = new Vector3(...origin),
      axis = new Vector3(...along).normalize()
    const u = axis
      .clone()
      .cross(new Vector3(...front))
      .normalize()
    const v = u.clone().cross(axis)
    const p = new Vector3()
    const first = this.xyz.length / 3
    for (let row = 0; row < profile.length; row++) {
      const [distance, a, b = a, z = 0, x = 0, tint = color] = profile[row]
      for (let i = 0; i < count; i++) {
        const start = first + row * count
        const theta = (i * 2 * Math.PI) / count
        p.copy(at)
          .addScaledVector(axis, distance)
          .addScaledVector(u, x + a * signedPower(Math.sin(theta), power))
          .addScaledVector(v, z + b * signedPower(Math.cos(theta), power))
        adjust?.(p, row)
        this.point(p, tint, bind)
        if (row > 0) {
          const left = start + i,
            right = start + ((i + 1) % count)
          this.indices.push(left - count, right - count, left, left, right - count, right)
        }
      }
    }
    // Triangle fans close the ends without collapsing a row to a pole.
    for (const row of [0, profile.length - 1]) {
      const [distance, , , z = 0, x = 0, tint = color] = profile[row]
      const middle = this.xyz.length / 3,
        start = first + row * count
      this.point(p.copy(at).addScaledVector(axis, distance).addScaledVector(u, x).addScaledVector(v, z), tint, bind)
      for (let i = 0; i < count; i++) {
        const l = start + i,
          r = start + ((i + 1) % count)
        this.indices.push(middle, row === 0 ? r : l, row === 0 ? l : r)
      }
    }
  }

  ellipsoid(color: Color, bind: Binding, center: Point, [w, h, d]: Point, count = 12) {
    const rows: Profile[] = []
    for (let i = 1; i < 9; i++) {
      const angle = Math.PI * (i / 9 - 0.5)
      rows.push([Math.sin(angle) * h, Math.cos(angle) * w, Math.cos(angle) * d])
    }
    this.loft(color, bind, rows, { origin: center, count })
  }

  // Rounded piping between two points, including the small cylindrical
  // fittings on the ends of the drawstrings.
  pipe(color: Color, bind: Binding, a: Point, b: Point, radius: number, depth = radius, power = 1) {
    const direction = new Vector3(...b).sub(new Vector3(...a))
    const d = direction.length()
    const along = direction.normalize().toArray()
    this.loft(
      color,
      bind,
      [
        [0, radius * 0.65, depth * 0.65],
        [d * 0.07, radius, depth],
        [d * 0.93, radius, depth],
        [d, radius * 0.65, depth * 0.65]
      ],
      { origin: a, along, front: Math.abs(along[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1], count: 10, power }
    )
  }

  stitch(scene: Scene, skeleton: Skeleton, name: string, roughness = 0.77, metalness = 0) {
    if (!this.xyz.length) return
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.xyz, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(this.joints, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(this.weights, 4))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    const material = new MeshStandardMaterial({ vertexColors: true, roughness, metalness })
    material.name = name
    const mesh = new SkinnedMesh(geometry, material)
    mesh.name = name
    mesh.bind(skeleton, new Matrix4())
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
}

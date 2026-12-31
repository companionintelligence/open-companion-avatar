import { BufferGeometry, Float32BufferAttribute, MathUtils, Uint16BufferAttribute, Vector3, type Skeleton } from 'three'
import type { expressionFit } from './scanExpression'

type Fit = NonNullable<ReturnType<typeof expressionFit>>
type Edge = { a: number; b: number; t: number }
const { lerp, smoothstep } = MathUtils

// Split at the observed palpebral fissure. The inside retains the original
// photo UVs, but is now a moving surface behind the skin. A narrow skirt
// continues beneath the lids so looking aside cannot expose a hole.
export function separateEyes(g: BufferGeometry, fit: Fit, pins: number[], skeleton: Skeleton) {
  const { c, s, unit, mm, frame, project } = fit
  const result: { name: string; geometry: BufferGeometry }[] = []
  for (const [side, eye] of fit.eyes.entries()) {
    const label = side ? 'Left' : 'Right'
    const bone = skeleton.getBoneByName(label + 'Eye')
    if (!bone?.parent || eye.top(eye.x) - eye.bottom(eye.x) < 1.6) continue
    const joint = skeleton.bones.indexOf(bone)
    const pos = g.attributes.position
    const point = (i: number) => project(pos.getX(i), pos.getY(i), pos.getZ(i))
    const distances = Float32Array.from({ length: pos.count }, (_, i) => {
      const { x, y } = point(i)
      const d = Math.min(eye.r - Math.abs(x - eye.x), eye.top(x) - y, y - eye.bottom(x)) + 0.36
      return Math.abs(d) < 0.003 ? 0.003 : d
    })
    if (distances.filter((d) => d > 0).length < 3) continue
    const edges: Edge[] = []
    const seams = new Map<number, number>()
    function edge(i: number, j: number) {
      const a = Math.min(i, j),
        b = Math.max(i, j)
      const key = a * pos.count + b
      let k = seams.get(key)
      if (k === undefined) {
        k = pos.count + edges.push({ a, b, t: distances[a] / (distances[a] - distances[b]) }) - 1
        seams.set(key, k)
      }
      return k
    }
    const skin: number[] = [],
      eyeball: number[] = [],
      links: [number, number][] = []
    const old = g.index!.array
    for (let i = 0; i < old.length; i += 3) {
      const a = old[i],
        b = old[i + 1],
        d = old[i + 2]
      if (distances[a] < 0 && distances[b] < 0 && distances[d] < 0) {
        skin.push(a, b, d)
        continue
      }
      const inside: number[] = [],
        outside: number[] = []
      for (let j = 0; j < 3; j++) {
        const u = old[i + j],
          v = old[i + ((j + 1) % 3)]
        ;(distances[u] > 0 ? inside : outside).push(u)
        if (distances[u] > 0 === distances[v] > 0) continue
        const id = edge(u, v)
        inside.push(id)
        outside.push(id)
      }
      for (let j = 2; j < inside.length; j++) eyeball.push(inside[0], inside[j - 1], inside[j])
      for (let j = 2; j < outside.length; j++) skin.push(outside[0], outside[j - 1], outside[j])
      for (let j = 0; j < inside.length; j++) {
        const a = inside[j],
          b = inside[(j + 1) % inside.length]
        if (a >= pos.count && b >= pos.count) links.push([a, b])
      }
    }
    if (links.length < 6) continue
    const patch = new BufferGeometry()
    const map = new Map<number, number>()
    const vertices: number[] = []
    const ids = eyeball.map((v) => {
      if (!map.has(v)) map.set(v, vertices.push(v) - 1)
      return map.get(v)!
    })
    const rim = vertices.length
    for (let i = 0; i < edges.length; i++) vertices.push(i + pos.count)
    for (const [a, b] of links) {
      const i = map.get(a)!,
        j = map.get(b)!,
        u = rim + a - pos.count,
        v = rim + b - pos.count
      ids.push(j, i, u, j, u, v)
    }
    patch.setIndex(ids)
    // Compact the skin as well, eliminating all unreferenced iris texels.
    const keep: number[] = []
    const lookup = new Int32Array(pos.count + edges.length).fill(-1)
    const lids = skin.map((id) => (lookup[id] >= 0 ? lookup[id] : (lookup[id] = keep.push(id) - 1)))
    // Carry a second row of eyelid skin down behind the eye. A profile
    // view otherwise sees through the gap between the two surfaces.
    const depthRow = keep.length
    for (let i = 0; i < edges.length; i++) keep.push(pos.count + i)
    for (const [a, b] of links) {
      const i = lookup[a],
        j = lookup[b],
        u = depthRow + a - pos.count,
        v = depthRow + b - pos.count
      lids.push(i, j, u, j, v, u)
    }
    g.setIndex(lids)
    for (let i = 0; i < pins.length; i++) pins[i] = lookup[pins[i]]
    for (const [name, attr] of Object.entries(g.attributes)) {
      const n = attr.itemSize
      const discrete = name === 'skinIndex' || name === 'skinWeight' || name === '_splat'
      function subset(list: number[]) {
        const dst =
          name === 'skinIndex'
            ? new Uint16BufferAttribute(new Uint16Array(n * list.length), n)
            : new Float32BufferAttribute(new Float32Array(n * list.length), n)
        const normal = new Vector3()
        for (const [i, j] of list.entries()) {
          const cut = edges[j - pos.count]
          for (let k = 0; k < n; k++) {
            const read = (a: number) => attr.getComponent(a, k)
            dst.setComponent(
              i,
              k,
              !cut ? read(j) : discrete ? read(cut.t < 0.5 ? cut.a : cut.b) : lerp(read(cut.a), read(cut.b), cut.t)
            )
          }
          if (cut && name === 'normal') {
            normal.fromBufferAttribute(dst, i).normalize()
            dst.setXYZ(i, normal.x, normal.y, normal.z)
          }
        }
        return dst
      }
      g.setAttribute(name, subset(keep))
      patch.setAttribute(name, subset(vertices))
    }
    // Recede along each calibrated camera ray. Both rows then see
    // the same lid displacement during closure regardless of roll.
    const skinPosition = g.attributes.position
    for (let i = depthRow; i < keep.length; i++) {
      const x = skinPosition.getX(i),
        y = skinPosition.getY(i),
        z = skinPosition.getZ(i)
      const depth = 6.5 * unit
      const fraction = depth / (frame.distance - z)
      skinPosition.setXYZ(
        i,
        x + x * fraction,
        frame.verticalScale ? y : y + (y - 0.89 + frame.ground) * fraction,
        z - depth
      )
    }
    const shapes = ['In', 'Out', 'Up', 'Down'].map((d) => {
      const a = new Float32BufferAttribute(new Float32Array(vertices.length * 3), 3)
      a.name = 'eyeLook' + d + label
      return a
    })
    patch.morphTargetsRelative = true
    patch.morphAttributes.position = shapes
    const { position, skinWeight, skinIndex } = patch.attributes
    const iris = fit.points[side ? 473 : 468]
    const pupil = iris && Math.abs(iris.x - eye.x) < eye.r * 0.55 ? iris.x : eye.x
    const pivot = new Vector3()
    let nearest = Infinity
    for (let i = 0; i < vertices.length; i++) {
      skinWeight.setXYZW(i, 1, 0, 0, 0)
      skinIndex.setXYZW(i, joint, 0, 0, 0)
      const px = position.getX(i),
        py = position.getY(i),
        pz = position.getZ(i)
      const { x, y } = project(px, py, pz)
      const u = (x - eye.x) / eye.r,
        v = y - eye.center(x)
      const alongX = (mm * (1 - pz / frame.distance)) / frame.scale
      const alongY = frame.verticalScale ? mm / frame.verticalScale : alongX
      const shift = (dx: number, dy: number, dz: number) => {
        const z = dz * unit
        return new Vector3(
          (c * dx + s * dy) * alongX - (px * z) / (frame.distance - pz),
          (c * dy - s * dx) * alongY +
            (frame.verticalScale ? 0 : ((0.89 - frame.ground - py) * z) / (frame.distance - pz)),
          z
        )
      }
      const extension = i >= rim
      const depth = -0.62 - 1.16 * u * u - 0.024 * v * v
      const delta = extension ? shift(3.9 * u, Math.tanh(v / 2) * 4.7, depth - 8.5) : shift(0, 0, depth)
      position.setXYZ(i, px + delta.x, py + delta.y, pz + delta.z)
      if (extension) continue
      const d = Math.hypot(x - eye.x, v)
      if (d < nearest) {
        nearest = d
        pivot.set(px, py, pz).add(shift(eye.x - x, -v, depth - 12))
      }
      const dx = 4.3 * (side ? 1 : -1) * (1 - 0.84 * smoothstep(Math.abs(x - pupil), 0.36 * eye.r, eye.r))
      const dy = 2.7 * (1 - 0.24 * smoothstep(Math.abs(v), 2, 6))
      // A rotation about the eye centre also changes the depth of
      // the iris. Keep the receding side tucked below the lateral lid.
      const yaw = (delta: number) => shift(delta, 0, -0.09 * delta * delta - Math.max(0, 0.75 * u * delta))
      const pitch = (delta: number) => shift(0, delta, -0.055 * delta * delta - Math.max(0, 0.07 * v * delta))
      for (const [j, value] of [yaw(-dx), yaw(dx), pitch(dy), pitch(-dy)].entries())
        shapes[j].setXYZ(i, value.x, value.y, value.z)
    }
    bone.position.copy(bone.parent.worldToLocal(pivot))
    bone.updateMatrixWorld(true)
    result.push({ name: 'Wolf3D_Eye' + label, geometry: patch })
  }
  if (result.length) skeleton.calculateInverses()
  return result
}

import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  LinearFilter,
  Matrix4,
  MeshStandardMaterial,
  Scene,
  SkinnedMesh,
  SRGBColorSpace,
  Vector3
} from 'three'

export type HairGroom = {
  positions: Float32Array
  normals: Float32Array
  uv: Float32Array
  colors: Uint8Array
  indices: Uint16Array
  count: number
}
export type Sample = { point: Vector3; normal: Vector3; rgb: number[] }
const columns = 64
const width = columns * 8
const rows = 16
const maxVertices = 59000

// Each strand owns a narrow strip of sampled colour in the embedded
// texture, so renderers without vertex-colour support see the same hair.
export function strandMesh() {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const pixels = new Uint8ClampedArray(width * rows * columns * 4)
  let count = 0
  function add(path: Sample[], radius: number, brightness: number) {
    const rings = path.length - 2
    const sides = 3
    const needed = rings * sides + 2
    if (count >= columns * columns || positions.length / 3 + needed > maxVertices) return false
    const x = (count % columns) * 8,
      y = Math.floor(count / columns) * rows
    for (let row = 0; row < rows; row++) {
      const t = Math.max(0, Math.min(1, (row - 1) / (rows - 3)))
      const f = t * (path.length - 1),
        i = Math.min(path.length - 2, Math.floor(f))
      const gain = brightness * (0.89 + 0.15 * Math.sin(t * 2.7) + 0.065 * t)
      for (let col = 0; col < 8; col++) {
        const k = ((y + row) * width + x + col) * 4
        for (let c = 0; c < 3; c++) {
          const a = path[i].rgb[c],
            b = path[i + 1].rgb[c]
          pixels[k + c] = (a + (b - a) * (f - i)) * gain
        }
        pixels[k + 3] = 255
      }
    }
    function vertex(p: Vector3, n: Vector3, t: number) {
      positions.push(p.x, p.y, p.z)
      normals.push(n.x, n.y, n.z)
      uv.push((x + 4) / width, y + 1.5 + t * (rows - 3))
    }
    const start = positions.length / 3
    vertex(path[0].point, path[0].normal, 0)
    const radial = path[0].normal.clone()
    for (let j = 1; j <= rings; j++) {
      const { point, normal } = path[j]
      const t = j / (path.length - 1)
      const tangent = path[j + 1].point
        .clone()
        .sub(path[j - 1].point)
        .normalize()
      radial.projectOnPlane(tangent)
      if (radial.lengthSq() < 1e-8)
        radial.set(Math.abs(tangent.x) < 0.92 ? 1 : 0, 0, Math.abs(tangent.x) < 0.92 ? 0 : 1).projectOnPlane(tangent)
      radial.normalize()
      const lateral = tangent.clone().cross(radial)
      const r = radius * (1 - 0.84 * t ** 1.6)
      const first = positions.length / 3
      for (let i = 0; i < sides; i++) {
        const angle = (2 * Math.PI * i) / sides
        const direction = radial.clone().multiplyScalar(Math.cos(angle)).addScaledVector(lateral, Math.sin(angle))
        const p = point.clone().addScaledVector(direction, r)
        // Shade a fine round fibre and retain some of the volume's
        // diffuse normal. This avoids sparkling edges as the avatar turns.
        vertex(p, direction.lerp(normal, 0.77).normalize(), t)
        const a = first + i,
          b = first + ((i + 1) % sides)
        if (j === 1) indices.push(start, b, a)
        else indices.push(a - sides, b - sides, a, b - sides, b, a)
        if (j === rings) indices.push(a, b, first + sides)
      }
    }
    vertex(path.at(-1)!.point, path.at(-1)!.normal, 1)
    count++
    return true
  }
  function finish(): HairGroom | undefined {
    if (!count) return
    const height = rows * 2 ** Math.ceil(Math.log2(Math.ceil(count / columns)))
    for (let i = 1; i < uv.length; i += 2) uv[i] /= height
    return {
      count,
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      uv: new Float32Array(uv),
      colors: new Uint8Array(pixels.buffer, 0, width * height * 4).slice(),
      indices: new Uint16Array(indices)
    }
  }
  return { add, finish }
}

// Use skin weights from the scanned surface, including at the nape and
// on the shoulders. Keep long hair separate from the garment simulation.
export function attachGroom(root: Scene, hair?: HairGroom) {
  if (!hair?.count) return
  const body = root.getObjectByName('Wolf3D_Body')
  if (!(body instanceof SkinnedMesh)) return
  const sources = [body, root.getObjectByName('Wolf3D_Outfit_Top')].filter(
    (m): m is SkinnedMesh => m instanceof SkinnedMesh && m.skeleton === body.skeleton
  )
  const cells = new Map<number, { point: Vector3; mesh: SkinnedMesh; i: number }[]>()
  const key = (x: number, y: number, z: number) => x + 256 * y + 65536 * z
  const cell = (x: number) => Math.floor(x / 0.015)
  const p = new Vector3()
  for (const mesh of sources) {
    const a = mesh.geometry.attributes.position
    for (let i = 0; i < a.count; i++) {
      p.fromBufferAttribute(a, i)
      if (p.y < 0.96 || Math.abs(p.x) > 0.4) continue
      const k = key(cell(p.x), cell(p.y), cell(p.z))
      if (!cells.has(k)) cells.set(k, [])
      cells.get(k)!.push({ point: p.clone(), mesh, i })
    }
  }
  const count = hair.positions.length / 3
  const joints = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  const head = Math.max(
    0,
    body.skeleton.bones.findIndex((b) => b.name === 'Head')
  )
  // Weight a whole cross section together. Letting opposite sides take
  // different weights can pull a submillimetre fibre apart at the nape.
  for (let i = 0; i < count; ) {
    let end = i + 1
    p.fromArray(hair.positions, 3 * i)
    while (end < count && hair.uv[2 * end] === hair.uv[2 * i] && hair.uv[2 * end + 1] === hair.uv[2 * i + 1]) {
      p.x += hair.positions[3 * end]
      p.y += hair.positions[3 * end + 1]
      p.z += hair.positions[3 * end + 2]
      end++
    }
    p.divideScalar(end - i)
    let best = Infinity,
      nearest
    const u = cell(p.x),
      v = cell(p.y),
      w = cell(p.z)
    for (let z = w - 1; z <= w + 1; z++)
      for (let y = v - 1; y <= v + 1; y++)
        for (let x = u - 1; x <= u + 1; x++) {
          const points = cells.get(key(x, y, z))
          if (!points) continue
          for (const candidate of points) {
            const d = candidate.point.distanceToSquared(p)
            if (d < best) {
              nearest = candidate
              best = d
            }
          }
        }
    if (nearest) {
      const { skinIndex, skinWeight } = nearest.mesh.geometry.attributes
      for (let j = 0; j < 4; j++) {
        joints[4 * i + j] = skinIndex.getComponent(nearest.i, j)
        weights[4 * i + j] = skinWeight.getComponent(nearest.i, j)
      }
    } else {
      joints[4 * i] = head
      weights[4 * i] = 1
    }
    for (let j = i + 1; j < end; j++) {
      joints.copyWithin(j * 4, i * 4, i * 4 + 4)
      weights.copyWithin(j * 4, i * 4, i * 4 + 4)
    }
    i = end
  }
  const geometry = new BufferGeometry()
  geometry.setIndex(new BufferAttribute(hair.indices, 1))
  geometry.setAttribute('position', new BufferAttribute(hair.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(hair.normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(hair.uv, 2))
  geometry.setAttribute('skinIndex', new BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  const map = new DataTexture(hair.colors, width, hair.colors.length / (4 * width))
  map.colorSpace = SRGBColorSpace
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial({ map, roughness: 0.77 }))
  mesh.name = 'Studio_Strands'
  mesh.frustumCulled = false
  root.add(mesh)
  mesh.bind(body.skeleton, new Matrix4())
}

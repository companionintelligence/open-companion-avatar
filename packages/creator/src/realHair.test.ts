import { DataTexture, Mesh, MeshPhysicalMaterial, Scene, Vector3 } from 'three'
import { expect, it, vi } from 'vitest'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { cuts, people, type Portrait } from './portraits'
import { humanForm } from './realBody'
import { realHair } from './realHair'

function groom(style: Portrait['cut'], index = 0) {
  const { recipe } = people[index]
  const { points, skeleton } = humanForm(new Scene(), recipe)
  const head = skeleton.getBoneByName('Head')!
  realHair(head, points, style, recipe.hairColor)
  const mesh = head.getObjectByName('HairStrands') as Mesh | undefined
  return { mesh, head, points }
}

it.each(cuts)(
  'fits the %s groom to the head with standard indexed meshes and an alpha-cut atlas',
  (style) => {
    const { mesh, head } = groom(style)
    if (style === 'none') {
      expect(mesh).toBeUndefined()
      expect(head.getObjectByName('HairRoots')).toBeUndefined()
      expect(head.getObjectByName('HairWisps')).toBeUndefined()
      expect(head.getObjectByName('HairFibres')).toBeUndefined()
      return
    }
    expect(mesh!.parent).toBe(head)
    const material = mesh!.material as MeshPhysicalMaterial
    expect(material.isMeshPhysicalMaterial).toBe(true)
    expect(material.alphaTest).toBeGreaterThan(0)
    // Alpha-to-coverage produces white speckles in a transparent capture.
    expect(material.alphaToCoverage).toBe(false)
    expect(material.anisotropy).toBeGreaterThan(0.5)
    const { tangent, normal } = mesh!.geometry.attributes
    const along = new Vector3(),
      outward = new Vector3()
    let drift = 0
    for (let i = 0; i < normal.count; i++) {
      along.fromBufferAttribute(tangent, i)
      outward.fromBufferAttribute(normal, i)
      drift = Math.max(
        drift,
        Math.abs(along.lengthSq() - 1),
        Math.abs(along.dot(outward)),
        Math.abs(Math.abs(tangent.getW(i)) - 1),
      )
    }
    expect(drift).toBeLessThan(0.0001)
    expect((material.map as DataTexture).image.data).toBeInstanceOf(Uint8Array)
    const fibres = head.getObjectByName('HairFibres') as Mesh
    expect(fibres.parent).toBe(head)
    expect((fibres.material as MeshPhysicalMaterial).map).toBeNull()
    for (const part of [mesh!, fibres, head.getObjectByName('HairRoots') as Mesh]) {
      const { index, attributes } = part.geometry
      const { position, normal } = attributes
      expect(position.count).toBeLessThan(65536)
      expect(index!.array.every((i) => i < position.count)).toBe(true)
      expect(position.array.every(Number.isFinite)).toBe(true)
      const n = new Vector3()
      let error = 0
      for (let i = 0; i < normal.count; i++)
        error = Math.max(error, Math.abs(n.fromBufferAttribute(normal, i).lengthSq() - 1))
      expect(error).toBeLessThan(0.0001)
    }
  },
)

// A layer of Leila's waves previously passed through the skin under her eye.
// Check the cheek in the same bind coordinates as the fitted head.
it.each(['waves', 'bob'] as const)(
  'keeps the inner %s layers away from the eye and cheek',
  (style) => {
    const { mesh, head, points } = groom(style, style === 'waves' ? 0 : 2)
    const eye = points[13606 * 3 + 1]
    const midpoint = (j: number) =>
      Array.from({ length: 8 }, (_, i) => points[(j + i) * 3 + 2]).reduce((a, b) => a + b, 0) / 8
    const z = (midpoint(14070) + midpoint(14566)) / 2
    const width = points[11998 * 3]
    const depth = points[5320 * 3 + 2] - z
    for (const part of [
      mesh!,
      head.getObjectByName('HairFibres') as Mesh,
      head.getObjectByName('HairWisps') as Mesh,
    ]) {
      const { position } = part.geometry.attributes
      let clearance = Infinity
      for (let i = 0; i < position.count; i++) {
        const dy = position.getY(i) - eye
        const dz = position.getZ(i) - z
        if (dy > -0.05 && dy < 0.007 && dz > 0.02) {
          clearance = Math.min(clearance, Math.hypot(position.getX(i) / width, dz / depth))
        }
      }
      expect(clearance).toBeGreaterThan(1.08)
      expect(clearance).toBeLessThan(1.4)
    }
  },
)

// Walk the actual triangles. Each disconnected fibre should have two closed
// ends, a tapered tip and a continuous run of triangular cross-sections.
it.each(cuts.filter((s) => s !== 'none'))('builds independent tapered strands for %s', (style) => {
  const mesh = groom(style).head.getObjectByName('HairFibres') as Mesh
  const g = mesh.geometry
  const { position, color } = g.attributes
  const indices = g.index!.array
  expect(indices).toBeInstanceOf(Uint16Array)
  expect(color.array.every((c) => Number.isFinite(c) && c >= 0 && c <= 1)).toBe(true)
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  let caps = 0,
    largestRatio = 0,
    rootWidth = 0,
    previousEnd = -1
  for (let i = 0; i < indices.length; i += 3) {
    const u = indices[i],
      v = indices[i + 1],
      w = indices[i + 2]
    const first = Math.floor(u / 3),
      second = Math.floor(v / 3),
      third = Math.floor(w / 3)
    if (Math.max(first, second, third) - Math.min(first, second, third) > 1)
      throw Error('Disconnected hair rings')
    a.fromBufferAttribute(position, u)
    b.fromBufferAttribute(position, v).sub(a)
    c.fromBufferAttribute(position, w).sub(a)
    const width = b.length()
    if (b.cross(c).lengthSq() === 0) throw Error('Degenerate fibre triangle')
    if (first === second && first === third) {
      if (caps % 2 === 0) {
        if (first !== previousEnd + 1) throw Error('Overlapping hair roots')
        rootWidth = width
      } else {
        largestRatio = Math.max(largestRatio, width / rootWidth)
        previousEnd = first
      }
      caps++
    }
  }
  expect(largestRatio).toBeLessThan(0.15)
  expect((previousEnd + 1) * 3).toBe(position.count)
  expect(caps).toBeGreaterThanOrEqual(3000)
  expect(caps / 2).toBe(mesh.userData.fibres)
  // Reserve distinct wisps along the hairline and the long fringe.
  if (style === 'bob' || style === 'waves') expect(caps / 2).toBeGreaterThan(1700)
})

it('reproduces a groom across rebuilds and reloads the solid fibres through glTF', async () => {
  const a = groom('coils', 1).head.getObjectByName('HairFibres') as Mesh
  const b = groom('coils', 1).head.getObjectByName('HairFibres') as Mesh
  const position = a.geometry.attributes.position.array
  expect(b.geometry.attributes.position.array.every((v, i) => v === position[i])).toBe(true)
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    },
  )
  try {
    const glb = (await new GLTFExporter().parseAsync(a, {
      binary: true,
    })) as ArrayBuffer
    expect(glb.byteLength).toBeLessThan(3 * 1024 * 1024)
    const { scene } = await new GLTFLoader().parseAsync(glb, '')
    const restored = scene.getObjectByName('HairFibres') as Mesh
    expect(restored.userData.fibres).toBe(a.userData.fibres)
    expect(restored.geometry.index!.count).toBe(a.geometry.index!.count)
    expect(restored.geometry.attributes.position.array.every((v, i) => v === position[i])).toBe(
      true,
    )
  } finally {
    vi.unstubAllGlobals()
  }
})

// Mipmapping can turn an entire dense lock transparent when its tip is
// only a few pixels wide. Measure actual coarse alpha coverage at the
// jaw rather than counting the number of authored ribbons.
it('keeps the dense bob underlayer visible in a portrait-size mip', () => {
  const groomed = groom('bob', 2)
  const material = groomed.mesh!.material as MeshPhysicalMaterial
  const { width, data } = (material.map as DataTexture).image
  let visible = 0
  for (let x = 32; x < 224; x += 32) {
    let opacity = 0
    for (let y = 304; y < 336; y++)
      for (let u = x; u < x + 32; u++) opacity += data![4 * (y * width + u) + 3]
    if (opacity / (32 * 32 * 255) > material.alphaTest) visible++
  }
  expect(visible).toBeGreaterThanOrEqual(4)
})

it.each(cuts.filter((style) => style !== 'none'))(
  'fills the crown, nape and both temples with fine, individually tapered %s wisps',
  (style) => {
    const { head, points } = groom(style)
    const wisps = head.getObjectByName('HairWisps') as Mesh
    expect(wisps).toBeInstanceOf(Mesh)
    const {
      attributes: { position },
      index,
    } = wisps.geometry
    expect(position.count).toBeLessThan(65536)
    expect(index!.array).toBeInstanceOf(Uint16Array)
    const eye = points[13606 * 3 + 1]
    const middle = (points[14070 * 3 + 2] + points[14566 * 3 + 2]) / 2
    const sectors = new Uint16Array(16)
    const p = new Vector3(),
      q = new Vector3()
    let crown = 0,
      nape = 0,
      left = 0,
      right = 0,
      roots = 0,
      tips = 0
    let width = 0
    const triangles = index!.array
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i],
        b = triangles[i + 1],
        c = triangles[i + 2]
      if (a % 3 || Math.max(b, c) !== a + 2 || Math.min(b, c) !== a + 1) continue
      p.fromBufferAttribute(position, a)
      const span = p.distanceTo(q.fromBufferAttribute(position, b))
      if (c > b) {
        if (span <= 0 || span >= width * 0.15) throw Error('Missing fine taper')
        tips++
      } else {
        if (span <= 0 || span > 0.00011) throw Error('Oversized hair root')
        width = span
        roots++
        const angle = Math.atan2(p.x, p.z - middle)
        sectors[Math.floor((8 * angle) / Math.PI + 8) % 16]++
        if (p.y > eye + 0.075) crown++
        if (p.y < eye - 0.024 && Math.abs(angle) > 2.5) nape++
        if (p.y < eye + 0.025 && Math.abs(Math.abs(angle) - 1.35) < 0.36) {
          if (p.x < 0) left++
          else right++
        }
      }
    }
    expect(Math.min(crown, left, right, nape, ...sectors)).toBeGreaterThan(5)
    expect(roots).toEqual(tips)
    expect(roots).toEqual(wisps.userData.fibres)
    expect(roots).toBeGreaterThan(1600)
  },
)

it('rounds the individual shafts on dense locks with opposing tangent-space normals', () => {
  vi.stubGlobal('Image', class {})
  try {
    const material = groom('waves').mesh!.material as MeshPhysicalMaterial
    expect(material.normalMap).toBeInstanceOf(DataTexture)
    const { width, height, data } = (material.normalMap as DataTexture).image
    const base = (material.map as DataTexture).image
    expect([width, height]).toEqual([base.width, base.height])
    let negative = 0,
      positive = 0
    for (let i = 0; i < data!.length; i += 4) {
      if (base.data![i + 3] < 110) continue
      if (data![i] < 90) negative++
      if (data![i] > 166) positive++
    }
    expect(Math.min(negative, positive)).toBeGreaterThan(12000)
  } finally {
    vi.unstubAllGlobals()
  }
})

// The knot stands proud of the head. Normals facing away from the head
// centre instead of around the knot produced a black, saw-toothed edge.
it('lights both sides of the bun around its own axis', () => {
  const { position, normal, uv } = groom('bun').mesh!.geometry.attributes
  let sampled = 0,
    facing = 0
  for (let i = 0; i < position.count; i += 2) {
    if (uv.getY(i) || Math.abs(uv.getY(i + 2) - 1 / 14) > 0.0001) continue
    // Inspect the widest part of each twisted loop near a quarter turn.
    const j = i + 12
    const x = (position.getX(j) + position.getX(j + 1)) / 2
    if (Math.abs(x) < 0.02) continue
    const nx = (normal.getX(j) + normal.getX(j + 1)) / 2
    sampled++
    if (Math.sign(x) * nx > 0.5) facing++
  }
  expect(sampled).toBeGreaterThan(70)
  expect(facing / sampled).toBeGreaterThan(0.9)
})

it.each(['waves', 'bob'] as const)('seeds a soft band of fine %s hairs across the part', (cut) => {
  const { head, points } = groom(cut, cut === 'bob' ? 2 : 0)
  const { index, attributes } = (head.getObjectByName('HairWisps') as Mesh).geometry
  const front = points[5320 * 3 + 2]
  const eye = points[13606 * 3 + 1]
  const x = cut === 'bob' ? 0.016 : 0.004
  const sides = [0, 0]
  for (let i = 0; i < index!.count; i += 3) {
    const root = index!.getX(i)
    if (index!.getX(i + 1) !== root + 2 || index!.getX(i + 2) !== root + 1) continue
    const p = new Vector3().fromBufferAttribute(attributes.position, root)
    if (Math.abs(p.x - x) < 0.016 && p.y > eye + 0.037 && p.y < eye + 0.067 && p.z > front - 0.022)
      sides[Number(p.x > x)]++
  }
  expect(Math.min(...sides)).toBeGreaterThan(50)
})

// In the rear three-quarter view, 3–4 mm wide underlayer tips poked out
// through the main locks in rectangular steps. Check the actual card edges,
// including those hidden by alpha masking on a close-up.
it.each(['waves', 'bob'] as const)(
  'feathers both layers of the %s cut down to fine ends',
  (style) => {
    const { position, uv } = groom(style).mesh!.geometry.attributes
    let ends = 0,
      widest = 0
    const a = new Vector3(),
      b = new Vector3()
    for (let i = 0; i < position.count; i += 2) {
      if (uv.getY(i) !== 1 || uv.getY(i - 2) < 0.92) continue
      widest = Math.max(
        widest,
        a.fromBufferAttribute(position, i).distanceTo(b.fromBufferAttribute(position, i + 1)),
      )
      ends++
    }
    expect(ends).toBeGreaterThan(800)
    expect(widest).toBeLessThan(0.0015)
  },
)

// A dark, smooth scalp was visible through open curls at the rear. The
// foundation needs volume under the free loops and a flush hairline.
it('supports the upper rear coils with a denser curled undercoat', () => {
  const { head, points } = groom('coils', 1)
  const roots = (head.getObjectByName('HairRoots') as Mesh).geometry.attributes.position
  const crown = Math.max(...points.filter((_, i) => i % 3 === 1 && i < 13380 * 3))
  const p = new Vector3()
  let top = 0
  for (let i = 0; i < roots.count; i++) {
    p.fromBufferAttribute(roots, i)
    top = Math.max(top, p.y)
  }
  expect(top - crown).toBeGreaterThan(0.015)
  expect(top - crown).toBeLessThan(0.03)
})

// The locks spreading over the nape formerly stopped in a row of square
// tabs up to 5 mm wide as seen from behind.
it.each(['crop', 'sweep'] as const)('tapers the short %s locks behind the ears', (style) => {
  const { position, uv } = groom(style).mesh!.geometry.attributes
  const a = new Vector3(),
    b = new Vector3()
  let largest = 0,
    count = 0
  for (let i = 0; i < position.count; i += 2) {
    if (uv.getY(i) !== 1 || Math.abs(uv.getY(i - 2) - 8 / 9) > 0.0001) continue
    largest = Math.max(
      largest,
      a.fromBufferAttribute(position, i).distanceTo(b.fromBufferAttribute(position, i + 1)),
    )
    count++
  }
  expect(count).toBeGreaterThan(300)
  expect(largest).toBeLessThan(0.001)
})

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
    for (const part of [mesh!, head.getObjectByName('HairFibres') as Mesh]) {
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
    const glb = (await new GLTFExporter().parseAsync(a, { binary: true })) as ArrayBuffer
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

import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  AnimationMixer,
  BufferGeometry,
  Float32BufferAttribute,
  LoadingManager,
  Mesh,
  Ray,
  Texture,
  Triangle,
  Vector3
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createFabric } from '../dist/creator.mjs'

// Independent post-step check. Use the GLB's actual rendered surface for
// free panels and the fitted collision shell for dense tops. No broad-phase
// data or contact normals from the simulator are used to count intersections.
function inspect(meshes) {
  const points = [],
    edges = [],
    faces = []
  const geometry = meshes.map((surface) => {
    const mesh = surface.proxy
    const position = mesh.geometry.attributes.position
    const indices = surface.fitted ? surface.indices : mesh.geometry.index.array
    const count = surface.fitted ? surface.positions.length : position.count
    const start = points.length,
      unique = new Set()
    for (let i = 0; i < count; i++) points.push(new Vector3())
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2]
      faces.push([a + start, b + start, c + start])
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a]
      ]) {
        const key = Math.min(p, q) * count + Math.max(p, q)
        if (!unique.has(key)) edges.push([p + start, q + start])
        unique.add(key)
      }
    }
    return { mesh, position, start, count, surface }
  })

  const ray = new Ray(),
    hit = new Vector3(),
    normal = new Vector3()
  const from = new Vector3(),
    to = new Vector3()
  // A ray exactly parallel to a triangle has no isolated intersection.
  // For coplanar segments clip the barycentric coordinates against all
  // three nonnegative half spaces of the triangle.
  function coplanar(x, y, a, b, c) {
    Triangle.getNormal(a, b, c, normal)
    const plane = normal.dot(a)
    if (Math.abs(normal.dot(x) - plane) > 1e-8 || Math.abs(normal.dot(y) - plane) > 1e-8) return false
    if (!Triangle.getBarycoord(x, a, b, c, from) || !Triangle.getBarycoord(y, a, b, c, to)) return false
    let low = 0,
      high = 1
    for (let k = 0; k < 3; k++) {
      const l = from.getComponent(k),
        r = to.getComponent(k)
      if (l < 0 && r < 0) return false
      if (l < 0) low = Math.max(low, l / (l - r))
      if (r < 0) high = Math.min(high, l / (l - r))
    }
    return low <= high
  }
  let maxOffset = 0
  const skinned = new Vector3()
  function step() {
    for (const { mesh, position, start, count, surface } of geometry) {
      if (!position.array.every(Number.isFinite)) throw Error('Non-finite render vertex')
      for (let i = 0; i < count; i++) {
        const p = points[start + i]
        if (surface.fitted) p.copy(surface.positions[i])
        else p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
        const s =
          surface.targets?.[i] ?? mesh.parent.getVertexPosition(i, skinned).applyMatrix4(mesh.parent.matrixWorld)
        maxOffset = Math.max(maxOffset, p.distanceTo(s))
      }
    }
    if (!Number.isFinite(maxOffset)) throw Error('Non-finite cloth position')
    let hits = 0
    for (const [i, j] of edges) {
      const x = points[i],
        y = points[j]
      const loX = Math.min(x.x, y.x),
        loY = Math.min(x.y, y.y),
        loZ = Math.min(x.z, y.z)
      const hiX = Math.max(x.x, y.x),
        hiY = Math.max(x.y, y.y),
        hiZ = Math.max(x.z, y.z)
      ray.origin.copy(x)
      const span = ray.direction.subVectors(y, x).lengthSq()
      if (!span) throw Error('Collapsed fabric edge')
      ray.direction.normalize()
      for (const [ia, ib, ic] of faces) {
        if (i === ia || i === ib || i === ic || j === ia || j === ib || j === ic) continue
        const a = points[ia],
          b = points[ib],
          c = points[ic]
        if (
          hiY < Math.min(a.y, b.y, c.y) ||
          loY > Math.max(a.y, b.y, c.y) ||
          hiX < Math.min(a.x, b.x, c.x) ||
          loX > Math.max(a.x, b.x, c.x) ||
          hiZ < Math.min(a.z, b.z, c.z) ||
          loZ > Math.max(a.z, b.z, c.z)
        )
          continue
        const intersection = ray.intersectTriangle(a, b, c, false, hit)
        if (intersection ? hit.distanceToSquared(x) <= span : coplanar(x, y, a, b, c)) hits++
      }
    }
    return hits
  }
  return { step, peak: () => maxOffset }
}

// If a change disables the detector, a clean report would be misleading.
// Exercise the same path on crossed, coplanar and separated surfaces first.
function checkDetector() {
  const geom = new BufferGeometry()
  const p = new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0.2, 0, 1], 3)
  geom.setAttribute('position', p)
  geom.setIndex([0, 1, 2, 3, 4, 5])
  const parent = new Mesh(geom),
    test = new Mesh(geom, parent.material)
  parent.add(test)
  const check = inspect([{ proxy: test }])
  if (check.step() === 0) throw Error('Missed a known crossing')
  p.setXYZ(3, 0, -0.3, 0)
  p.setXYZ(4, 0, 0.3, 0)
  p.setXYZ(5, 0.2, 0, 0)
  if (check.step() === 0) throw Error('Missed a known coplanar overlap')
  for (let i = 3; i <= 5; i++) p.setZ(i, 1)
  if (check.step() !== 0) throw Error('Reported a crossing between separated surfaces')
  geom.dispose()
  parent.material.dispose()
}

async function verify(file) {
  const bytes = await readFile(file)
  if (bytes.toString('ascii', 0, 4) !== 'glTF') throw Error('Choose an exported binary GLB')
  // Node does not need to decode photographs to evaluate physical motion.
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (!url.startsWith('data:') && !url.startsWith('blob:')) throw Error('Only self-contained GLBs are supported')
    return url
  })
  const loader = new GLTFLoader(manager).register(() => ({
    name: 'SkipImages',
    loadTexture: async () => new Texture()
  }))
  const { scene, animations } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  const walk = animations.find((c) => c.name === 'Walk')
  const hips = scene.getObjectByName('Hips')
  if (!walk || !hips) throw Error('Use the Workshop photo GLB with the Walk clip')
  const actor = createFabric(scene)
  try {
    let marked = 0
    scene.traverse((n) => {
      if (n.isSkinnedMesh && n.userData.workshopFabric) marked++
    })
    if (!actor.count || marked !== actor.count) throw Error('Missing or invalid Workshop cloth. Export a photo avatar.')
    const check = inspect(actor.surfaces)
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(walk).play()
    mixer.update(0)
    actor.reset()
    const offset = actor.surfaces.map(() => 0)
    const before = new Vector3(),
      after = new Vector3()
    const frames = 540
    let intersections = 0,
      firstFrame = null,
      failedFrames = 0
    for (let i = 0; i < frames; i++) {
      const dt = 1 / 60
      mixer.update(dt)
      // Inject a new path after the animation, independent of the saved clip.
      hips.position.x += 0.026 * Math.sin(i * 0.09)
      actor.update(dt, i >= 180 && i < 360 ? -20 : 20)
      // Verify transfer to the actual render mesh independently of contacts.
      // Check every output vertex twice per second against the bare skin.
      if (i % 30 === 0)
        actor.surfaces.forEach(({ mesh, proxy }, j) => {
          const source = mesh.geometry.attributes.position,
            output = proxy.geometry.attributes.position
          if (source.count !== output.count) throw Error('Unexpected vertex count')
          for (let k = 0; k < source.count; k++) {
            mesh.applyBoneTransform(k, before.fromBufferAttribute(source, k)).applyMatrix4(mesh.matrixWorld)
            after.fromBufferAttribute(output, k).applyMatrix4(proxy.matrixWorld)
            offset[j] = Math.max(offset[j], before.distanceTo(after))
          }
        })
      const hits = check.step()
      if (hits) {
        intersections += hits
        firstFrame ??= i + 1
        failedFrames++
      }
    }
    const peakOffsetMm = Math.round(check.peak() * 1000)
    console.log(
      JSON.stringify({
        file: basename(file),
        frames,
        surfaces: actor.surfaces.map((s, j) => ({
          mesh: s.mesh.name,
          collision: s.fitted ? 'fitted shell' : 'rendered panel',
          triangles: s.indices.length / 3,
          renderVertices: s.proxy.geometry.attributes.position.count,
          sampledRenderOffsetMm: Math.round(offset[j] * 1000)
        })),
        vertices: actor.vertices,
        triangles: actor.triangles,
        peakOffsetMm,
        contacts: actor.stats,
        failedFrames,
        firstFrame,
        intersections
      })
    )
    if (intersections || !peakOffsetMm || offset.some((value) => !Number.isFinite(value) || value < 0.0005))
      process.exitCode = 1
  } finally {
    actor.dispose()
  }
}

checkDetector()
const files = process.argv.slice(2)
if (!files.length) throw Error('Pass the path of at least one Workshop photo GLB')
for (const file of files) {
  try {
    await verify(file)
  } catch (err) {
    console.error(basename(file), err.message)
    process.exitCode = 1
  }
}

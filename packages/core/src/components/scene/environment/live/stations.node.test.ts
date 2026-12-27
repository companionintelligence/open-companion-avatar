import * as T from 'three'
import { it, expect } from 'vitest'
import { Kit } from '../dioramas/kit'
import { fieldScene } from './episodes'
import { stalls, surveys } from './places'
import { station, counter } from './stations'
import type { JourneyId } from '../environmentTypes'

// The camera, walk graph and click targets all depend on these actual
// footprints. Include the moving parts and ignore only light billboards.
function footprint(g: T.Group) {
  const p = new T.Vector3()
  let radius = 0,
    width = 0,
    minZ = 0,
    maxZ = 0
  g.updateMatrixWorld(true)
  const inverse = g.matrixWorld.clone().invert()
  g.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    const vertex = child.geometry.attributes.position
    const m = inverse.clone().multiply(child.matrixWorld)
    const local = new T.Matrix4()
    for (let j = 0; j < (child instanceof T.InstancedMesh ? child.count : 1); j++) {
      if (child instanceof T.InstancedMesh) child.getMatrixAt(j, local)
      for (let i = 0; i < vertex.count; i++) {
        p.fromBufferAttribute(vertex, i).applyMatrix4(local).applyMatrix4(m)
        radius = Math.max(radius, Math.hypot(p.x, p.z))
        width = Math.max(width, Math.abs(p.x))
        minZ = Math.min(minZ, p.z)
        maxZ = Math.max(maxZ, p.z)
      }
    }
  })
  return { radius, width, minZ, maxZ }
}
const ids = Object.keys(surveys) as JourneyId[]
it.each(ids)('fits the radio and the instruments inside the %s walk obstacles', (id) => {
  const k = new Kit()
  try {
    const floor = fieldScene(id).stage.floor
    const post = floor.circles![1]
    const answer = station(k, id, post.x, post.z)
    const use = stalls(id).map(([x, z], i) => counter(k, id, [x, 0, z], i === 0))
    k.finish()
    answer(true, 1)
    use.forEach((run) => run(true))
    k.ticks.forEach((tick) => tick(1, 1))
    expect(footprint(k.root.getObjectByName('Relay radio') as T.Group).radius).toBeLessThanOrEqual(post.radius)
    const benches = k.root.children.filter((c) => c instanceof T.Group && c.name !== 'Relay radio') as T.Group[]
    expect(benches).toHaveLength(stalls(id).length)
    expect(floor.objects).toHaveLength(benches.length + 1)
    const guest = fieldScene(id).stage.things.find((t) => t.id === 'guest')!
    const aisle = floor.objects.at(-1)!
    expect(aisle[0].x).toBeLessThanOrEqual(guest.at[0] - 0.825)
    expect(aisle[1].x).toBeGreaterThanOrEqual(guest.at[0] + 0.825)
    expect(aisle[0].z).toBeLessThanOrEqual(guest.at[2] - 2.2)
    expect(aisle[2].z).toBeGreaterThanOrEqual(guest.at[2] + 0.44)
    for (const [i, g] of benches.entries()) {
      const bounds = footprint(g)
      const rect = floor.objects![i]
      expect(bounds.width).toBeLessThanOrEqual(rect[1].x - g.position.x)
      expect(bounds.minZ).toBeGreaterThanOrEqual(rect[0].z - g.position.z)
      expect(bounds.maxZ).toBeLessThanOrEqual(rect[2].z - g.position.z)
    }
  } finally {
    k.dispose()
  }
})

it('keeps the timing board clear of Safiya at the workshop photo finish', () => {
  const k = new Kit()
  try {
    const post = fieldScene('workshop').stage.floor.circles![1]
    station(k, 'workshop', post.x, post.z)
    k.finish()
    k.root.updateMatrixWorld(true)
    // Portrait camera at the inspection mark, with rays to both cheeks.
    const eye = new T.Vector3(-4.829, 2.682, .796)
    for (const x of [-4.855, -4.735]) {
      const face = new T.Vector3(x, 1.902, -2.855).sub(eye)
      const ray = new T.Raycaster(eye, face.clone().normalize(), 0, face.length())
      expect(ray.intersectObject(k.root, true)).toHaveLength(0)
    }
  } finally {
    k.dispose()
  }
})

import { Bone, BufferAttribute, Mesh, Scene, Skeleton, SkinnedMesh, Vector3 } from 'three'
import type { Portrait } from './portraits'

const sectors = 16
const smooth = (value: number) => {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}
type Guide = { samples: Vector3[]; mass: number; loose: boolean }

// Fit two-link guide chains to the actual strand paths. Each lock has its own
// length and stiffness, but adjacent fibres share one simulated guide. The same
// weights drive the ribbon edges and the solid rings without opening the tips.
export function strandRig(scene: Scene, head: Bone, centre: Vector3, style: Portrait['cut']) {
  const guides: Guide[] = []
  const regions = new Map<number, number>()
  const along = new Float32Array(64)
  function layer(sides: number) {
    const ids = new Uint8Array(65536 * 4)
    const weights = new Uint8Array(ids.length)
    let offset = 0
    function add(path: Vector3[]) {
      if (path.length > along.length || offset + 4 * sides * path.length > ids.length)
        throw Error('Hair guide budget exceeded.')
      const end = path.length - 1
      for (let i = 1; i <= end; i++) along[i] = along[i - 1] + path[i].distanceTo(path[i - 1])
      const length = Math.max(0.00001, along[end])
      const loose =
        (style === 'bob' || style === 'waves') && path[end].y < centre.y - 0.073 && length > 0.12
      const p = path[Math.round(end * 0.76)]
      const azimuth = Math.atan2(p.x - centre.x, p.z - centre.z)
      const region =
        ((Math.round((azimuth * sectors) / (2 * Math.PI)) + sectors) % sectors) +
        (loose ? sectors : 0)
      let slot = regions.get(region)
      if (slot === undefined) {
        slot = guides.length
        regions.set(region, slot)
        guides.push({ samples: [new Vector3(), new Vector3(), new Vector3()], mass: 0, loose })
      }
      const guide = guides[slot]
      const mass = Math.min(length, 0.32)
      guide.mass += mass
      guide.samples[0].addScaledVector(path[Math.round(end * (loose ? 0.54 : 0.12))], mass)
      guide.samples[1].addScaledVector(path[Math.round(end * (loose ? 0.77 : 0.59))], mass)
      guide.samples[2].addScaledVector(path[end], mass)
      // All root vertices bind entirely to Head. Delay bend on long locks
      // until they clear the cheek. Flyaways flex more than the ribbon bed.
      const start = loose ? 0.48 : 0.03
      const variation =
        sides === 3 ? 0.94 + 0.06 * Math.sin(1731 * p.x + 831 * p.y + 1123 * p.z) : 0.9
      const flex =
        variation *
        (loose
          ? 0.9 + 0.1 * smooth(length * 3)
          : (style === 'bun' ? 0.28 : 0.76) * (0.32 + 0.68 * smooth(length * 10)))
      const first = 1 + slot * 3
      for (let i = 0; i <= end; i++) {
        const t = (along[i] / length - start) / (1 - start)
        const free = Math.round(255 * flex * smooth(t * 1.58))
        const tip = Math.round(free * smooth((t - 0.27) * 1.45))
        for (let side = 0; side < sides; side++) {
          weights[offset] = 255 - free
          weights[offset + 1] = free - tip
          weights[offset + 2] = tip
          if (free > tip) ids[offset + 1] = first
          if (tip > 0) ids[offset + 2] = first + 1
          offset += 4
        }
      }
    }
    function bind(source: Mesh, skeleton: Skeleton) {
      const geometry = source.geometry
      if (offset !== geometry.attributes.position.count * 4)
        throw Error('Hair binding missed a strand.')
      geometry.setAttribute('skinIndex', new BufferAttribute(ids.slice(0, offset), 4))
      geometry.setAttribute('skinWeight', new BufferAttribute(weights.slice(0, offset), 4, true))
      const mesh = new SkinnedMesh(geometry, source.material)
      mesh.name = source.name
      mesh.userData = source.userData
      mesh.bind(skeleton)
      mesh.frustumCulled = false
      scene.add(mesh)
    }
    return { add, bind }
  }
  const ribbons = layer(2),
    fibres = layer(3),
    wisps = layer(3)
  function finish(ribbon: Mesh, solid: Mesh, fine: Mesh) {
    // A separate palette keeps the original 64 body joints and garment
    // bindings unchanged. Both surfaces share the same fitted guide skeleton.
    const bones = [head]
    for (const [i, g] of guides.entries()) {
      let parent = head
      for (const [j, p] of g.samples.entries()) {
        const joint = new Bone()
        joint.name = 'HairGuide' + i + '_' + j
        joint.position.copy(p).divideScalar(g.mass)
        parent.attach(joint)
        if (j && joint.position.lengthSq() < 1e-6) joint.position.set(0, 0.003, 0)
        if (!j && g.loose) joint.userData.loose = true
        bones.push(joint)
        parent = joint
      }
    }
    head.updateWorldMatrix(true, true)
    const scalp = head.worldToLocal(centre.clone())
    solid.userData.scalp = scalp.toArray()
    // External VRM spring solvers enforce colliders even in the bind pose.
    // Keep them inside every fitted guide endpoint, allowing for hit radii.
    const chest = scene.getObjectByName('Spine2')!
    const point = new Vector3()
    let skull = 0.073,
      shoulder = 0.055
    for (let i = 2; i < bones.length; i++) {
      if (i % 3 === 1) continue
      bones[i].getWorldPosition(point)
      skull = Math.min(skull, head.worldToLocal(point).distanceTo(scalp) - 0.009)
      bones[i].getWorldPosition(point)
      chest.worldToLocal(point)
      shoulder = Math.min(
        shoulder,
        Math.hypot(Math.max(0, Math.abs(point.x) - 0.207), point.y - 0.049, point.z) - 0.009,
      )
    }
    solid.userData.skullRadius = Math.max(0.001, skull)
    solid.userData.shoulderRadius = Math.max(0.001, shoulder)
    const skeleton = new Skeleton(bones)
    ribbons.bind(ribbon, skeleton)
    fibres.bind(solid, skeleton)
    wisps.bind(fine, skeleton)
  }
  return { ribbon: ribbons.add, fibre: fibres.add, wisp: wisps.add, finish }
}

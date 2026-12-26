import { Matrix4, Quaternion, Vector3, type Object3D, type SkinnedMesh } from 'three'

// June's Head points along its local bone axis. The hair is authored in neutral model axes, in metres.
export const rest = new Quaternion(0.53804, 0.45882, 0.53804, 0.45882).normalize()

// Trace connected pieces so a rear tie can be removed whole even where it overlaps the scalp.
// Never edit the position or morph streams. The face packer addresses both by the original vertex id.
export function frontIndices(indices: ArrayLike<number>, depth: Float32Array, cut: number) {
  const ids = Int32Array.from(depth, (_, i) => i)
  function root(i: number) {
    while (i !== ids[i]) {
      ids[i] = ids[ids[i]]
      i = ids[i]
    }
    return i
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = root(indices[i])
    ids[root(indices[i + 1])] = a
    ids[root(indices[i + 2])] = a
  }
  const hide = new Set<number>()
  for (let i = 0; i < depth.length; i++) if (depth[i] < cut) hide.add(root(i))
  const kept: number[] = []
  for (let i = 0; i < indices.length; i++) if (!hide.has(root(indices[i]))) kept.push(indices[i])
  return kept
}

export function hideTie(scene: Object3D, head: Object3D) {
  const edits: (() => () => void)[] = []
  scene.traverse((child) => {
    const skin = child as SkinnedMesh
    if (!skin.isSkinnedMesh || Array.isArray(skin.material)) return
    const name = skin.material.name
    if (name !== 'f007_head' && name !== 'f007_opacity') return
    const geo = skin.geometry,
      ix = geo.index,
      slot = skin.skeleton.bones.indexOf(head as (typeof skin.skeleton.bones)[number])
    if (!ix || slot < 0) return
    const toRest = new Matrix4()
      .makeRotationFromQuaternion(rest)
      .multiply(skin.skeleton.boneInverses[slot])
      .multiply(skin.bindMatrix)
    const pos = geo.attributes.position,
      depth = new Float32Array(pos.count),
      point = new Vector3()
    for (let i = 0; i < pos.count; i++) depth[i] = point.fromBufferAttribute(pos, i).applyMatrix4(toRest).z
    const kept = frontIndices(ix.array, depth, name === 'f007_head' ? -0.12 : 0)
    if (!kept.length || kept.length === ix.count) return
    edits.push(() => {
      // Keep the geometry identity. The renderer has already packed the facial morph textures.
      const before = ix.array.slice()
      ix.array.set(kept)
      ix.array.fill(0, kept.length) // degenerate triangles instead of changing group ranges
      ix.needsUpdate = true
      return () => {
        ix.array.set(before)
        ix.needsUpdate = true
      }
    })
  })
  if (edits.length !== 2) throw Error('June hair requires the separated head and eyelash meshes')
  const restore = edits.map((apply) => apply())
  return () => restore.forEach((fn) => fn())
}

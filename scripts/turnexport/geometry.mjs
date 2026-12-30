import { createRequire } from 'node:module'
import { at, cross, unit, toMetres, turn } from '../avatar-mesh.mjs'

const core = createRequire(new URL('../../packages/core/package.json', import.meta.url))
const { Matrix4, Quaternion, Vector3 } = core('three')
const { MeshoptSimplifier } = createRequire(core.resolve('@types/three/package.json'))('meshoptimizer')
await MeshoptSimplifier.ready

// Transform each absolute joint origin, then solve back to local coordinates.
// The original bone axes are retained, so rotation clips stay on their original axes.
// Exported vertex positions are in world metres and both skinned nodes are identity.
export function fitSkeleton(gltf, warp) {
  const frames = []
  function visit(id, parent, fittedParent) {
    const n = gltf.nodes[id]
    const world = new Matrix4()
      .compose(new Vector3(...(n.translation ?? [])), new Quaternion(...(n.rotation ?? [])), new Vector3(1, 1, 1))
      .premultiply(parent)
    const fitted = world.clone()
    if (n.translation) {
      fitted.setPosition(...warp(world.elements.slice(12, 15)))
      n.translation = new Vector3().setFromMatrixPosition(fitted).applyMatrix4(fittedParent.clone().invert()).toArray()
    }
    frames[id] = fitted
    for (const child of n.children ?? []) visit(child, world, fitted)
  }
  for (const i of gltf.scenes[0].nodes) visit(i, new Matrix4(), new Matrix4())
  return gltf.skins.map((skin) => new Float32Array(skin.joints.flatMap((j) => frames[j].clone().invert().elements)))
}

function difference(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

// The columns of the cofactor matrix transport normals under nonuniform scaling.
// Sample the local differential once per rest vertex, including seam duplicates.
function normalTransport(warp, p, base) {
  const [x, y, z] = p,
    h = 0.00001
  const dx = difference(warp([x + h, y, z]), base)
  const dy = difference(warp([x, y + h, z]), base)
  const dz = difference(warp([x, y, z + h]), base)
  const a = cross(dy, dz),
    b = cross(dz, dx),
    c = cross(dx, dy)
  return ([nx, ny, nz]) => unit([0, 1, 2].map((k) => a[k] * nx + b[k] * ny + c[k] * nz))
}

export function fitPrimitive(mesh, warp) {
  const { position, normal, bind, targets } = mesh
  for (let i = 0; i < position.length / 3; i++) {
    const local = at(position, i),
      n = at(normal, i)
    const p = toMetres(bind, local),
      base = warp(p)
    const transport = normalTransport(warp, p, base)
    const normal0 = transport(turn(bind, n))
    for (const target of targets) {
      const index = 3 * i
      if (target.position[index] || target.position[index + 1] || target.position[index + 2]) {
        const v = local.map((p, k) => p + target.position[index + k])
        target.position.set(difference(warp(toMetres(bind, v)), base), index)
      }
      const dn = target.normal
      if (dn && (dn[index] || dn[index + 1] || dn[index + 2])) {
        const newN = transport(
          turn(
            bind,
            n.map((p, k) => p + dn[index + k])
          )
        )
        dn.set(difference(newN, normal0), index)
      }
    }
    position.set(base, 3 * i)
    normal.set(normal0, 3 * i)
  }
  return mesh
}

export function reduceMesh(mesh, material) {
  if (material.endsWith('_opacity')) return mesh // hair cards are cutouts with open edges
  const ratio = material.endsWith('_head') ? 0.51 : 0.36
  const [indices] = MeshoptSimplifier.simplify(
    Uint32Array.from(mesh.triangles),
    Float32Array.from(mesh.position),
    3,
    Math.floor((mesh.triangles.length * ratio) / 3) * 3,
    0.016,
    ['LockBorder']
  )
  const seen = new Map(),
    ids = []
  const triangles = indices.map((v) => {
    if (!seen.has(v)) seen.set(v, ids.push(v) - 1)
    return seen.get(v)
  })
  function take(source, stride = 3) {
    const out = new Float32Array(ids.length * stride)
    ids.forEach((v, i) => {
      for (let k = 0; k < stride; k++) out[i * stride + k] = source[v * stride + k]
    })
    return out
  }
  return {
    triangles,
    position: take(mesh.position),
    normal: take(mesh.normal),
    joints: take(mesh.joints, 4),
    weights: take(mesh.weights, 4),
    others: { TEXCOORD_0: take(mesh.others.TEXCOORD_0, 2) },
    targets: mesh.targets.map((t) => ({ position: take(t.position) }))
  }
}

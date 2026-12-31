import { BufferGeometry, DynamicDrawUsage, MathUtils, Matrix4, Mesh, type Object3D, SkinnedMesh, Vector3 } from 'three'
import { bodyContacts } from './fabricBody'
import { portraitMaterial, portraitShell } from './realClothShell'
import type { Portrait } from './portraits'
import { fittedShell } from './fabricFitted'
import { type ContactStats, type Endpoint, surfaceContacts, topology } from './fabricContacts'

export { compactClothPlayback } from './clothPlayback'
export { bakePortraitCloth } from './realClothBake'
export { sparseExpressions } from './realSparse'

export type FabricMaterial = 'Silk' | 'Cotton' | 'Denim'
export type FabricOptions = {
  height: number
  thickness?: number
  tether?: number
}
type FabricTag = Required<FabricOptions> & {
  version: 1
  pins: number[]
  mode?: 'fitted'
  cut?: 'stylized' | 'portrait'
  look?: Portrait['look']
  strength?: number
}
const active = new WeakMap<SkinnedMesh, { proxy: Mesh; dispose: () => void }>()
const maxVertices = 4096
const maxTriangles = 8192
const maxFittedVertices = 100_000
function valid(mesh: SkinnedMesh, v: FabricTag, trim = false) {
  const n = mesh.geometry.attributes.position?.count
  const index = mesh.geometry.index
  const fitted = v?.mode === 'fitted'
  const bounded =
    v?.version === 1 &&
    (v.cut === undefined ||
      (fitted && v.cut === 'portrait' && v.look && typeof v.look === 'string' && !!portraitMaterial(v.look)) ||
      (fitted && v.cut === 'stylized' && typeof v.strength === 'number' && v.strength > 0 && v.strength <= 1)) &&
    (v.mode === undefined ||
      (fitted && mesh.geometry.attributes.normal?.count === n && mesh.geometry.attributes.normal.itemSize === 3)) &&
    n >= 3 &&
    n <= (fitted ? maxFittedVertices : maxVertices) &&
    index &&
    index.count >= 3 &&
    index.count <= 3 * (fitted ? maxFittedVertices * 2 : maxTriangles) &&
    index.count % 3 === 0 &&
    mesh.geometry.attributes.skinWeight?.count === n &&
    mesh.geometry.attributes.skinIndex?.count === n &&
    Array.isArray(v.pins) &&
    v.pins.length > 0 &&
    v.pins.length < n &&
    v.pins.every((i) => Number.isInteger(i) && i >= 0 && i < n) &&
    Number.isFinite(v.height) &&
    v.height >= 0.5 &&
    v.height <= 3 &&
    Number.isFinite(v.thickness) &&
    v.thickness >= 0.00025 &&
    v.thickness <= 0.04 &&
    Number.isFinite(v.tether) &&
    v.tether >= 0 &&
    v.tether <= 1 &&
    index.itemSize === 1 &&
    mesh.skeleton?.bones.length &&
    mesh.skeleton.bones.length === mesh.skeleton.boneInverses.length
  if (!bounded || !index) return false
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  if (position.itemSize !== 3 || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4) return false
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))) return false
    if (fitted) {
      const { normal } = mesh.geometry.attributes
      if (
        Math.abs(position.getX(i)) > v.height ||
        Math.abs(position.getZ(i)) > v.height ||
        position.getY(i) < (trim || v.cut === 'portrait' ? -v.height : v.height * 0.25) ||
        position.getY(i) > v.height ||
        !Number.isFinite(normal.getX(i) + normal.getY(i) + normal.getZ(i))
      )
        return false
    }
    let total = 0
    for (let k = 0; k < 4; k++) {
      const id = skinIndex.getComponent(i, k),
        weight = skinWeight.getComponent(i, k)
      if (!Number.isInteger(id) || id < 0 || id >= mesh.skeleton.bones.length || !Number.isFinite(weight) || weight < 0)
        return false
      total += weight
    }
    if (Math.abs(total - 1) > 0.01) return false
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2)
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      !Number.isInteger(c) ||
      Math.min(a, b, c) < 0 ||
      Math.max(a, b, c) >= n ||
      a === b ||
      b === c ||
      a === c
    )
      return false
  }
  return true
}

// Mark a welded, indexed skinned cloth surface. No executable code travels
// in the GLB. Non-simulating viewers receive an ordinary skinned garment.
export function markFabric(mesh: SkinnedMesh, pins: number[], options: FabricOptions) {
  const tag: FabricTag = {
    version: 1,
    pins: Array.from(new Set(pins)),
    height: options.height,
    thickness: options.thickness ?? 0.004,
    tether: options.tether ?? 0.02
  }
  if (!valid(mesh, tag)) throw Error('Expected an indexed, pinned Workshop garment in metres.')
  mesh.userData.workshopFabric = tag
}

// Preserve the scan's own pin indices in the GLB. The fitted solver can
// reconstruct its welded shell from the reference mesh after loading.
export function markFittedTop(scene: Object3D) {
  const top = scene.getObjectByName('Wolf3D_Outfit_Top')
  if (!(top instanceof SkinnedMesh)) return
  const height = scene.userData.captureRig?.height
  const style = scene.userData.captureRig?.outfit?.style
  const tag: FabricTag = {
    version: 1,
    mode: 'fitted',
    height,
    pins: top.userData.scanPins,
    thickness: height * 0.0018,
    tether: style === 'vest' ? 0.33 : style === 'jacket' ? 0.16 : 0.21
  }
  if (valid(top, tag)) top.userData.workshopFabric = tag
  else delete top.userData.workshopFabric
}

export function markPortraitOutfit(scene: Object3D, look: Portrait['look']) {
  const top = scene.getObjectByName('Wardrobe')
  const material = portraitMaterial(look)
  if (!(top instanceof SkinnedMesh) || !material) return
  const { position } = top.geometry.attributes
  if (look === 'skirt' && top.userData.workshopFabric?.cut !== 'portrait') {
    // The source skirt can be less than 1 mm from the thighs. Reserve ease
    // for sliding and bending before fitting the simulation cage.
    const hip = top.skeleton.getBoneByName('Hips')!.position.y
    // The matching blouse is cut close to the wrists, where the hand mesh
    // extends up the forearm. Preserve clearance around both fitted cuffs.
    const wrists = ['LeftHand', 'RightHand'].map((name) => {
      const bone = top.skeleton.getBoneByName(name)!
      return new Vector3().setFromMatrixPosition(
        top.skeleton.boneInverses[top.skeleton.bones.indexOf(bone)].clone().invert()
      )
    })
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const wrist = wrists[x > 0 ? 0 : 1]
      const radial = MathUtils.smoothstep(Math.abs(x) - Math.abs(wrist.x), -0.165, -0.095) * 0.21
      if (radial > 0) {
        position.setY(i, position.getY(i) + radial * (position.getY(i) - wrist.y))
        position.setZ(i, position.getZ(i) + radial * (position.getZ(i) - wrist.z))
      }
      const z = position.getZ(i) - 0.028
      const ease = Math.max(0, Math.min(1, (hip - 0.036 - position.getY(i)) / 0.13))
      position.setZ(i, position.getZ(i) + ease * Math.min(1, Math.max(-1, z / 0.077)) * 0.014)
    }
    position.needsUpdate = true
  }
  const pins: number[] = []
  let y = 0
  for (let i = 0; i < position.count; i++) y = Math.max(y, position.getY(i))
  for (let i = 0; i < position.count; i++)
    if (position.getY(i) > y - 0.041 && Math.abs(position.getX(i)) < 0.151) pins.push(i)
  const tag: FabricTag = {
    version: 1,
    mode: 'fitted',
    cut: 'portrait',
    look,
    pins,
    height: Math.min(3, y + 0.28),
    tether: material.tether,
    thickness: material.thickness
  }
  if (valid(top, tag)) top.userData.workshopFabric = tag
}

export function markStylizedTop(scene: Object3D, motion: number) {
  const top = scene.getObjectByName('Top')
  if (!(top instanceof SkinnedMesh) || !motion) return
  const strength = motion / 100
  const pins: number[] = []
  const attr = top.geometry.attributes.position
  // The collar seam is the anchor. The tunic and jacket hems stay free.
  for (let i = 0; i < attr.count; i++) if (attr.getY(i) > 1.331 && Math.abs(attr.getX(i)) < 0.146) pins.push(i)
  const tag: FabricTag = {
    version: 1,
    mode: 'fitted',
    cut: 'stylized',
    height: 1.81,
    strength,
    pins,
    thickness: 0.003,
    tether: 0.43 - 0.26 * strength
  }
  if (valid(top, tag)) top.userData.workshopFabric = tag
}

function matchingTrim(top: SkinnedMesh, tag: FabricTag) {
  if (tag.cut !== 'stylized') return
  const trim = top.parent?.children.find((m) => m.name === 'Details')
  if (
    !(trim instanceof SkinnedMesh) ||
    trim.userData.workshopFabric ||
    !trim.bindMatrix.equals(top.bindMatrix) ||
    !trim.matrix.equals(top.matrix) ||
    trim.skeleton?.bones.length !== top.skeleton.bones.length ||
    !trim.skeleton.bones.every((bone, i) => bone === top.skeleton.bones[i]) ||
    !valid(trim, { ...tag, pins: [0] }, true)
  )
    return
  return trim
}

// Export only the original skin, even while the viewport is simulating.
// The render proxy is the only extra node and shares the original material.
export async function withFabricRest<T>(scene: Object3D, fn: () => Promise<T>): Promise<T> {
  const hidden: Mesh[] = []
  scene.traverse((n) => {
    const proxy = n instanceof SkinnedMesh ? active.get(n)?.proxy : undefined
    if (proxy?.visible) {
      hidden.push(proxy)
      proxy.visible = false
    }
  })
  try {
    return await fn()
  } finally {
    for (const proxy of hidden) proxy.visible = true
  }
}

const vectors = (n: number) => Array.from({ length: n }, () => new Vector3())

// Call update after advancing the skeleton and before rendering. The body
// animation can come from any source. Units are seconds and metres. Advance
// all marked panels in one solve so they can also collide with each other.
export function createFabric(scene: Object3D, material?: FabricMaterial) {
  const meshes: {
    mesh: SkinnedMesh
    fit: ReturnType<typeof fittedShell | typeof portraitShell>
    index: ArrayLike<number>
  }[] = []
  let size = 0
  let renderVertices = 0
  const indices: number[] = []
  scene.traverse((n) => {
    if (!(n instanceof SkinnedMesh) || !valid(n, n.userData.workshopFabric)) return
    const tag: FabricTag = n.userData.workshopFabric
    if (renderVertices + n.geometry.attributes.position.count > maxFittedVertices + maxVertices) return
    const fit =
      tag.cut === 'portrait' && tag.look
        ? portraitShell(n, tag.look)
        : tag.mode === 'fitted'
          ? fittedShell(
              n,
              tag.height,
              tag.pins,
              tag.cut === 'stylized' ? tag.strength : undefined,
              matchingTrim(n, tag)
            )
          : undefined
    if (tag.mode === 'fitted' && !fit) return
    const add = fit?.rest.length ?? n.geometry.attributes.position.count
    const index = fit?.indices ?? n.geometry.index!.array
    if (size + add > maxVertices || indices.length + index.length > 3 * maxTriangles) return
    for (const j of index) indices.push(j + size)
    meshes.push({ mesh: n, fit, index })
    size += add
    renderVertices += n.geometry.attributes.position.count
  })
  for (const { mesh } of meshes) active.get(mesh)?.dispose()
  scene.updateWorldMatrix(true, true)
  const stats: ContactStats = { vertexFace: 0, edgeEdge: 0, body: 0, steps: 0 }
  const p = vectors(size),
    old = vectors(size),
    velocity = vectors(size),
    origin = vectors(size),
    target = vectors(size),
    rest = vectors(size)
  const boundary: (Vector3 | undefined)[] = []
  const free = new Uint8Array(size).fill(1),
    loose = new Uint8Array(size),
    range = new Float32Array(size),
    tether = new Float32Array(size)
  // A Studio override scales the outfit's own cut and material. Silk is
  // lighter and bends more readily. Denim is stiffer and catches less wind.
  const weave = material ?? scene.userData.companionCloth?.fabric
  const weight = weave === 'Silk' ? 0.67 : weave === 'Denim' ? 1.65 : 1
  const density = new Float32Array(size).fill(1)
  let offset = 0,
    thickness = 0,
    disposed = false
  function attach(mesh: SkinnedMesh) {
    // A baked animation may have morphs on the garment. Simulate from the
    // reference surface and skeleton only so deformation is applied once.
    const geometry = new BufferGeometry()
    geometry.setIndex(mesh.geometry.index?.clone() ?? null)
    for (const [key, value] of Object.entries(mesh.geometry.attributes)) geometry.setAttribute(key, value.clone())
    for (const group of mesh.geometry.groups) geometry.addGroup(group.start, group.count, group.materialIndex)
    const { start: first, count: drawCount } = mesh.geometry.drawRange
    geometry.setDrawRange(first, drawCount)
    const proxy = new Mesh(geometry, mesh.material)
    const pos = geometry.attributes.position
    if ('setUsage' in pos) pos.setUsage(DynamicDrawUsage)
    proxy.name = mesh.name + '_Fabric'
    proxy.frustumCulled = false
    proxy.castShadow = mesh.castShadow
    proxy.receiveShadow = mesh.receiveShadow
    proxy.renderOrder = mesh.renderOrder
    const layers = mesh.layers.mask
    proxy.layers.mask = layers
    // Layer tests affect an object's draw call, not its descendants.
    mesh.layers.disableAll()
    mesh.add(proxy)
    active.set(mesh, { proxy, dispose })
    return { mesh, proxy, pos, layers }
  }
  const pieces = meshes.map(({ mesh, fit, index }) => {
    const tag: FabricTag = mesh.userData.workshopFabric
    const part = attach(mesh)
    const trim = fit?.trim ? attach(fit.trim) : undefined
    const start = offset
    const count = fit?.rest.length ?? part.pos.count
    offset += count
    for (const i of fit?.anchors ?? tag.pins) free[start + i] = 0
    tether.fill(tag.tether, start, offset)
    const scale = mesh.matrixWorld.getMaxScaleOnAxis() * (fit?.bindScale ?? 1)
    if (fit && 'travel' in fit) {
      for (let i = 0; i < count; i++) {
        range[start + i] = fit.travel[i] * scale
        tether[start + i] *= fit.gain[i] * weight
        density[start + i] = weight
        boundary[start + i] = fit.direction[i]
      }
    } else if (fit) range.fill(tag.height * scale * 0.014, start, offset)
    else loose.set(free.subarray(start, offset), start)
    thickness = Math.max(thickness, tag.thickness * scale)
    for (let i = 0; i < count; i++) {
      if (fit) rest[i + start].copy(fit.rest[i]).multiplyScalar(fit.bindScale)
      else rest[i + start].fromBufferAttribute(part.pos, i)
      rest[i + start].applyMatrix4(mesh.matrixWorld)
    }
    return { ...part, trim, start, fit, count, index }
  })
  const body = loose.some(Boolean)
    ? bodyContacts(scene, meshes[0].mesh, meshes[0].mesh.userData.workshopFabric.height)
    : undefined
  const { edges, braces } = topology(indices, size)
  const project = surfaceContacts(indices, size, edges)
  const delta = new Vector3(),
    worldToLocal = new Matrix4(),
    local = new Vector3()
  function constraints(pairs: Endpoint[], fold = false) {
    const links = pairs.map(([a, b]) => ({
      a,
      b,
      length: rest[a].distanceTo(rest[b]),
      weight: 1 / (free[a] + free[b] || 1),
      bending: density[a]
    }))
    return (stiffness: number, reverse: boolean) => {
      for (let i = 0; i < links.length; i++) {
        const { a, b, length, weight, bending } = links[reverse ? links.length - 1 - i : i]
        delta.subVectors(p[a], p[b])
        const norm = delta.length()
        if (norm < 1e-10) continue
        const step = ((norm - length) / norm) * weight * stiffness * (fold ? bending : 1)
        if (free[a]) p[a].addScaledVector(delta, -step)
        if (free[b]) p[b].addScaledVector(delta, step)
      }
    }
  }
  const stretch = constraints(edges),
    bend = constraints(braces, true)

  function pose(reset: boolean) {
    scene.updateWorldMatrix(true, true)
    for (const { mesh, start, fit, count } of pieces) {
      // updateWorldMatrix does not refresh SkinnedMesh.bindMatrixInverse.
      mesh.updateMatrixWorld(true)
      for (let i = 0; i < count; i++) origin[start + i].copy(target[start + i])
      fit?.targets(target, start)
      for (let i = 0; i < count; i++) {
        const j = start + i
        if (!fit)
          mesh
            .applyBoneTransform(i, target[j].fromBufferAttribute(mesh.geometry.attributes.position, i))
            .applyMatrix4(mesh.matrixWorld)
        if (reset) {
          origin[j].copy(target[j])
          p[j].copy(target[j])
          velocity[j].set(0, 0, 0)
        }
      }
    }
    body?.collect(reset)
  }
  function draw() {
    for (const { mesh, proxy, start, pos, fit, trim } of pieces) {
      worldToLocal.copy(mesh.matrixWorld).invert()
      if (fit) fit.draw(proxy.geometry, start, p, target, worldToLocal, trim?.proxy.geometry)
      else
        for (let i = 0; i < pos.count; i++) {
          local.copy(p[start + i]).applyMatrix4(worldToLocal)
          pos.setXYZ(i, local.x, local.y, local.z)
        }
      pos.needsUpdate = true
      if (!fit) proxy.geometry.computeVertexNormals()
    }
  }
  function reset() {
    if (disposed || !size) return
    pose(true)
    draw()
  }
  const guide = new Vector3()
  function guideContacts(alpha: number) {
    stats.body += body?.project(old, p, loose, thickness) ?? 0
    // A fitted point stays inside a small sphere around the measured skin
    // instead of being expelled by a coarse capsule that can exceed the shirt.
    for (let i = 0; i < size; i++) {
      if (!range[i] || !free[i]) continue
      guide.lerpVectors(origin[i], target[i], alpha)
      delta.subVectors(p[i], guide)
      const surface = boundary[i]
      if (surface) {
        const depth = delta.dot(surface) + range[i] * 0.105
        if (depth < 0) {
          p[i].addScaledVector(surface, -depth)
          delta.addScaledVector(surface, -depth)
          stats.body++
        }
      }
      if (delta.lengthSq() <= range[i] * range[i]) continue
      p[i].copy(guide).add(delta.setLength(range[i]))
      stats.body++
    }
  }
  function tick(dt: number, alpha: number, wind: number) {
    stats.steps++
    body?.advance(alpha)
    const drag = Math.exp(-dt * 2.7)
    for (let i = 0; i < size; i++) {
      old[i].copy(p[i])
      guide.lerpVectors(origin[i], target[i], alpha)
      if (!free[i]) {
        p[i].copy(guide)
        continue
      }
      p[i].addScaledVector(velocity[i], dt * drag)
      p[i].addScaledVector(guide.sub(p[i]), Math.min(0.8, tether[i] * 3600 * dt * dt))
      p[i].y -= 9.81 * dt * dt
      p[i].z -= (wind * dt * dt) / density[i]
    }
    for (let pass = 0; pass < 5; pass++) {
      bend(0.065, pass % 2 === 0)
      stretch(0.96, pass % 2 !== 0)
      if (pass === 1 || pass === 4) guideContacts(alpha)
    }
    // Rebuild swept boxes when contact projection displaces neighbours.
    // Never use a sampled subset. Every nonincident feature is eligible.
    for (let pass = 0; pass < 4; pass++) {
      if (!project(old, p, free, thickness, stats)) break
      if (pass < 3) guideContacts(alpha)
    }
    for (let i = 0; i < size; i++)
      if (free[i])
        velocity[i]
          .subVectors(p[i], old[i])
          .multiplyScalar(1 / dt)
          .clampLength(0, 6)
  }
  function update(deltaSeconds: number, wind = 0) {
    if (disposed || !size || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return
    pose(false)
    const duration = Math.min(deltaSeconds, 0.05)
    const steps = Math.max(1, Math.ceil(duration * 100))
    const force = Number.isFinite(wind) ? Math.max(-20, Math.min(20, wind)) : 0
    for (let i = 1; i <= steps; i++) tick(duration / steps, i / steps, force)
    draw()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    for (const { mesh, proxy, layers } of renderParts) {
      mesh.layers.mask = layers
      proxy.removeFromParent()
      proxy.geometry.dispose()
      active.delete(mesh)
    }
  }
  const renderParts = pieces.flatMap((piece) => (piece.trim ? [piece, piece.trim] : [piece]))
  reset()
  return {
    count: meshes.length,
    renderSurfaces: pieces.flatMap(({ mesh, proxy, fit, trim }) => {
      const surfaces = [{ mesh, proxy, fitted: !!fit }]
      if (trim) surfaces.push({ mesh: trim.mesh, proxy: trim.proxy, fitted: true })
      return surfaces
    }),
    surfaces: pieces.map(({ mesh, proxy, start, count, index, fit }) => ({
      mesh,
      proxy,
      fitted: !!fit,
      indices: index,
      positions: p.slice(start, start + count),
      targets: target.slice(start, start + count)
    })),
    vertices: size,
    triangles: indices.length / 3,
    update,
    reset,
    dispose,
    stats
  }
}

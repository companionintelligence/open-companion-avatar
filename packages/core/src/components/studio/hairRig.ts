import { Bone, Matrix4, Skeleton, SkinnedMesh, Vector3, type Object3D } from 'three'

// Three extra joints per guide keep the scan palette below 256 joints.
const maxGuides = 56
type Strand = {
  first: number
  last: number
  root: Vector3
  center: Vector3
  tip: Vector3
  normal: Vector3
  length: number
}

function fibers(mesh: SkinnedMesh) {
  const { position, normal, uv, skinIndex, skinWeight } = mesh.geometry.attributes
  if (
    !position ||
    position.count > 59000 ||
    [normal, uv, skinIndex, skinWeight].some((a) => a?.count !== position.count)
  )
    return
  const list: Strand[] = []
  // One (u,v) texel identifies a cross section. Every strand owns a texture
  // column and starts and ends with a single vertex flanking triangular rings.
  for (let first = 0; first < position.count; ) {
    let last = first
    while (last + 1 < position.count && uv.getX(last + 1) === uv.getX(first)) last++
    const rings = (last - first - 1) / 3
    if (!Number.isInteger(rings) || rings < 1 || rings > 64 || list.length >= 4096) return
    const root = new Vector3().fromBufferAttribute(position, first)
    const tip = new Vector3().fromBufferAttribute(position, last)
    const center = new Vector3()
    const middle = first + 1 + 3 * Math.floor((rings - 1) / 2)
    for (let i = middle; i < middle + 3; i++) center.add(new Vector3().fromBufferAttribute(position, i))
    center.multiplyScalar(1 / 3)
    const n = new Vector3().fromBufferAttribute(normal, first).normalize()
    const length = root.distanceTo(center) + center.distanceTo(tip)
    if (!(length >= 0 && length < 0.8) || !Number.isFinite(n.lengthSq())) return
    list.push({ first, last, root, center, tip, normal: n, length })
    first = last + 1
  }
  return list
}

// Farthest-first coverage of the photographed paths, including direction and
// length. Use real strands as representatives to preserve curls and partings.
function partition(strands: Strand[], limit: number) {
  const nearest = new Int32Array(strands.length)
  const distance = new Float64Array(strands.length).fill(Infinity)
  const guides: Strand[] = []
  const eligible = strands.map(
    (s) =>
      s.length >= 0.006 &&
      s.root.distanceToSquared(s.center) > 1e-6 &&
      s.center.distanceToSquared(s.tip) > 1e-6 &&
      s.normal.lengthSq() > 0.9
  )
  while (guides.length < limit) {
    let best = guides.length ? 0.000016 : 0,
      selected = -1
    for (let i = 0; i < strands.length; i++) {
      const d = guides.length ? distance[i] : strands[i].length
      if (eligible[i] && d > best) {
        best = d
        selected = i
      }
    }
    if (selected < 0) break
    const guide = strands[selected]
    for (let i = 0; i < strands.length; i++) {
      const s = strands[i]
      const d =
        s.root.distanceToSquared(guide.root) +
        0.45 * s.center.distanceToSquared(guide.center) +
        0.32 * s.tip.distanceToSquared(guide.tip) +
        0.00027 * s.normal.distanceToSquared(guide.normal)
      if (d < distance[i]) {
        nearest[i] = guides.length
        distance[i] = d
      }
    }
    guides.push(guide)
  }
  return { guides, nearest }
}

export function installHairGuides(root: Object3D) {
  if (root.userData.companionHair !== undefined || root.getObjectByName('HairGuide_0_0')) return
  const mesh = root.getObjectByName('Studio_Strands')
  if (!(mesh instanceof SkinnedMesh) || !mesh.skeleton) return
  const list = fibers(mesh)
  const skeleton = mesh.skeleton
  const head = skeleton.bones.findIndex((b) => b.name === 'Head')
  if (!list?.length || head < 0) return
  const { guides, nearest } = partition(list, Math.min(maxGuides, Math.floor((256 - skeleton.bones.length) / 3)))
  if (!guides.length) return
  const bones = skeleton.bones.slice(),
    inverses = skeleton.boneInverses.slice()
  const toHead = new Matrix4().multiplyMatrices(inverses[head], mesh.bindMatrix)
  const outward: number[] = []
  const starts = guides.map((g, i) => {
    const first = bones.length
    let parent = head
    for (const [k, point] of [g.root, g.center, g.tip].entries()) {
      const joint = new Bone()
      joint.name = 'HairGuide_' + i + '_' + k
      joint.position.copy(point).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverses[parent])
      bones[parent].add(joint)
      const { x, y, z } = joint.position
      inverses.push(new Matrix4().makeTranslation(-x, -y, -z).multiply(inverses[parent]))
      parent = bones.push(joint) - 1
    }
    outward.push(...g.normal.clone().transformDirection(toHead).toArray())
    return first
  })
  // Blend with the nearest original body influences. Keep the exact root
  // skin and move each ring as a unit to avoid splitting a tiny fibre.
  const { skinIndex, skinWeight } = mesh.geometry.attributes
  for (const [i, s] of list.entries()) {
    const rep = nearest[i],
      guide = guides[rep]
    const radius = s.root.distanceTo(guide.root)
    const strength = 0.88 * Math.min(1, s.length / 0.025, s.length / (radius + 0.002))
    const sections = (s.last - s.first - 1) / 3 + 1
    for (let j = 1; j <= sections; j++) {
      const first = s.first + 1 + (j - 1) * 3
      const count = j === sections ? 1 : 3
      const t = j / sections
      const amount = strength * t * (2 - t)
      const flex = Math.min(1, Math.max(0, 2 * t - 0.65))
      let a = 0,
        b = 1
      for (let q = 0; q < 4; q++) {
        if (skinWeight.getComponent(first, q) > skinWeight.getComponent(first, a)) a = q
      }
      b = a ? 0 : 1
      for (let q = 0; q < 4; q++)
        if (q !== a && skinWeight.getComponent(first, q) > skinWeight.getComponent(first, b)) b = q
      const wa = skinWeight.getComponent(first, a),
        wb = skinWeight.getComponent(first, b)
      const primary = skinIndex.getComponent(first, a),
        secondary = skinIndex.getComponent(first, b)
      if (!(wa + wb > 0)) continue
      const retain = (1 - amount) / (wa + wb)
      for (let k = first; k < first + count; k++) {
        skinIndex.setXYZW(
          k,
          primary,
          wb ? secondary : 0,
          flex === 1 ? 0 : starts[rep],
          flex === 0 ? 0 : starts[rep] + 1
        )
        skinWeight.setXYZW(k, wa * retain, wb * retain, amount * (1 - flex), amount * flex)
      }
    }
  }
  mesh.bind(new Skeleton(bones, inverses), mesh.bindMatrix)
  mesh.frustumCulled = false
  skinIndex.needsUpdate = skinWeight.needsUpdate = true
  root.userData.companionHair = { version: 1, guides: guides.length, strands: list.length, outward }
  root.updateMatrixWorld(true)
}

export function hairRig(root: Object3D) {
  const marker = root.userData.companionHair
  if (marker === undefined) return
  const mesh = root.getObjectByName('Studio_Strands')
  if (
    !(mesh instanceof SkinnedMesh) ||
    marker?.version !== 1 ||
    !Number.isInteger(marker.guides) ||
    marker.guides < 1 ||
    !Number.isInteger(marker.strands) ||
    marker.strands < marker.guides ||
    marker.strands > 4096 ||
    marker.guides > maxGuides ||
    !Array.isArray(marker.outward) ||
    marker.outward.length !== marker.guides * 3 ||
    !marker.outward.every((x: number) => Number.isFinite(x) && Math.abs(x) <= 1.001)
  )
    throw new Error('Invalid Studio hair guides.')
  const names = new Map<string, Bone>(mesh.skeleton.bones.map((b: Bone) => [b.name, b]))
  const head = names.get('Head')
  if (!head) throw new Error('Missing head for Studio hair guides.')
  const chains = Array.from({ length: marker.guides }, (_, i) => {
    const joints: Bone[] = []
    let parent = head
    for (let k = 0; k < 3; k++) {
      const bone = names.get('HairGuide_' + i + '_' + k)
      if (
        !bone ||
        bone.parent !== parent ||
        bone.position.lengthSq() > (k ? 1 : 4) ||
        (k && !(bone.position.lengthSq() > 1e-9)) ||
        !Number.isFinite(bone.position.lengthSq())
      )
        throw new Error('Invalid Studio hair chain.')
      if (bone.children.length !== (k === 2 ? 0 : 1)) throw new Error('Invalid Studio hair descendants.')
      parent = bone
      joints.push(bone)
    }
    return joints
  })
  return { head, chains, outward: marker.outward as number[] }
}

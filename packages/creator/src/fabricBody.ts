import { Bone, type Object3D, SkinnedMesh, Vector3 } from 'three'

type Anchor = {
  joint: Bone
  offset: Vector3
  from: Vector3
  target: Vector3
  start: Vector3
  end: Vector3
}

// World-space, bone-driven contact capsules. Derive the torso's depth and
// offset from actual rest vertices. Body centre can differ from rig centre.
export function bodyContacts(root: Object3D, mesh: SkinnedMesh, height: number) {
  const anchors: Anchor[] = []
  const capsules: { a: Anchor; b: Anchor; radius: number }[] = []
  function anchor(name: string, point?: Vector3) {
    const bone = mesh.skeleton.getBoneByName(name)
    if (!bone) return
    const index = mesh.skeleton.bones.indexOf(bone)
    const offset = point
      ? point.clone().applyMatrix4(mesh.bindMatrix).applyMatrix4(mesh.skeleton.boneInverses[index])
      : new Vector3()
    const p = {
      joint: bone,
      offset,
      from: new Vector3(),
      target: new Vector3(),
      start: new Vector3(),
      end: new Vector3()
    }
    anchors.push(p)
    return p
  }
  function capsule(a: Anchor | undefined, b: Anchor | undefined, r: number) {
    if (a && b) capsules.push({ a, b, radius: r * height })
  }
  for (const side of ['Left', 'Right']) {
    const thigh = anchor(side + 'UpLeg'),
      shin = anchor(side + 'Leg')
    capsule(thigh, shin, 0.061)
    capsule(shin, anchor(side + 'Foot'), 0.035)
    const shoulder = anchor(side + 'Arm'),
      elbow = anchor(side + 'ForeArm')
    capsule(shoulder, elbow, 0.032)
    capsule(elbow, anchor(side + 'Hand'), 0.025)
  }
  const body = root.getObjectByName('CapturedBody')
  // The captured leg can lie behind its centre-line joint. Measure cross
  // sections near the thigh and knee; carry each centre with the closest
  // joint so a stepping knee also moves the cloth.
  function legSample(side: string, y: number, name: string) {
    if (!(body instanceof SkinnedMesh)) return
    const pos = body.geometry.attributes.position
    const sign = side === 'Left' ? 1 : -1
    const xs: number[] = [],
      zs: number[] = []
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) / height - y) > 0.016) continue
      const x = (sign * pos.getX(i)) / height
      if (x < 0.003 || x > 0.156) continue
      xs.push(x)
      zs.push(pos.getZ(i) / height)
    }
    if (xs.length < 15) return
    xs.sort((a, b) => a - b)
    zs.sort((a, b) => a - b)
    const lo = Math.floor(0.02 * xs.length),
      hi = Math.floor(0.98 * xs.length)
    const x = (sign * (xs[lo] + xs[hi])) / 2,
      z = (zs[lo] + zs[hi]) / 2
    const radius = 0.005 + Math.max(xs[hi] - xs[lo], zs[hi] - zs[lo]) / 2
    if (radius > 0.1 || radius < 0.023 || Math.abs(z) > 0.14) return
    const node = anchor(side + name, new Vector3(x * height, y * height, z * height))
    return node && { node, radius }
  }
  for (const side of ['Left', 'Right']) {
    const samples = [
      legSample(side, 0.425, 'UpLeg'),
      legSample(side, 0.342, 'UpLeg'),
      legSample(side, 0.271, 'Leg'),
      legSample(side, 0.202, 'Leg')
    ]
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1],
        b = samples[i]
      if (a && b) capsule(a.node, b.node, Math.max(a.radius, b.radius))
    }
  }
  const torso = root.getObjectByName('Wolf3D_Outfit_Top')
  const rows: [number, string][] = [
    [0.457, 'Hips'],
    [0.505, 'Hips'],
    [0.57, 'Spine'],
    [0.63, 'Spine'],
    [0.69, 'Spine1'],
    [0.75, 'Spine2']
  ]
  for (const [y, name] of rows) {
    let depth = 0.064,
      center = 0,
      width = 0.106
    if (torso instanceof SkinnedMesh) {
      const position = torso.geometry.attributes.position
      const sample: number[] = [],
        widths: number[] = []
      for (let i = 0; i < position.count; i++) {
        const x = Math.abs(position.getX(i) / height)
        if (x > 0.11 || Math.abs(position.getY(i) / height - y) > 0.038) continue
        widths.push(x)
        if (x < 0.055) sample.push(position.getZ(i) / height)
      }
      if (sample.length >= 8) {
        sample.sort((a, b) => a - b)
        widths.sort((a, b) => a - b)
        const front = sample[Math.floor(sample.length * 0.98)],
          rear = sample[Math.floor(sample.length * 0.02)]
        if (front - rear > 0.07) {
          depth = Math.min(0.118, (front - rear) / 2 + 0.003)
          center = (front + rear) / 2
          width = widths[Math.floor(widths.length * 0.98)]
        }
      }
    }
    const z = center * height,
      spread = Math.max(y > 0.65 ? 0.071 : 0.054, width - depth) * height
    capsule(
      anchor(name, new Vector3(-spread, y * height, z)),
      anchor(name, new Vector3(spread, y * height, z)),
      depth
    )
  }

  const axis = new Vector3(),
    normal = new Vector3(),
    start = new Vector3(),
    end = new Vector3()
  const motion = new Vector3(),
    worldScale = new Vector3()
  let scale = 1
  function collect(reset = false) {
    worldScale.setFromMatrixScale(mesh.matrixWorld)
    scale = Math.max(worldScale.x, worldScale.y, worldScale.z)
    for (const p of anchors) {
      p.from.copy(p.target)
      p.target.copy(p.offset).applyMatrix4(p.joint.matrixWorld)
      if (reset) p.from.copy(p.target)
      p.end.copy(p.from)
    }
  }
  function advance(alpha: number) {
    for (const p of anchors) {
      p.start.copy(p.end)
      p.end.lerpVectors(p.from, p.target, alpha)
    }
  }
  // Use the same conservative advancement as the cloth for swept
  // capsule/vertex pairs. A fast moving thigh can cross a cape in one tick.
  function project(before: Vector3[], after: Vector3[], free: Uint8Array, margin: number) {
    let contacts = 0
    for (const { a, b, radius } of capsules) {
      const r = radius * scale + margin
      const minX = Math.min(a.start.x, a.end.x, b.start.x, b.end.x) - r
      const minY = Math.min(a.start.y, a.end.y, b.start.y, b.end.y) - r
      const minZ = Math.min(a.start.z, a.end.z, b.start.z, b.end.z) - r
      const maxX = Math.max(a.start.x, a.end.x, b.start.x, b.end.x) + r
      const maxY = Math.max(a.start.y, a.end.y, b.start.y, b.end.y) + r
      const maxZ = Math.max(a.start.z, a.end.z, b.start.z, b.end.z) + r
      for (let i = 0; i < before.length; i++) {
        if (!free[i]) continue
        const p = before[i],
          q = after[i]
        if (
          (p.y < minY && q.y < minY) ||
          (p.y > maxY && q.y > maxY) ||
          (p.x < minX && q.x < minX) ||
          (p.x > maxX && q.x > maxX) ||
          (p.z < minZ && q.z < minZ) ||
          (p.z > maxZ && q.z > maxZ)
        )
          continue
        let t = 0
        for (let it = 0; it < 12; it++) {
          start.lerpVectors(a.start, a.end, t)
          end.lerpVectors(b.start, b.end, t)
          axis.subVectors(end, start)
          normal.lerpVectors(p, q, t).sub(start)
          const u = Math.max(0, Math.min(1, normal.dot(axis) / Math.max(1e-12, axis.lengthSq())))
          normal.addScaledVector(axis, -u)
          const gap = normal.length()
          if (gap < 1e-9) normal.set(0, 0, q.z >= start.z ? 1 : -1)
          else normal.multiplyScalar(1 / gap)
          if (gap <= r + 1e-6) {
            const correction = r - normal.dot(motion.subVectors(q, start.lerpVectors(a.end, b.end, u)))
            if (correction > 1e-7) {
              q.addScaledVector(normal, correction)
              contacts++
            }
            break
          }
          const closing =
            Math.max(
              normal.dot(motion.subVectors(a.end, a.start)),
              normal.dot(motion.subVectors(b.end, b.start))
            ) - normal.dot(motion.subVectors(q, p))
          if (closing <= 0) break
          t += (gap - r) / closing
          if (t > 1) break
        }
      }
    }
    return contacts
  }

  return { collect, advance, project }
}

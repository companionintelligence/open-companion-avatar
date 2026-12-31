import { createFabric } from '@ci-avatar/creator/fabric'
import { MathUtils, Matrix3, Matrix4, Vector3, type Object3D, type SkinnedMesh } from 'three'
import { createSurfaceCollision } from '../../../studio-assets/CompanionClothPortable.mjs'
import { dynamicNormals } from './normals'
import { buildClothData, isGarment, type ClothData } from './clothData'
import type { Design } from './design'
import { liveHair } from './hairDynamics'

export { isGarment }

export type ClothSettings = Pick<Design, 'face' | 'fabric' | 'breeze'>

// Fixed-step, position based cloth in world space. The fitted garments use the
// skinned surface as a moving collision boundary. The cape hangs from the shoulders
// and can move freely around a set of capsules following the spine, arms and legs.
function garment(mesh: SkinnedMesh, design: ClothSettings, data: ClothData) {
  const { fabrics, capsules, gravityY } = data
  const step = 1 / data.stepHz
  const spec = data.panels.find((p) => p.node === mesh.name)!
  const { columns, iterations, travel, vertices, inverseMass, particleByVertex: ids, stretchPairs, bendPairs } = spec
  const free = columns > 0
  const g = mesh.geometry
  const normals = dynamicNormals(g)
  const { position, normal, skinIndex, skinWeight } = g.attributes
  const rest = Float32Array.from(position.array)
  const material = fabrics[design.fabric === 'Off' ? 'Cotton' : (design.fabric ?? 'Cotton')]
  const skeleton = mesh.skeleton
  const transforms = skeleton.bones.map(() => new Matrix4())
  const body = free
    ? capsules
        .map(({ start: a, end: b, radius: r }) => ({
          start: skeleton.bones.find((j) => j.name === a)!,
          end: skeleton.bones.find((j) => j.name === b)!,
          base: new Vector3(),
          axis: new Vector3(),
          r
        }))
        .filter((cap) => cap.start && cap.end)
    : []
  const points = vertices.map((i, id) => {
    const restPoint = new Vector3().fromBufferAttribute(position, i)
    const mass = inverseMass[id]
    const weights = []
    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(i, k)
      if (weight > 0) weights.push({ weight, transform: transforms[skinIndex.getComponent(i, k)] })
    }
    return {
      weights,
      column: free ? i % columns : 0,
      maxLength: 0,
      mass,
      restPoint,
      localNormal: new Vector3().fromBufferAttribute(normal, i),
      inverse: new Matrix3(),
      previous: new Vector3(),
      current: new Vector3(),
      offset: new Vector3(),
      target: new Vector3(),
      lastTarget: new Vector3(),
      anchor: new Vector3(),
      out: new Vector3(),
      near: new Set<number>()
    }
  })
  type Particle = (typeof points)[number]
  const surface = { spec, indices: g.index!.array, points: points.map((p) => p.current), rest }
  const links: { a: Particle; b: Particle; length: number; strength: number }[] = []
  for (const pairs of [stretchPairs, bendPairs]) {
    for (let k = 0; k < pairs.length; k += 2) {
      const i = pairs[k],
        j = pairs[k + 1],
        a = points[i],
        b = points[j]
      if (pairs === stretchPairs) {
        a.near.add(j)
        b.near.add(i)
      }
      if (a.mass + b.mass === 0) continue
      const length = a.restPoint.distanceTo(b.restPoint)
      if (length < 0.0001) continue
      links.push({
        a,
        b,
        length,
        strength: (pairs === bendPairs ? material.bend : material.stretch) / (a.mass + b.mass)
      })
    }
  }
  // Tie the length of each column to its collar.
  if (free) for (const p of points) p.maxLength = p.restPoint.distanceTo(points[p.column].restPoint) * 1.025
  const delta = new Vector3()
  const matrix = new Matrix4()
  const direction = new Vector3(),
    push = new Vector3()
  let first = true
  let scale = 0
  function prepare() {
    for (let b = 0; b < transforms.length; b++)
      transforms[b].multiplyMatrices(skeleton.bones[b].matrixWorld, skeleton.boneInverses[b]).multiply(mesh.bindMatrix)
    scale = direction.setFromMatrixScale(transforms[0]).y
    if (!scale) return 0
    for (const cap of body) {
      cap.base.setFromMatrixPosition(cap.start.matrixWorld)
      cap.axis.setFromMatrixPosition(cap.end.matrixWorld).sub(cap.base)
    }
    for (const p of points) {
      const m = matrix.elements
      m.fill(0)
      for (const { weight, transform } of p.weights) for (let k = 0; k < 16; k++) m[k] += weight * transform.elements[k]
      p.lastTarget.copy(p.target)
      p.target.copy(p.restPoint).applyMatrix4(matrix)
      if (free) p.out.set(0, 0, -1).transformDirection(matrix)
      else p.out.copy(p.localNormal).transformDirection(matrix)
      p.inverse.setFromMatrix4(matrix).invert()
      // A cut, teleported avatar or a clip loop must not launch the cloth.
      if (first || p.lastTarget.distanceToSquared(p.target) > (0.38 * scale) ** 2) {
        p.previous.copy(p.target)
        p.current.copy(p.target)
        p.lastTarget.copy(p.target)
      }
    }
    first = false
    return scale
  }
  function predict(fraction: number, time: number, wind: number) {
    const gust = material.pressure * wind
    for (const p of points) {
      p.anchor.lerpVectors(p.lastTarget, p.target, fraction)
      if (!p.mass) {
        p.current.copy(p.anchor)
        continue
      }
      delta.subVectors(p.current, p.previous).multiplyScalar(material.drag)
      p.previous.copy(p.current)
      const phase = time * 3.6 + p.current.y * 4 - p.current.x * 2
      const wave = 0.82 + 0.24 * Math.sin(phase) + 0.12 * Math.sin(phase * 2.43)
      push.set(gust * wave, gravityY + gust * 0.19 * Math.sin(phase), -gust * (0.42 + 0.21 * Math.cos(phase)))
      p.current.add(delta).addScaledVector(push, step * step * scale * p.mass)
      if (!free) p.current.lerp(p.anchor, material.tether)
    }
    for (let pass = 0; pass < iterations; pass++) {
      for (const { a, b, length, strength } of links) {
        delta.subVectors(b.current, a.current)
        const d = delta.length()
        if (d < 1e-7) continue
        // Limit stretching across articulated joints on a fitted garment.
        const restLength = free ? length * scale : MathUtils.lerp(a.anchor.distanceTo(b.anchor), length * scale, 0.3)
        const correction = (1 - restLength / d) * strength
        a.current.addScaledVector(delta, a.mass * correction)
        b.current.addScaledVector(delta, -b.mass * correction)
      }
      if (pass < iterations - 1) constrain()
    }
  }
  function constrain() {
    for (const p of points) {
      if (!p.mass) continue
      if (free) {
        const peg = points[p.column].current
        delta.subVectors(p.current, peg).clampLength(0, p.maxLength * scale)
        p.current.copy(peg).add(delta)
        for (const cap of body) {
          delta.subVectors(p.current, cap.base)
          const u = MathUtils.clamp(delta.dot(cap.axis) / Math.max(1e-8, cap.axis.lengthSq()), 0, 1)
          delta.addScaledVector(cap.axis, -u)
          const r = cap.r * scale,
            d = delta.lengthSq()
          if (d < r * r && d > 1e-10) p.current.addScaledVector(delta, r / Math.sqrt(d) - 1)
        }
        // Capsules leave gaps near wide collars as the chest twists.
        // Keep the upper panel behind its skinned back surface. Taper
        // the boundary below the waist so the hem still swings freely.
        if (p.maxLength < 0.84) {
          const clearance =
            (0.013 -
              0.04 * MathUtils.smoothstep(p.maxLength, 0.22, 0.52) -
              0.43 * MathUtils.smoothstep(p.maxLength, 0.58, 0.84)) *
            scale
          const gap = delta.subVectors(p.current, p.anchor).dot(p.out)
          if (gap < clearance) p.current.addScaledVector(p.out, clearance - gap)
        }
      } else {
        delta.subVectors(p.current, p.anchor).clampLength(0, travel * scale * p.mass)
        const penetration = delta.dot(p.out)
        if (penetration < 0) delta.addScaledVector(p.out, -penetration)
        p.current.copy(p.anchor).add(delta)
      }
    }
  }
  function write(touched?: Uint8Array) {
    // Invert the weighted skin transform to avoid applying the skeleton twice.
    for (const p of points)
      p.offset
        .subVectors(p.current, p.target)
        .applyMatrix3(p.inverse)
        .clampLength(0, free ? travel : 0.042)
    for (let i = 0; i < ids.length; i++) {
      const p = points[ids[i]]
      const offset = delta.copy(p.offset)
      if (!free && p.mass && p.near.size && !touched?.[ids[i]]) {
        offset.multiplyScalar(0.6)
        for (const j of p.near) offset.addScaledVector(points[j].offset, 0.4 / p.near.size)
      }
      position.setXYZ(i, rest[3 * i] + offset.x, rest[3 * i + 1] + offset.y, rest[3 * i + 2] + offset.z)
    }
    position.needsUpdate = true
    normals.update()
  }
  return {
    surface,
    prepare,
    predict,
    constrain,
    write,
    restore() {
      position.array.set(rest)
      normals.restore()
      position.needsUpdate = true
      first = true
    }
  }
}

export function cloth(root: Object3D, design: ClothSettings, profile?: ClothData, external?: ReadonlySet<SkinnedMesh>) {
  const hair = liveHair(root)
  if (design.fabric === 'Off' && !hair) return
  // Studio previews use the exact solver in the portable Workshop. Imported
  // files already delegate fitted panels in attachCloth via external.
  if (
    !external &&
    design.fabric !== 'Off' &&
    root.getObjectByName('Wolf3D_Outfit_Top')?.userData.workshopFabric?.cut === 'portrait'
  ) {
    const material = design.fabric
    let drape: ReturnType<typeof createFabric> | undefined
    let breeze = design.breeze ?? 0
    return {
      setBreeze(value: number) {
        breeze = value
      },
      update(dt: number) {
        drape ??= createFabric(root, material)
        if (dt > 0) drape.update(dt, breeze / 5)
        else drape.reset()
      },
      restore() {
        drape?.dispose()
        drape = undefined
      }
    }
  }
  const data = profile ?? buildClothData(root, design.face)
  const step = 1 / data.stepHz
  const meshes: ReturnType<typeof garment>[] = []
  root.traverse((obj) => {
    if (design.fabric !== 'Off' && isGarment(obj) && !external?.has(obj)) meshes.push(garment(obj, design, data))
  })
  const contact = createSurfaceCollision(meshes.map((piece) => piece.surface))
  let time = 0,
    remainder = 0,
    wind = (design.breeze ?? 0) / 100
  return {
    setBreeze(value: number) {
      wind = value / 100
    },
    update(dt: number) {
      if (!(dt > 0)) return
      hair?.update(dt, wind * 100)
      if (!meshes.length) return
      remainder += Math.min(dt, step * 4)
      const count = Math.floor(remainder / step)
      if (!count) return
      remainder -= count * step
      root.updateWorldMatrix(true, true)
      let scale = 0
      for (const piece of meshes) {
        scale = piece.prepare()
        if (!scale) return
      }
      // Synchronise all panels before testing their swept surfaces. Resolve
      // body limits last, then transfer the final frame to the render meshes.
      for (let i = 1; i <= count; i++) {
        time += step
        contact?.capture()
        for (const piece of meshes) piece.predict(i / count, time, wind)
        contact?.solve(scale)
        for (const piece of meshes) piece.constrain()
      }
      for (let i = 0; i < meshes.length; i++) meshes[i].write(contact?.panels[i].touched)
    },
    restore() {
      hair?.reset()
      for (const piece of meshes) piece.restore()
      time = remainder = 0
    }
  }
}

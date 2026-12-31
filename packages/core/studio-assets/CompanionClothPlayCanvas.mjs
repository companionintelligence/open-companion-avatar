// CompanionClothPlayCanvas.mjs | PolyForm Noncommercial 1.0.0
// The host supplies PlayCanvas. No viewer, other engine or online service is required.
// const avatar = await loadStudioAvatar(app, file)
// avatar.play(myAnimTrack)
// avatar.dispose()
import {
  Asset,
  AnimClip,
  AnimCurve,
  AnimData,
  AnimEvaluator,
  AnimTrack,
  DefaultAnimBinder,
  INTERPOLATION_LINEAR,
  Mat4,
  SEMANTIC_BLENDINDICES,
  SEMANTIC_BLENDWEIGHT,
  Vec3
} from 'playcanvas'

const dt = 1 / 60
const maxBytes = 96 * 1024 * 1024
const garments = ['Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom', 'Studio_Cape']
const fabrics = ['Cotton', 'Denim', 'Silk']
const extensions = new Set([
  'KHR_mesh_quantization',
  'KHR_texture_transform',
  'KHR_materials_specular',
  'KHR_materials_ior',
  'KHR_materials_sheen',
  'KHR_materials_anisotropy',
  'KHR_materials_clearcoat',
  'KHR_materials_unlit',
  'VRMC_springBone'
])
const bounded = (x, max) => Number.isFinite(x) && x >= 0 && x <= max
const validIndex = (i, n) => Number.isInteger(i) && i >= 0 && i < n
const clamp = (x, max = 1) => Math.min(max, Math.max(x, 0))

function requireData(ok, message = 'Invalid Studio garment or solver data.') {
  if (!ok) throw new Error(message)
}

function smooth(x, a, b) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Read the original constraints before PlayCanvas converts the GLB into
// render assets. Restrict imports to Studio's local, embedded data format.
async function readStudioFile(input) {
  requireData((input?.size ?? input?.byteLength) <= maxBytes, 'Use a local GLB up to 96 MiB.')
  const data =
    input instanceof Uint8Array ? input : new Uint8Array(input.arrayBuffer ? await input.arrayBuffer() : input)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const read = (at) => view.getUint32(at, true)
  requireData(
    data.length >= 28 &&
      read(0) === 0x46546c67 &&
      read(4) === 2 &&
      read(8) === data.length &&
      read(16) === 0x4e4f534a &&
      read(12) <= data.length - 28,
    'Expected a binary glTF 2.0 file.'
  )
  const bin = 20 + read(12)
  requireData(read(bin + 4) === 0x004e4942 && read(bin) === data.length - bin - 8)
  const doc = JSON.parse(new TextDecoder().decode(data.subarray(20, bin)))
  requireData(
    doc.buffers?.length === 1 &&
      !('uri' in doc.buffers[0]) &&
      (doc.images ?? []).every((image) => !('uri' in image) && validIndex(image.bufferView, doc.bufferViews.length)),
    'External resources are disabled. Choose a self-contained Studio GLB.'
  )
  requireData(
    [...(doc.extensionsUsed ?? []), ...(doc.extensionsRequired ?? [])].every((ext) => extensions.has(ext)),
    'Unsupported extension. Choose an original Studio GLB.'
  )
  const extras = doc.scenes?.[doc.scene ?? 0]?.extras
  const settings = extras?.companionCloth
  const profile = extras?.companionClothSolver
  requireData(
    profile?.version === 1 &&
      settings?.version === 1 &&
      profile.solver === 'position-based' &&
      profile.stepHz === 60 &&
      Number.isFinite(profile.gravityY) &&
      Math.abs(profile.gravityY) <= 30 &&
      bounded(settings.breeze, 100) &&
      [...fabrics, 'Off'].includes(settings.fabric) &&
      Array.isArray(profile.panels) &&
      profile.panels.length > 0 &&
      profile.panels.length <= 3 &&
      new Set(profile.panels.map((p) => p.node)).size === profile.panels.length &&
      profile.panels.every((p) => garments.includes(p.node)) &&
      Array.isArray(profile.capsules) &&
      profile.capsules.length <= 32 &&
      profile.capsules.every((c) => typeof c.start === 'string' && typeof c.end === 'string' && bounded(c.radius, 0.5)),
    'Choose a Studio export with version 1 cloth constraints.'
  )
  for (const fabric of fabrics) {
    const f = profile.fabrics?.[fabric]
    requireData(
      f &&
        bounded(f.drag, 1) &&
        bounded(f.stretch, 1) &&
        bounded(f.bend, 1) &&
        bounded(f.pressure, 25) &&
        bounded(f.tether, 1)
    )
  }

  // Keep face targets intact. Remove just the superseded garment morphs
  // and their animation channels, including unused samplers on baked takes.
  const recorded = new Set()
  const pins = new Map()
  doc.nodes.forEach((node, index) => {
    if (node.mesh === undefined || !garments.includes(node.name)) return
    requireData(!pins.has(node.name))
    pins.set(node.name, node.extras?.scanPins ?? [])
    const mesh = doc.meshes[node.mesh]
    requireData(mesh.primitives?.length === 1 && Number.isInteger(node.skin))
    const primitive = mesh.primitives[0]
    const panel = profile.panels.find((piece) => piece.node === node.name)
    const count = doc.accessors[primitive.attributes.POSITION]?.count
    requireData(panel && validIndex(count - 1, 60000) && pins.get(node.name).every((i) => validIndex(i, count)))
    checkPanel(panel, count, node.name === 'Studio_Cape')
    if (!primitive.targets?.length) return
    const labels = mesh.extras?.targetNames
    requireData(labels?.length === primitive.targets.length && labels.every((label) => /^Cloth_\d+$/.test(label)))
    recorded.add(index)
    delete primitive.targets
    delete mesh.weights
    delete mesh.extras.targetNames
    delete node.weights
  })
  requireData(pins.size === profile.panels.length)
  for (const take of doc.animations ?? []) {
    take.channels = take.channels.filter(({ target }) => target.path !== 'weights' || !recorded.has(target.node))
    const used = [...new Set(take.channels.map((channel) => channel.sampler))]
    const remap = new Map(used.map((id, i) => [id, i]))
    take.samplers = used.map((id) => take.samplers[id])
    for (const channel of take.channels) channel.sampler = remap.get(channel.sampler)
  }
  delete extras.companionClothSolver
  delete doc.extensions?.VRMC_springBone
  for (const field of ['extensionsUsed', 'extensionsRequired']) {
    if (doc[field]) doc[field] = doc[field].filter((name) => name !== 'VRMC_springBone')
  }
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const padded = (json.length + 3) & ~3
  const packed = new Uint8Array(20 + padded + data.length - bin)
  packed.set(data.subarray(0, 20))
  packed.fill(32, 20, 20 + padded)
  packed.set(json, 20)
  packed.set(data.subarray(bin), 20 + padded)
  const header = new DataView(packed.buffer)
  header.setUint32(8, packed.length, true)
  header.setUint32(12, padded, true)
  return { bytes: packed.buffer, profile, pins, settings }
}

function checkPanel(panel, count, cape) {
  const { vertices, inverseMass, particleByVertex: ids, iterations, travel, columns } = panel
  const size = vertices.length
  requireData(
    size > 0 &&
      size <= 8192 &&
      size <= count &&
      validIndex(iterations - 1, 8) &&
      bounded(travel, cape ? 1.5 : 0.05) &&
      ids.length === count &&
      ids.every((i) => validIndex(i, size)) &&
      inverseMass.length === size &&
      inverseMass.every((mass, i) => bounded(mass, 1) && (i >= columns || mass === 0)) &&
      vertices.every((v, i) => validIndex(v, count) && ids[v] === i && (!cape || i === v)) &&
      (cape ? columns === 17 && size === count && size % columns === 0 : columns === 0)
  )
  for (const pairs of [panel.stretchPairs, panel.bendPairs]) {
    requireData(pairs.length <= size * 32 && pairs.length % 2 === 0 && pairs.every((i) => validIndex(i, size)))
  }
}

// Recompute area-weighted normals without allocating per-face objects.
function relight(positions, indices, normals, original) {
  normals.fill(0)
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2]
    const ux = positions[b] - positions[a],
      uy = positions[b + 1] - positions[a + 1],
      uz = positions[b + 2] - positions[a + 2]
    const vx = positions[c] - positions[a],
      vy = positions[c + 1] - positions[a + 1],
      vz = positions[c + 2] - positions[a + 2]
    for (let j = i; j < i + 3; j++) {
      const v = 3 * indices[j]
      normals[v] += uy * vz - uz * vy
      normals[v + 1] += uz * vx - ux * vz
      normals[v + 2] += ux * vy - uy * vx
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
    for (let k = i; k < i + 3; k++) normals[k] = length > 1e-12 ? normals[k] / length : original[k]
  }
}

function makePanel(root, spec, profile, pins) {
  const instance = root.findByName(spec.node)?.render?.meshInstances[0]
  requireData(instance?.skinInstance && pins && !instance.morphInstance)
  const { mesh, skinInstance } = instance
  const { bones, skin } = skinInstance
  const cape = spec.node === 'Studio_Cape'
  const count = mesh.vertexBuffer.numVertices
  requireData(count > 0 && count <= 60000 && bones.length > 0 && skin.inverseBindPose.length === bones.length)
  requireData(count === spec.particleByVertex.length)
  const rest = new Float32Array(count * 3),
    original = new Float32Array(count * 3)
  const joints = new Uint16Array(count * 4),
    weights = new Float32Array(count * 4)
  const indices = []
  mesh.getIndices(indices)
  requireData(
    mesh.getPositions(rest) === count &&
      mesh.getNormals(original) === count &&
      mesh.getVertexStream(SEMANTIC_BLENDINDICES, joints) === count &&
      mesh.getVertexStream(SEMANTIC_BLENDWEIGHT, weights) === count &&
      joints.every((i) => i < bones.length) &&
      rest.every(Number.isFinite) &&
      original.every(Number.isFinite) &&
      weights.every((w) => bounded(w, 1)) &&
      indices.length > 0 &&
      indices.length <= 600000 &&
      indices.length % 3 === 0 &&
      indices.every((i) => validIndex(i, count))
  )
  instance.cull = false
  const { particleByVertex: ids, columns, travel } = spec
  for (const pin of pins) {
    requireData(validIndex(pin, count))
    spec.inverseMass[ids[pin]] = 0
  }
  const positions = rest.slice(),
    normals = original.slice()
  function upload() {
    mesh.setPositions(positions)
    mesh.setNormals(normals)
    mesh.update()
  }

  const bonesToWorld = bones.map(() => new Mat4())
  const particles = spec.vertices.map((v, i) => {
    const influence = []
    for (let j = v * 4; j < v * 4 + 4; j++) {
      if (weights[j] > 0) influence.push({ weight: weights[j], matrix: bonesToWorld[joints[j]].data })
    }
    requireData(influence.length > 0)
    return {
      mass: spec.inverseMass[i],
      influence,
      adjacent: [],
      bind: new Vec3().fromArray(rest, 3 * v),
      normal: cape ? new Vec3(0, 0, -1) : new Vec3().fromArray(original, 3 * v),
      pos: new Vec3(),
      prev: new Vec3(),
      goal: new Vec3(),
      last: new Vec3(),
      anchor: new Vec3(),
      out: new Vec3(),
      inverse: new Mat4(),
      offset: new Vec3(),
      filtered: new Vec3()
    }
  })
  const links = []
  for (const kind of ['stretch', 'bend']) {
    const pairs = spec[kind + 'Pairs']
    for (let i = 0; i < pairs.length; i += 2) {
      const a = particles[pairs[i]],
        b = particles[pairs[i + 1]]
      if (kind === 'stretch') {
        a.adjacent.push(b)
        b.adjacent.push(a)
      }
      const length = a.bind.distance(b.bind)
      if (length > 1e-4 && a.mass + b.mass > 0) links.push({ a, b, length, kind, weight: 1 / (a.mass + b.mass) })
    }
  }
  if (cape)
    particles.forEach((p, i) => {
      p.pin = particles[i % columns]
      p.length = p.bind.distance(p.pin.bind) * 1.025
      p.clearance = 0.013 - 0.04 * smooth(p.length, 0.22, 0.52) - 0.43 * smooth(p.length, 0.58, 0.84)
    })
  const capsules = cape
    ? profile.capsules
        .map((c) => ({
          start: root.findByName(c.start),
          end: root.findByName(c.end),
          radius: c.radius,
          axis: new Vec3()
        }))
        .filter((c) => c.start && c.end)
    : []
  const diff = new Vec3(),
    force = new Vec3(),
    skinTransform = new Mat4()
  let fresh = true

  function reset() {
    fresh = true
    positions.set(rest)
    normals.set(original)
    upload()
  }

  // Sample the same transforms PlayCanvas uses for GPU skinning. Remain
  // in world space for inertia, including changes to the avatar parent.
  function anchors() {
    for (let i = 0; i < bones.length; i++) {
      bonesToWorld[i].mulAffine2(bones[i].getWorldTransform(), skin.inverseBindPose[i])
    }
    const scale = bonesToWorld[0].getY(diff).length()
    if (scale < 1e-6) return 0
    for (const c of capsules) {
      c.base = c.start.getPosition()
      c.axis.sub2(c.end.getPosition(), c.base)
      c.inv = 1 / Math.max(c.axis.lengthSq(), 1e-8)
    }
    for (const p of particles) {
      const m = skinTransform.data
      m.fill(0)
      for (const { weight, matrix } of p.influence) for (let i = 0; i < 16; i++) m[i] += weight * matrix[i]
      p.last.copy(p.goal)
      skinTransform.transformPoint(p.bind, p.goal)
      skinTransform.transformVector(p.normal, p.out).normalize()
      p.inverse.invert(skinTransform)
      if (fresh || p.last.distanceSq(p.goal) > (0.38 * scale) ** 2) {
        p.pos.copy(p.goal)
        p.prev.copy(p.goal)
        p.last.copy(p.goal)
      }
    }
    fresh = false
    return scale
  }

  function collide(p, scale) {
    const origin = cape ? p.pin.pos : p.anchor
    const max = scale * (cape ? p.length : travel * p.mass)
    diff.sub2(p.pos, origin)
    if (diff.lengthSq() > max * max) diff.normalize().mulScalar(max)
    if (!cape) diff.addScaled(p.out, -Math.min(0, diff.dot(p.out)))
    p.pos.add2(origin, diff)
    if (!cape) return
    for (const c of capsules) {
      diff.sub2(p.pos, c.base)
      diff.addScaled(c.axis, -clamp(diff.dot(c.axis) * c.inv))
      const d = diff.lengthSq(),
        radius = c.radius * scale
      if (d > 1e-10 && d < radius * radius) p.pos.addScaled(diff, radius / Math.sqrt(d) - 1)
    }
    if (p.length < 0.84) {
      const gap = diff.sub2(p.pos, p.anchor).dot(p.out)
      p.pos.addScaled(p.out, Math.max(0, p.clearance * scale - gap))
    }
  }

  function advance(steps, time, fabric, breeze) {
    const scale = anchors()
    if (!scale) return
    const gust = (fabric.pressure * breeze) / 100
    for (let step = 1; step <= steps; step++) {
      time += dt
      for (const p of particles) {
        p.anchor.lerp(p.last, p.goal, step / steps)
        if (!p.mass) {
          p.pos.copy(p.anchor)
          continue
        }
        const phase = time * 3.6 + p.pos.y * 4 - p.pos.x * 2
        force.set(
          gust * (0.82 + 0.24 * Math.sin(phase) + 0.12 * Math.sin(phase * 2.43)),
          profile.gravityY + gust * 0.19 * Math.sin(phase),
          -gust * (0.42 + 0.21 * Math.cos(phase))
        )
        diff.sub2(p.pos, p.prev)
        p.prev.copy(p.pos)
        p.pos.addScaled(diff, fabric.drag).addScaled(force, dt * dt * scale * p.mass)
        if (!cape) p.pos.lerp(p.pos, p.anchor, fabric.tether)
      }
      for (let pass = 0; pass < spec.iterations; pass++) {
        for (const { a, b, length, weight, kind } of links) {
          const d = diff.sub2(b.pos, a.pos).length()
          if (d < 1e-7) continue
          const target = cape ? length * scale : 0.7 * a.anchor.distance(b.anchor) + 0.3 * length * scale
          const correction = (1 - target / d) * fabric[kind] * weight
          a.pos.addScaled(diff, a.mass * correction)
          b.pos.addScaled(diff, -b.mass * correction)
        }
        for (const p of particles) if (p.mass) collide(p, scale)
      }
    }
    // Transfer only the offset to bind space. The native render component
    // applies the actual skin transform once, preserving the original UVs.
    for (const p of particles) {
      p.inverse.transformVector(diff.sub2(p.pos, p.goal), p.offset)
      if (p.offset.lengthSq() > travel * travel) p.offset.normalize().mulScalar(travel)
    }
    for (const p of particles) {
      p.filtered.copy(p.offset)
      if (!cape && p.mass && p.adjacent.length) {
        p.filtered.mulScalar(0.6)
        for (const q of p.adjacent) p.filtered.addScaled(q.offset, 0.4 / p.adjacent.length)
      }
    }
    for (let i = 0; i < count; i++) {
      const offset = particles[ids[i]].filtered
      positions[i * 3] = rest[i * 3] + offset.x
      positions[i * 3 + 1] = rest[i * 3 + 1] + offset.y
      positions[i * 3 + 2] = rest[i * 3 + 2] + offset.z
    }
    relight(positions, indices, normals, original)
    upload()
  }
  return { advance, reset }
}

// Convenience for a new native PlayCanvas AnimTrack targeting one joint.
// Values are flat XYZ translations or XYZW unit quaternions in local space.
export function jointTrack(root, name, joint, property, seconds, values) {
  const bone = root.findByName(joint)
  const size = property === 'localPosition' ? 3 : property === 'localRotation' ? 4 : 0
  requireData(
    bone &&
      size &&
      seconds.length >= 2 &&
      seconds[0] === 0 &&
      seconds.every((x, i) => Number.isFinite(x) && (!i || x > seconds[i - 1])) &&
      values.length === seconds.length * size &&
      values.every(Number.isFinite),
    'Choose a valid joint, transform and increasing key times starting at zero.'
  )
  const entityPath = []
  for (let node = bone; node && node !== root.parent; node = node.parent) entityPath.unshift(node.name)
  const path = { entityPath, component: 'graph', propertyPath: [property] }
  return new AnimTrack(
    name,
    seconds.at(-1),
    [new AnimData(1, Float32Array.from(seconds))],
    [new AnimData(size, Float32Array.from(values))],
    [new AnimCurve([path], 0, 0, INTERPOLATION_LINEAR)]
  )
}

// app's update event runs after the animation component systems. If your
// host already owns a clock, pass autoUpdate: false and call update(seconds).
export async function loadStudioAvatar(app, input, { autoUpdate = true, autoplay = true, parent = app.root } = {}) {
  const { bytes, settings, pins, profile } = await readStudioFile(input)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }))
  const asset = new Asset('Studio avatar', 'container', { url, filename: 'avatar.glb', contents: bytes })
  let root, panels, evaluator, clip
  let elapsed = 0,
    remainder = 0,
    disposed = false
  const rest = []
  const tracks = []
  function dispose() {
    if (disposed) return
    disposed = true
    app.off('update', update)
    evaluator?.removeClips()
    root?.destroy()
    asset.unload()
    app.assets.remove(asset)
  }

  function reset() {
    if (disposed) return
    elapsed = remainder = 0
    for (const panel of panels) panel.reset()
  }

  function play(track, loop = true) {
    if (disposed) throw new Error('Avatar has been disposed.')
    // A partial track must not inherit the previous evaluator's cached
    // animation targets. Restore the original pose and bind fresh targets.
    evaluator?.removeClips()
    evaluator = null
    for (const { node, position, rotation, scale } of rest) {
      node.setLocalPosition(position)
      node.setLocalRotation(rotation)
      node.setLocalScale(scale)
    }
    reset()
    clip = null
    if (track) {
      evaluator = new AnimEvaluator(new DefaultAnimBinder(root))
      clip = new AnimClip(track, 0, 1, true, loop)
      evaluator.addClip(clip)
      evaluator.update(0)
    }
    return clip
  }

  function update(seconds) {
    if (disposed || !Number.isFinite(seconds) || seconds <= 0) return
    if (clip) {
      const before = clip.time
      evaluator.update(seconds)
      if (clip.speed >= 0 ? clip.time < before : clip.time > before) reset()
    }
    if (settings.fabric === 'Off') return
    remainder += Math.min(seconds, 4 * dt)
    const steps = Math.floor(remainder / dt)
    if (steps < 1) return
    remainder -= steps * dt
    const fabric = profile.fabrics[settings.fabric]
    for (const panel of panels) panel.advance(steps, elapsed, fabric, settings.breeze)
    elapsed += steps * dt
  }

  try {
    await new Promise((resolve, reject) => {
      app.assets.add(asset)
      asset.once('load', resolve)
      asset.once('error', (reason) => reject(new Error(String(reason))))
      app.assets.load(asset)
    })
    root = asset.resource.instantiateRenderEntity()
    parent.addChild(root)
    requireData(root.findByName('Hips'), 'Missing Studio skeleton.')
    panels = profile.panels.map((spec) => makePanel(root, spec, profile, pins.get(spec.node)))
    const bones = new Set()
    for (const renderer of root.findComponents('render'))
      for (const instance of renderer.meshInstances)
        for (const bone of instance.skinInstance?.bones ?? []) bones.add(bone)
    for (const node of bones) {
      rest.push({
        node,
        position: node.getLocalPosition().clone(),
        rotation: node.getLocalRotation().clone(),
        scale: node.getLocalScale().clone()
      })
    }
    for (const item of asset.resource.animations) tracks.push(item.resource)
    if (autoplay && tracks.length) play(tracks[0])
    if (autoUpdate) app.on('update', update)
  } catch (error) {
    dispose()
    throw error
  } finally {
    URL.revokeObjectURL(url)
  }
  return {
    root,
    tracks,
    play,
    reset,
    update,
    dispose,
    get current() {
      return clip
    },
    get settings() {
      return { ...settings }
    },
    setBreeze(value) {
      if (Number.isFinite(value)) settings.breeze = clamp(value, 100)
    },
    setFabric(value) {
      requireData([...fabrics, 'Off'].includes(value), 'Choose Cotton, Denim, Silk or Off.')
      settings.fabric = value
      reset()
    }
  }
}

// CompanionClothBabylon.mjs | PolyForm Noncommercial 1.0.0
// Install @babylonjs/core and @babylonjs/loaders. No other runtime required.
// const avatar = await loadStudioAvatar(scene, file)
// avatar.play(yourAnimationGroup)
// avatar.dispose()
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js'
import { Matrix, Vector3 as V } from '@babylonjs/core/Maths/math.vector.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import '@babylonjs/loaders/glTF/index.js'

const STEP = 1 / 60
const MAX_BYTES = 96 * 1024 * 1024
const names = ['Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom', 'Studio_Cape']
const materials = ['Silk', 'Cotton', 'Denim']
const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
const range = (x, max) => Number.isFinite(x) && x >= 0 && x <= max
const index = (x, n) => Number.isInteger(x) && x >= 0 && x < n
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
function check(ok, reason = 'Invalid Studio cloth data.') {
  if (!ok) throw new Error(reason)
}

// Read scene extras directly. Babylon preserves node extras but may omit
// scene extras. Exclude linked resources and optional downloadable decoders.
async function unpack(input) {
  check((input.size ?? input.byteLength) <= MAX_BYTES, 'Choose a GLB up to 96 MiB.')
  const bytes =
    input instanceof Uint8Array ? input : new Uint8Array(input.arrayBuffer ? await input.arrayBuffer() : input)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const read = (offset) => view.getUint32(offset, true)
  check(
    bytes.length >= 28 &&
      read(0) === 0x46546c67 &&
      read(4) === 2 &&
      read(8) === bytes.length &&
      read(16) === 0x4e4f534a &&
      read(12) <= bytes.length - 28,
    'Choose a binary glTF 2.0 file.'
  )
  const bin = 20 + read(12)
  check(read(bin + 4) === 0x004e4942 && read(bin) === bytes.length - bin - 8)
  const doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, bin)))
  check(
    doc.buffers?.length === 1 && [...doc.buffers, ...(doc.images ?? [])].every((x) => !('uri' in x)),
    'External resources are disabled. Select a self-contained GLB.'
  )
  check(
    (doc.extensionsUsed ?? []).every((name) =>
      [
        'KHR_mesh_quantization',
        'VRMC_springBone',
        'KHR_texture_transform',
        'KHR_materials_specular',
        'KHR_materials_ior',
        'KHR_materials_sheen',
        'KHR_materials_anisotropy',
        'KHR_materials_clearcoat',
        'KHR_materials_unlit'
      ].includes(name)
    ),
    'Unsupported extension. Use an original Studio GLB.'
  )
  const extras = doc.scenes?.[doc.scene ?? 0]?.extras
  const profile = extras?.companionClothSolver
  const settings = extras?.companionCloth
  check(
    profile?.version === 1 &&
      settings?.version === 1 &&
      profile.stepHz === 60 &&
      profile.solver === 'position-based' &&
      Number.isFinite(profile.gravityY) &&
      range(Math.abs(profile.gravityY), 30) &&
      range(settings.breeze, 100) &&
      [...materials, 'Off'].includes(settings.fabric) &&
      Array.isArray(profile.panels) &&
      profile.panels.length > 0 &&
      profile.panels.length <= 3 &&
      new Set(profile.panels.map((p) => p.node)).size === profile.panels.length &&
      Array.isArray(profile.capsules) &&
      profile.capsules.length <= 32 &&
      profile.capsules.every((c) => range(c.radius, 0.5)),
    'Choose a Studio GLB with embedded version 1 cloth constraints.'
  )
  for (const name of materials) {
    const f = profile.fabrics[name]
    check(range(f.drag, 1) && range(f.stretch, 1) && range(f.bend, 1) && range(f.tether, 1) && range(f.pressure, 25))
  }

  // Strip only the recorded garment tracks, retaining face shapes and bones.
  const recorded = new Set()
  const pins = new Map()
  doc.nodes.forEach((node, i) => {
    if (node.mesh === undefined || !names.includes(node.name)) return
    pins.set(node.name, node.extras?.scanPins ?? [])
    const mesh = doc.meshes[node.mesh]
    for (const primitive of mesh.primitives) {
      if (!primitive.targets?.length) continue
      const labels = mesh.extras?.targetNames
      check(labels?.length === primitive.targets.length && labels.every((s) => /^Cloth_\d+$/.test(s)))
      delete primitive.targets
      delete node.weights
      delete mesh.weights
      delete mesh.extras.targetNames
      recorded.add(i)
    }
  })
  for (const clip of doc.animations ?? []) {
    clip.channels = clip.channels.filter(({ target }) => target.path !== 'weights' || !recorded.has(target.node))
  }
  delete extras.companionClothSolver
  delete doc.extensions?.VRMC_springBone
  if (doc.extensionsUsed) doc.extensionsUsed = doc.extensionsUsed.filter((name) => name !== 'VRMC_springBone')
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const length = (json.length + 3) & ~3
  const data = new Uint8Array(20 + length + bytes.length - bin)
  data.set(bytes.subarray(0, 20))
  data.fill(32, 20, 20 + length)
  data.set(json, 20)
  data.set(bytes.subarray(bin), 20 + length)
  const header = new DataView(data.buffer)
  header.setUint32(8, data.length, true)
  header.setUint32(12, length, true)
  return { data, profile, settings, pins }
}

function garment(mesh, spec, pins, profile) {
  check(mesh?.skeleton && pins && names.includes(spec.node))
  mesh.makeGeometryUnique()
  const rest = Float32Array.from(mesh.getVerticesData('position'))
  const original = Float32Array.from(mesh.getVerticesData('normal'))
  const joints = mesh.getVerticesData('matricesIndices')
  const weights = mesh.getVerticesData('matricesWeights')
  const indices = mesh.getIndices()
  const { columns, iterations, travel, vertices, inverseMass, particleByVertex: ids } = spec
  const count = rest.length / 3,
    n = vertices.length
  const cape = spec.node === 'Studio_Cape'
  check(
    count > 0 &&
      count <= 60000 &&
      original.length === rest.length &&
      rest.every(Number.isFinite) &&
      joints.length === 4 * count &&
      weights.length === joints.length &&
      weights.every((w) => range(w, 1)) &&
      joints.every((b) => index(b, mesh.skeleton.bones.length)) &&
      indices.length <= 600000 &&
      indices.every((i) => index(i, count)) &&
      n > 0 &&
      n <= 8192 &&
      inverseMass.length === n &&
      inverseMass.every((x) => range(x, 1)) &&
      index(iterations - 1, 8) &&
      range(travel, cape ? 1.5 : 0.05) &&
      ids.length === count &&
      ids.every((id) => index(id, n)) &&
      vertices.every((v, i) => index(v, count) && ids[v] === i && (!cape || v === i)) &&
      (cape ? columns === 17 && n === count && n % columns === 0 : columns === 0)
  )
  for (const pin of pins) {
    check(index(pin, count))
    inverseMass[ids[pin]] = 0
  }
  const points = vertices.map((v, i) => ({
    v,
    mass: i < columns ? 0 : inverseMass[i],
    neighbors: [],
    bind: V.FromArray(rest, 3 * v),
    normal: cape ? new V(0, 0, -1) : V.FromArray(original, 3 * v),
    target: new V(),
    last: new V(),
    anchor: new V(),
    previous: new V(),
    pos: new V(),
    out: new V(),
    smoothed: new V(),
    offset: new V(),
    inverse: Matrix.Identity()
  }))
  const links = []
  for (const kind of ['stretch', 'bend']) {
    const pairs = spec[kind + 'Pairs']
    check(pairs.length <= n * 32 && pairs.length % 2 === 0 && pairs.every((i) => index(i, n)))
    for (let i = 0; i < pairs.length; i += 2) {
      const a = points[pairs[i]],
        b = points[pairs[i + 1]]
      if (kind === 'stretch') {
        a.neighbors.push(b)
        b.neighbors.push(a)
      }
      const length = V.Distance(a.bind, b.bind)
      if (length > 0.0001 && a.mass + b.mass > 0) links.push({ a, b, length, kind })
    }
  }
  if (cape)
    for (const p of points) {
      p.pin = points[p.v % columns]
      p.limit = V.Distance(p.bind, p.pin.bind) * 1.025
      p.back = 0.013 - 0.04 * smooth(p.limit, 0.22, 0.52) - 0.43 * smooth(p.limit, 0.58, 0.84)
    }
  const bones = new Map(mesh.skeleton.bones.map((b) => [b.name, b.getTransformNode()]))
  const contacts = cape
    ? profile.capsules
        .filter((c) => bones.get(c.start) && bones.get(c.end))
        .map((c) => ({ ...c, base: new V(), axis: new V() }))
    : []
  const positions = rest.slice(),
    normals = original.slice()
  mesh.setVerticesData('position', positions, true)
  mesh.setVerticesData('normal', normals, true)
  mesh.alwaysSelectAsActiveMesh = true
  const delta = new V(),
    force = new V()
  const matrix = Matrix.Identity(),
    skin = Matrix.Identity()
  const blend = new Float32Array(16)
  let fresh = true

  function upload() {
    mesh.updateVerticesData('position', positions)
    mesh.updateVerticesData('normal', normals)
  }
  function reset() {
    fresh = true
    positions.set(rest)
    normals.set(original)
    upload()
  }
  function advance(steps, time, fabric, wind) {
    const world = mesh.computeWorldMatrix(true)
    const scale = world.getRow(1).length()
    if (scale < 1e-6) return
    mesh.skeleton.prepare(true)
    const palette = mesh.skeleton.getTransformMatrices(mesh)
    for (const c of contacts) {
      bones.get(c.start).computeWorldMatrix(true).getTranslationToRef(c.base)
      bones.get(c.end).computeWorldMatrix(true).getTranslationToRef(c.axis)
      c.axis.subtractInPlace(c.base)
      c.inv = 1 / Math.max(1e-8, c.axis.lengthSquared())
    }
    for (const p of points) {
      blend.fill(0)
      for (let k = p.v * 4; k < p.v * 4 + 4; k++) {
        if (!weights[k]) continue
        const start = joints[k] * 16
        for (let j = 0; j < 16; j++) blend[j] += weights[k] * palette[start + j]
      }
      Matrix.FromArrayToRef(blend, 0, skin)
      skin.multiplyToRef(world, matrix)
      p.last.copyFrom(p.target)
      V.TransformCoordinatesToRef(p.bind, matrix, p.target)
      V.TransformNormalToRef(p.normal, matrix, p.out)
      p.out.normalize()
      matrix.invertToRef(p.inverse)
      if (fresh || V.DistanceSquared(p.last, p.target) > (0.38 * scale) ** 2) {
        p.pos.copyFrom(p.target)
        p.previous.copyFrom(p.target)
        p.last.copyFrom(p.target)
      }
    }
    fresh = false
    const gust = fabric.pressure * wind
    for (let sub = 1; sub <= steps; sub++) {
      time += STEP
      for (const p of points) {
        V.LerpToRef(p.last, p.target, sub / steps, p.anchor)
        if (!p.mass) {
          p.pos.copyFrom(p.anchor)
          continue
        }
        p.pos.subtractToRef(p.previous, delta)
        p.previous.copyFrom(p.pos)
        const phase = time * 3.6 + p.pos.y * 4 - p.pos.x * 2
        force.set(
          gust * (0.82 + 0.24 * Math.sin(phase) + 0.12 * Math.sin(phase * 2.43)),
          profile.gravityY + gust * 0.19 * Math.sin(phase),
          -gust * (0.42 + 0.21 * Math.cos(phase))
        )
        delta.scaleAndAddToRef(fabric.drag, p.pos)
        force.scaleAndAddToRef(STEP * STEP * scale * p.mass, p.pos)
        if (!cape) V.LerpToRef(p.pos, p.anchor, fabric.tether, p.pos)
      }
      for (let pass = 0; pass < iterations; pass++) {
        for (const link of links) {
          const { a, b, length, kind } = link
          b.pos.subtractToRef(a.pos, delta)
          const d = delta.length()
          if (d < 1e-7) continue
          const target = cape ? length * scale : 0.7 * V.Distance(a.anchor, b.anchor) + 0.3 * length * scale
          const correction = ((1 - target / d) * fabric[kind]) / (a.mass + b.mass)
          delta.scaleAndAddToRef(correction * a.mass, a.pos)
          delta.scaleAndAddToRef(-correction * b.mass, b.pos)
        }
        for (const p of points) {
          if (!p.mass) continue
          const start = cape ? p.pin.pos : p.anchor
          p.pos.subtractToRef(start, delta)
          const limit = scale * (cape ? p.limit : travel * p.mass)
          if (delta.lengthSquared() > limit * limit) delta.normalize().scaleInPlace(limit)
          if (!cape) p.out.scaleAndAddToRef(-Math.min(0, V.Dot(delta, p.out)), delta)
          start.addToRef(delta, p.pos)
          if (!cape) continue
          for (const c of contacts) {
            p.pos.subtractToRef(c.base, delta)
            c.axis.scaleAndAddToRef(-clamp(V.Dot(delta, c.axis) * c.inv, 0, 1), delta)
            const d = delta.lengthSquared(),
              r = c.radius * scale
            if (d > 1e-10 && d < r * r) delta.scaleAndAddToRef(r / Math.sqrt(d) - 1, p.pos)
          }
          if (p.limit < 0.84) {
            p.pos.subtractToRef(p.anchor, delta)
            p.out.scaleAndAddToRef(Math.max(0, p.back * scale - V.Dot(delta, p.out)), p.pos)
          }
        }
      }
    }
    // Undo the skin transform on the displacement. Babylon still performs
    // the final skinning, including facial animation, on the GPU.
    for (const p of points) {
      p.pos.subtractToRef(p.target, delta)
      V.TransformNormalToRef(delta, p.inverse, p.offset)
      if (p.offset.lengthSquared() > travel * travel) p.offset.normalize().scaleInPlace(travel)
    }
    for (const p of points) {
      if (!cape && p.mass && p.neighbors.length) {
        p.offset.scaleToRef(0.6, delta)
        for (const q of p.neighbors) q.offset.scaleAndAddToRef(0.4 / p.neighbors.length, delta)
        p.smoothed.copyFrom(delta)
      } else p.smoothed.copyFrom(p.offset)
    }
    for (let i = 0; i < ids.length; i++) {
      const d = points[ids[i]].smoothed
      positions[i * 3] = rest[i * 3] + d.x
      positions[i * 3 + 1] = rest[i * 3 + 1] + d.y
      positions[i * 3 + 2] = rest[i * 3 + 2] + d.z
    }
    VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true })
    upload()
  }
  return { advance, reset }
}

// A native AssetContainer and AnimationGroup integration. New actions can
// also be started by the host. The scene observer reads the resulting pose.
export async function loadStudioAvatar(scene, input, { autoUpdate = true, autoplay = true } = {}) {
  const { data, profile, settings, pins } = await unpack(input)
  const container = await LoadAssetContainerAsync(data, scene, {
    pluginExtension: '.glb',
    pluginOptions: { gltf: { animationStartMode: 0 } }
  })
  let panels
  try {
    container.addAllToScene()
    panels = profile.panels.map((spec) =>
      garment(
        container.meshes.find((mesh) => mesh.name === spec.node),
        spec,
        pins.get(spec.node),
        profile
      )
    )
  } catch (error) {
    container.dispose()
    throw error
  }
  const pose = container.transformNodes.map((node) => ({
    node,
    position: node.position.clone(),
    rotation: node.rotationQuaternion?.clone(),
    scaling: node.scaling.clone()
  }))
  let time = 0,
    remaining = 0,
    current = null,
    loop = null,
    disposed = false
  function reset() {
    if (disposed) return
    time = remaining = 0
    for (const panel of panels) panel.reset()
  }
  function update(seconds) {
    if (disposed || settings.fabric === 'Off' || !Number.isFinite(seconds) || seconds <= 0) return
    remaining += Math.min(seconds, STEP * 4)
    const steps = Math.floor(remaining / STEP)
    if (!steps) return
    remaining -= steps * STEP
    for (const panel of panels) panel.advance(steps, time, profile.fabrics[settings.fabric], settings.breeze / 100)
    time += steps * STEP
  }
  function stop() {
    if (!current) return
    current.onAnimationGroupLoopObservable.remove(loop)
    current.stop(true)
    current = null
  }
  function play(group, repeat = true) {
    if (disposed) throw new Error('Avatar has been disposed.')
    stop()
    for (const { node, position, rotation, scaling } of pose) {
      node.position.copyFrom(position)
      node.scaling.copyFrom(scaling)
      if (rotation) node.rotationQuaternion.copyFrom(rotation)
    }
    reset()
    if (group) {
      current = group
      loop = group.onAnimationGroupLoopObservable.add(reset)
      group.start(repeat)
    }
  }
  const observer =
    autoUpdate && scene.onBeforeRenderObservable.add(() => update(scene.getEngine().getDeltaTime() / 1000))
  if (autoplay && container.animationGroups.length) play(container.animationGroups[0])
  return {
    container,
    profile,
    play,
    reset,
    update,
    get settings() {
      return { ...settings }
    },
    get current() {
      return current
    },
    setFabric(value) {
      check([...materials, 'Off'].includes(value), 'Choose Silk, Cotton, Denim or Off.')
      settings.fabric = value
      reset()
    },
    setBreeze(value) {
      if (Number.isFinite(value)) settings.breeze = clamp(value, 0, 100)
    },
    dispose() {
      if (disposed) return
      disposed = true
      stop()
      if (observer) scene.onBeforeRenderObservable.remove(observer)
      container.dispose()
    }
  }
}

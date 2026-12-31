// Runs unmodified in Node and in the offline browser verification page.
import { createCloth, createPose, skinMatrices } from '../../packages/core/studio-assets/CompanionClothPortable.mjs'

export function check(condition, message) {
  if (!condition) throw new Error(message)
}

function peak(panel, a, b) {
  let movement = 0,
    pins = 0
  for (let i = 0; i < panel.particleByVertex.length; i++) {
    const v = i * 3
    const d = Math.hypot(a[v] - b[v], a[v + 1] - b[v + 1], a[v + 2] - b[v + 2])
    check(Number.isFinite(d), 'Invalid vertex in ' + panel.node)
    if (!panel.inverseMass[panel.particleByVertex[i]]) {
      pins++
      check(d < 0.00001, 'Pinned vertex drifted in ' + panel.node)
    }
    movement = Math.max(movement, d)
  }
  check(pins > 0, 'Missing pins')
  return movement
}

export function verifyBind(model, bind) {
  // Workshop binds meshes first, then scales the entire skeleton for height.
  // Require exactly that requested scale at every joint, with no residual
  // rotation or translation. Other exports retain the identity check.
  const doc = model.document
  const height = doc.scenes[doc.scene ?? 0].extras?.avatarWorkshop?.height ?? 0
  check(Number.isInteger(height) && Math.abs(height) <= 100, 'Invalid Workshop height')
  const scale = 1 + height * 0.0015
  const expected = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1]
  for (const skin of model.skins) {
    const palette = skinMatrices(skin, bind)
    check(
      palette.every((x, i) => Math.abs(x - expected[i % 16]) < 0.0001),
      'Bind pose did not preserve the requested stature'
    )
  }
}

export function verifyModel(model, cloth, render) {
  const pose = createPose(model)
  const hip = model.nodeIndex.get('Hips')
  const panels = model.profile.panels
  const original = cloth.panels.map((panel) => model.meshes.find((mesh) => mesh.node === panel.node).positions)
  const independent = createCloth(model)
  const bind = pose.world.slice()
  const hair = model.document.scenes[model.document.scene ?? 0].extras.companionHair
  if (hair) {
    const joint = model.nodeIndex.get('HairGuide_0_0')
    check(Number.isInteger(joint), 'Missing hair guide')
    const host = bind.slice()
    cloth.setBreeze(100)
    for (let i = 0; i < 18; i++) cloth.update(1 / 60, host)
    check(
      host.every((x, i) => x === bind[i]),
      'Modified the host skeleton'
    )
    const guide = cloth.animatedWorld.subarray(16 * joint, 16 * joint + 16)
    check(
      guide.every(Number.isFinite) && guide.some((x, i) => Math.abs(x - bind[16 * joint + i]) > 1e-5),
      'Missing guide movement'
    )
    check(
      guide.slice(12, 15).every((x, i) => Math.abs(x - bind[16 * joint + 12 + i]) < 1e-5),
      'Hair guide detached from scalp'
    )
    cloth.reset()
    check(!cloth.animatedWorld, 'Stale hair animation after reset')
  }
  verifyShapes(model, pose, render)
  const hipRest = pose.local[hip].translation
  const start = Array.from(hipRest)
  const untouched = model.nodeIndex.get('LeftForeArm')
  const arm = pose.local[untouched].rotation.slice()
  verifyBind(model, bind)
  for (const mesh of model.meshes) {
    const source = model.document.meshes[model.document.nodes[mesh.node].mesh]
    const color = source.primitives[0].attributes.COLOR_0
    if (color !== undefined) {
      const width = model.document.accessors[color].type === 'VEC3' ? 3 : 4
      check(mesh.colors?.length === (mesh.positions.length / 3) * width, 'Lost vertex colors on ' + mesh.name)
    }
    if (mesh.name === 'Wolf3D_Head') check(source.primitives[0].targets.length > 0, 'Lost face shapes')
    if (panels.some((p) => p.node === mesh.name))
      check(!source.primitives[0].targets, 'Retained recorded garment motion')
  }
  for (const panel of panels) {
    for (const pin of model.pins.get(panel.node))
      check(!panel.inverseMass[panel.particleByVertex[pin]], 'Unpinned scan border')
  }

  function sample(world) {
    render?.(world, pose.morphs)
    return cloth.panels.map((panel) => {
      check(panel.normals.every(Number.isFinite), 'Invalid normal')
      return panel.positions.slice()
    })
  }
  cloth.setBreeze(0)
  const hasBody = model.clips[0]?.channels.some(
    (track) => track.path !== 'weights' && !model.document.nodes[track.node].name?.startsWith('HairGuide_')
  )
  for (let i = 1; i <= 18; i++) {
    const world = pose.sample(model.clips[0], i / 60)
    if (!hasBody) {
      pose.local[hip].translation[1] += i * 0.004
      pose.updateWorld()
    }
    cloth.update(1 / 60, world)
  }
  check(
    pose.world.some((x, i) => Math.abs(x - bind[i]) > 0.0001),
    'No skeletal movement'
  )
  const imported = sample(pose.world)

  function shift(direction, wind) {
    const clip = {
      channels: [
        {
          node: hip,
          path: 'translation',
          times: [0, 0.4],
          values: [...start, start[0] + 0.36 * direction, start[1], start[2]]
        }
      ]
    }
    cloth.reset()
    cloth.setBreeze(wind)
    for (let i = 1; i <= 12; i++) cloth.update(1 / 60, pose.sample(clip, i / 60))
    check((pose.local[hip].translation[0] - start[0]) * direction > 0.15, 'Replacement motion did not drive Hips')
    check(
      arm.every((value, i) => value === pose.local[untouched].rotation[i]),
      'Stale animation keys after switch'
    )
    return sample(pose.world)
  }
  const left = shift(-1, 0),
    right = shift(1, 0),
    windy = shift(1, 100)

  // Emulate an unrelated host by passing world transforms only. This path
  // never asks the animation sampler to play or advance a clip.
  const foreign = new Float64Array(bind)
  cloth.setBreeze(0)
  cloth.reset()
  for (let i = 1; i <= 12; i++) {
    for (let j = 12; j < bind.length; j += 16) foreign[j] = bind[j] + 0.015 * i
    cloth.update(1 / 60, foreign)
  }
  const outside = sample(foreign)
  cloth.setFabric('Off')
  const off = sample(foreign)
  const report = {}
  panels.forEach((panel, i) => {
    const take = peak(panel, original[i], imported[i])
    const reversal = peak(panel, left[i], right[i])
    const breeze = peak(panel, right[i], windy[i])
    const host = peak(panel, original[i], outside[i])
    check(take > 0.0001 && take <= panel.travel + 0.00001, 'Invalid motion on the initial skeleton')
    check(reversal > 0.0001 && breeze > 0.0001 && host > 0.0001, 'Missing motion, wind or external host response')
    check(peak(panel, original[i], off[i]) === 0, 'Cloth Off did not restore bind positions')
    check(peak(panel, independent.panels[i].positions, original[i]) === 0, 'Another instance was modified')
    report[panel.node] = {
      reversalMM: +(reversal * 1000).toFixed(3),
      breezeMM: +(breeze * 1000).toFixed(3),
      hostMM: +(host * 1000).toFixed(3)
    }
  })
  return report
}

// Check an independent partial clip on each morph mesh. Four eye controls
// are scalar weights and must never be passed to quaternion interpolation.
function verifyShapes(model, pose, render) {
  if (!model.shapes.size) return
  const channels = []
  for (const [node, shape] of model.shapes) {
    let max = 0,
      component = 0,
      key = 0
    shape.deltas.forEach((target, index) => {
      target.positions?.forEach((value, i) => {
        if (Math.abs(value) > max) {
          component = i
          key = index
          max = Math.abs(value)
        }
      })
    })
    if (!max) continue
    const count = shape.rest.length
    const values = new Float32Array(2 * count)
    values[key] = 0.25
    values[key + count] = 0.75
    const channel = { node, path: 'weights', times: [0, 1], values }
    channels.push(channel)
    const state = pose.morphs.get(node)
    pose.sample({ channels: [channel] }, 0.5)
    check(state.weights[key] === 0.5, 'Expected linear morph weights')
    check(
      Math.abs(state.positions[component] - shape.positions[component] - shape.deltas[key].positions[component] * 0.5) <
        1e-6,
      'Incorrect relative morph delta'
    )
    pose.sample({ channels: [{ ...channel, interpolation: 'STEP' }] }, 0.9)
    check(state.weights[key] === 0.25, 'Incorrect stepped morph weight')
    const cubic = new Float32Array(count * 6)
    cubic[count * 2 + key] = 0.5
    cubic[count * 4 + key] = 1
    pose.sample({ channels: [{ ...channel, times: [0, 2], values: cubic, interpolation: 'CUBICSPLINE' }] }, 1)
    check(state.weights[key] === 0.625, 'Incorrect cubic morph tangent')
  }
  pose.sample({ channels }, 1)
  render?.(pose.world, pose.morphs)
  pose.sample()
  for (const [node, shape] of model.shapes) {
    check(
      pose.local[node].weights.every((v, i) => v === shape.rest[i]),
      'Old facial weights leaked into the next clip'
    )
  }
  render?.(pose.world, pose.morphs)
}

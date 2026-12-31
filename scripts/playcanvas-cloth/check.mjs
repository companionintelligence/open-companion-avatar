/* global window, document */
// Bundled into a disposable offline page by test-playcanvas-cloth.mjs.
import { Application, AnimTrack, Color, Entity, SEMANTIC_POSITION, TYPE_FLOAT32, Vec3 } from 'playcanvas'
import { jointTrack, loadStudioAvatar } from '../../packages/core/studio-assets/CompanionClothPlayCanvas.mjs'

function check(condition, message) {
  if (!condition) throw new Error(message)
}
const app = new Application(document.querySelector('canvas'), {
  devtools: false,
  graphicsDeviceOptions: { alpha: true }
})
const camera = new Entity('Camera', app)
camera.addComponent('camera', { fov: 30, clearColor: new Color(0, 0, 0, 0) })
camera.setPosition(0, 1, 4.6)
app.root.addChild(camera)
app.scene.ambientLight = new Color(0.85, 0.9, 1)
app.autoRender = false
app.start()

// Verify the actual interleaved GPU positions independently of the CPU mesh.
// PlayCanvas exposes the WebGLBuffer through its WebGL2 implementation.
function readVertices(instance) {
  const { mesh } = instance
  const buffer = mesh.vertexBuffer
  const attribute = buffer.format.elements.find((element) => element.name === SEMANTIC_POSITION)
  check(attribute.dataType === TYPE_FLOAT32 && attribute.numComponents === 3, 'Expected float positions')
  const positions = new Float32Array(buffer.numVertices * 3)
  mesh.getPositions(positions)
  const gl = app.graphicsDevice.gl
  const before = gl.getError()
  check(before === gl.NO_ERROR, 'WebGL error before reading mesh ' + before)
  const saved = gl.getParameter(gl.COPY_READ_BUFFER_BINDING)
  const gpu = new Float32Array(buffer.numBytes / 4)
  gl.bindBuffer(gl.COPY_READ_BUFFER, buffer.impl.bufferId)
  gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, gpu)
  gl.bindBuffer(gl.COPY_READ_BUFFER, saved)
  const error = gl.getError()
  check(
    error === gl.NO_ERROR,
    'WebGL error ' + error + ' reading vertex buffer ' + buffer.numBytes + ' on ' + instance.node.name
  )
  for (let i = 0; i < buffer.numVertices; i++) {
    const offset = (attribute.offset + attribute.stride * i) / 4
    for (let k = 0; k < 3; k++) {
      const value = positions[i * 3 + k]
      check(Number.isFinite(value) && gpu[offset + k] === value, 'Invalid vertex or stale GPU data')
    }
  }
  return positions
}

function difference(panel, first, second) {
  let peak = 0,
    pinned = 0
  for (let i = 0; i < panel.particleByVertex.length; i++) {
    const j = 3 * i
    const delta = Math.hypot(first[j] - second[j], first[j + 1] - second[j + 1], first[j + 2] - second[j + 2])
    if (!panel.inverseMass[panel.particleByVertex[i]]) {
      pinned++
      check(delta < 0.00001, 'A pinned vertex drifted')
    }
    peak = Math.max(peak, delta)
  }
  check(pinned > 0, 'No fixed vertices')
  return peak
}

function replacementHeader(input, doc) {
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const length = (json.byteLength + 3) & ~3
  const bin = 20 + new DataView(input).getUint32(12, true)
  const result = new Uint8Array(20 + length + input.byteLength - bin)
  result.set(new Uint8Array(input, 0, 20))
  result.fill(32, 20, 20 + length)
  result.set(json, 20)
  result.set(new Uint8Array(input, bin), 20 + length)
  const view = new DataView(result.buffer)
  view.setUint32(8, result.length, true)
  view.setUint32(12, length, true)
  return result
}

async function rejects(input, word) {
  let rejected = false
  try {
    await loadStudioAvatar(app, input)
  } catch (error) {
    rejected = error.message.includes(word)
  }
  check(rejected, 'Unexpected result for invalid input')
}

window.verifyFile = async (file, fitted) => {
  const input = await file.arrayBuffer()
  const length = new DataView(input).getUint32(12, true)
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(input, 20, length)))
  const { panels } = doc.scenes[doc.scene ?? 0].extras.companionClothSolver
  fitted ??= Boolean(doc.scenes[doc.scene ?? 0].extras.avatarWorkshop?.portrait)
  const initial = app.assets.list().length
  doc.buffers[0].uri = 'https://example.invalid/linked.bin'
  await rejects(replacementHeader(input, doc), 'External')
  delete doc.buffers[0].uri
  const previous = panels[0].inverseMass[0]
  panels[0].inverseMass[0] = -1
  await rejects(replacementHeader(input, doc), 'solver')
  panels[0].inverseMass[0] = previous
  check(initial === app.assets.list().length, 'Failed import leaked container assets')

  // Exercise the automatic app callback with static exports driven by
  // external bone edits. Check the manual clock with imported takes.
  const hasTake = Boolean(doc.animations?.length)
  const avatar = await loadStudioAvatar(app, file, { autoUpdate: !hasTake, autoplay: false })
  const frame = hasTake ? () => avatar.update(1 / 60) : () => app.update(1 / 60)
  const { root, tracks } = avatar
  check(
    tracks.length === (doc.animations?.length ?? 0) && (!hasTake || tracks[0] instanceof AnimTrack),
    'Missing animation'
  )
  if (fitted) {
    check(doc.scenes[doc.scene ?? 0].extras.avatarWorkshop?.portrait, 'Expected a detailed Workshop human')
    check(panels.length === 1 && panels[0].node === 'Wolf3D_Outfit_Top', 'Expected a combined fitted outfit')
    const face = root.findByName('Expression').render.meshInstances[0]
    check(face.morphInstance?.morph.targets.length === 66, 'PlayCanvas lost fitted facial shapes')
  } else check(panels.length >= 2, 'Choose a Studio export with two garments')
  const hips = root.findByName('Hips')
  const origin = hips.getLocalPosition().clone()
  const unaffected = ['LeftArm', 'RightForeArm', 'Spine', 'LeftLeg'].map((name) => {
    const joint = root.findByName(name)
    return { joint, rest: joint.getLocalRotation().clone() }
  })
  const head = root.findByName('Wolf3D_Head')
  if (head) check(head.render.meshInstances[0].morphInstance, 'Lost face shapes')
  const instances = panels.map((panel) => {
    const item = root.findByName(panel.node).render.meshInstances[0]
    check(!item.morphInstance && item.skinInstance, 'Garment still plays its recorded shapes')
    const node = doc.nodes.find((node) => node.name === panel.node)
    for (const pin of node.extras?.scanPins ?? [])
      check(panel.inverseMass[panel.particleByVertex[pin]] === 0, 'Unpinned scan border')
    return item
  })
  function sample() {
    app.render()
    return instances.map(readVertices)
  }
  const rest = sample()
  avatar.setBreeze(0)
  avatar.play(fitted ? tracks.find((a) => a.name === 'Walk') : tracks[0])
  for (let i = 0; i < 18; i++) {
    if (!hasTake) hips.setLocalPosition(origin.x, origin.y + 0.004 * i, origin.z)
    frame()
  }
  check(hips.getLocalPosition().distance(origin) > 0.0001, 'Action did not move the skeleton')
  const imported = sample()

  function move(direction, wind) {
    avatar.setBreeze(wind)
    const end = origin.clone().add(new Vec3(direction * 0.36, 0, 0))
    const track = jointTrack(
      root,
      'New shift',
      'Hips',
      'localPosition',
      [0, 0.4],
      [...origin.toArray(), ...end.toArray()]
    )
    check(track instanceof AnimTrack, 'Expected a native AnimTrack')
    avatar.play(track)
    for (let i = 0; i < 12; i++) frame()
    check((hips.getLocalPosition().x - origin.x) * direction > 0.15, 'Replacement track did not drive Hips')
    for (const { joint, rest } of unaffected) {
      const q = joint.getLocalRotation()
      const dot = q.x * rest.x + q.y * rest.y + q.z * rest.z + q.w * rest.w
      check(Math.abs(dot) > 0.999999, 'Replacement track kept an old pose on ' + joint.name)
    }
    return sample()
  }
  const left = move(-1, 0),
    right = move(1, 0),
    windy = move(1, 100)
  avatar.setFabric('Off')
  const disabled = sample()
  const report = {}
  panels.forEach((panel, i) => {
    const take = difference(panel, rest[i], imported[i])
    const opposite = difference(panel, left[i], right[i])
    const breeze = difference(panel, right[i], windy[i])
    check(take > 0.0001 && take <= panel.travel + 0.00001, 'Action has no valid simulation response')
    check(opposite > 0.0001 && breeze > 0.0001, 'No independent response to replacement actions or wind')
    check(difference(panel, rest[i], disabled[i]) < 0.00001, 'Disabling cloth did not restore rest geometry')
    report[panel.node] = { reversalMM: +(opposite * 1000).toFixed(3), breezeMM: +(breeze * 1000).toFixed(3) }
  })
  avatar.setFabric('Denim')
  avatar.play(null)
  avatar.reset()
  frame()
  root.setLocalPosition(3, 0, -1)
  frame()
  const jumped = sample()
  panels.forEach((panel, i) =>
    check(difference(panel, jumped[i], rest[i]) <= panel.travel + 0.00001, 'Teleport escaped travel limit')
  )
  avatar.dispose()
  avatar.dispose()
  check(initial === app.assets.list().length, 'Disposal leaked container assets')
  return report
}

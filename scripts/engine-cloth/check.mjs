/* global window */
// This file is bundled into an empty local test page by test-engine-cloth.mjs.
import { Animation, AnimationGroup, NullEngine, Scene, Vector3 } from '@babylonjs/core'
import { AnimationClip, Vector3 as ThreeVector, VectorKeyframeTrack } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { loadStudioAvatar } from '../../packages/core/studio-assets/CompanionClothBabylon.mjs'
import { CompanionClothPlugin } from '../../packages/core/studio-assets/CompanionCloth.mjs'

const check = (ok, message) => {
  if (!ok) throw new Error(message)
}

async function babylon(input, fitted) {
  const engine = new NullEngine()
  const scene = new Scene(engine)
  scene.useRightHandedSystem = true
  const avatar = await loadStudioAvatar(scene, input, { autoUpdate: false })
  const { meshes, animationGroups, transformNodes } = avatar.container
  const hips = transformNodes.find((node) => node.name === 'Hips')
  const rest = hips.position.clone()
  const actions = []
  const head = meshes.find((m) => m.name === 'Wolf3D_Head')
  if (head) check(head.morphTargetManager.numTargets > 0, 'Babylon lost face shapes')
  return {
    expressions: meshes.find((m) => m.name === 'Expression')?.morphTargetManager?.numTargets,
    cloth: avatar,
    profile: avatar.profile,
    hips: () => hips.position.x - rest.x,
    vertices(name) {
      const m = meshes.find((mesh) => mesh.name === name)
      check(!m.morphTargetManager, 'Babylon retained recorded cloth shapes')
      return m.getVerticesData('position')
    },
    play(direction) {
      if (!direction) {
        avatar.play(fitted ? animationGroups.find((a) => a.name === 'Walk') : animationGroups[0])
        return
      }
      const action = new AnimationGroup(String(direction), scene)
      const track = new Animation('Move', 'position', 60, Animation.ANIMATIONTYPE_VECTOR3)
      track.setKeys([
        { frame: 0, value: rest.clone() },
        { frame: 24, value: rest.add(new Vector3(0.36 * direction, 0, 0)) }
      ])
      action.addTargetedAnimation(track, hips)
      actions.push(action)
      avatar.play(action)
    },
    frame(i) {
      avatar.current.goToFrame(i)
      avatar.update(1 / 60)
    },
    dispose() {
      avatar.dispose()
      avatar.dispose()
      check(scene.meshes.length === 0, 'Babylon avatar left meshes behind')
      for (const action of actions) action.dispose()
      scene.dispose()
      engine.dispose()
    }
  }
}

async function three(input, fitted) {
  const gltf = await new GLTFLoader().register(CompanionClothPlugin).parseAsync(input, '')
  const { scene, cloth, animations } = gltf
  const hips = scene.getObjectByName('Hips')
  const head = scene.getObjectByName('Wolf3D_Head')
  if (head) check(head.morphTargetInfluences.length > 0, 'Three lost face shapes')
  const rest = hips.position.clone()
  const mixer = cloth.createMixer()
  check(mixer === cloth.createMixer(), 'Created duplicate mixers')
  return {
    expressions: scene.getObjectByName('Expression')?.morphTargetInfluences?.length,
    cloth,
    profile: scene.userData.companionClothSolver,
    hips: () => hips.position.x - rest.x,
    vertices(name) {
      const mesh = scene.getObjectByName(name)
      check(!mesh.morphTargetInfluences?.length, 'Three retained recorded cloth shapes')
      const base = mesh.geometry.attributes.position
      if (!fitted) return base.array
      // The fitted solver renders a separate mesh after skinning. Measure its
      // offset from the animated surface so bone motion alone cannot pass.
      const proxy = scene.getObjectByName(name + '_Fabric')
      if (!proxy) return new Float32Array(base.array.length)
      const offset = proxy.geometry.attributes.position.array.slice()
      const point = new ThreeVector()
      for (let i = 0; i < base.count; i++) {
        mesh.applyBoneTransform(i, point.fromBufferAttribute(base, i))
        offset[3 * i] -= point.x
        offset[3 * i + 1] -= point.y
        offset[3 * i + 2] -= point.z
      }
      return offset
    },
    play(direction) {
      mixer.stopAllAction()
      cloth.reset()
      const clip = direction
        ? new AnimationClip(String(direction), 0.4, [
            new VectorKeyframeTrack(
              'Hips.position',
              [0, 0.4],
              [...rest.toArray(), rest.x + direction * 0.36, rest.y, rest.z]
            )
          ])
        : fitted ? animations.find((a) => a.name === 'Walk') : animations[0]
      mixer.clipAction(clip).reset().play()
    },
    frame() {
      mixer.update(1 / 60)
    },
    dispose() {
      cloth.dispose()
      cloth.dispose()
      check(!gltf.cloth, 'Controller still attached')
      check(gltf.animations !== animations, 'Original clips were not restored')
    }
  }
}

function maxMotion(panel, a, b) {
  let peak = 0
  let pins = 0
  for (let i = 0; i < panel.particleByVertex.length; i++) {
    const j = i * 3
    const distance = Math.hypot(a[j] - b[j], a[j + 1] - b[j + 1], a[j + 2] - b[j + 2])
    check(Number.isFinite(distance), 'Non-finite vertex')
    if (!panel.inverseMass[panel.particleByVertex[i]]) {
      check(distance < 0.00001, 'Fixed vertex moved')
      pins++
    }
    peak = Math.max(distance, peak)
  }
  check(pins > 0, 'Missing fixed vertices')
  return peak
}

window.verify = async (input, fitted = false) => {
  // Mutate a copy of the JSON only. Both hosts must stop before resolving links.
  const original = new DataView(input)
  const length = original.getUint32(12, true)
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(input, 20, length)))
  doc.buffers[0].uri = 'https://example.invalid/linked-buffer.bin'
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const padded = (json.byteLength + 3) & ~3
  const linked = new Uint8Array(input.byteLength - length + padded)
  linked.set(new Uint8Array(input, 0, 20))
  linked.fill(32, 20, 20 + padded)
  linked.set(json, 20)
  linked.set(new Uint8Array(input, 20 + length), 20 + padded)
  new DataView(linked.buffer).setUint32(8, linked.length, true)
  new DataView(linked.buffer).setUint32(12, padded, true)
  for (const attempt of [
    () => loadStudioAvatar(null, linked),
    () => new GLTFLoader().register(CompanionClothPlugin).parseAsync(linked.buffer, '')
  ]) {
    let rejected = false
    try {
      await attempt()
    } catch (error) {
      rejected = error.message.includes('External resources')
    }
    check(rejected, 'Linked resource was not rejected before import')
  }
  const measurements = {}
  for (const host of [babylon, three]) {
    const model = await host(input, fitted)
    const label = host === babylon ? 'Babylon' : 'Three'
    const results = (measurements[label] = {})
    const panels = model.profile.panels
    if (fitted) {
      check(doc.scenes[doc.scene ?? 0].extras.avatarWorkshop?.portrait, 'Expected a detailed Workshop human')
      check(panels.length === 1 && panels[0].node === 'Wolf3D_Outfit_Top', 'Expected a combined fitted outfit')
      check(model.expressions === 66, label + ' lost fitted facial shapes')
    } else check(panels.length >= 2, 'Expect a clothed avatar')
    for (const panel of panels) {
      const node = doc.nodes.find((node) => node.name === panel.node)
      for (const pin of node.extras?.scanPins ?? []) {
        check(panel.inverseMass[panel.particleByVertex[pin]] === 0, 'Unpinned scan border')
      }
    }
    const clips = []
    const sample = () => panels.map(({ node }) => model.vertices(node).slice())
    const rest = sample()
    model.cloth.setBreeze(0)
    for (const direction of [0, -1, 1]) {
      model.play(direction)
      for (let frame = 1; frame <= 12; frame++) model.frame(frame)
      if (direction) check(direction * model.hips() > 0.1, 'Replacement action did not move the rig')
      clips.push(sample())
    }
    model.cloth.setBreeze(100)
    model.play(1)
    for (let frame = 1; frame <= 12; frame++) model.frame(frame)
    const windy = sample()
    model.cloth.setFabric('Off')
    const off = sample()
    panels.forEach((panel, i) => {
      check(maxMotion(panel, rest[i], clips[0][i]) > 0.0001, label + ' no response on exported motion')
      check(maxMotion(panel, rest[i], off[i]) < 0.00001, 'Failed to restore rest geometry')
      check(maxMotion(panel, windy[i], clips[2][i]) > 0.0001, 'No response to wind')
      const delta = maxMotion(panel, clips[1][i], clips[2][i])
      check(delta > 0.0001, label + ' did not respond to opposite animations on ' + panel.node)
      results[panel.node] = Math.round(delta * 1000000) / 1000
    })
    model.dispose()
  }
  return measurements
}

import {
  AnimationMixer,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  CanvasTexture,
  type AnimationClip
} from 'three'
import { sparseExpressions } from '@ci-avatar/creator/fabric'
import { bakeHairMotion, updateHair } from '@ci-avatar/creator/motion'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { bindRigTakes, hipHeight } from './previewRig'
import { findTwistJoints, turnTwistJoints } from '../scene/avatar/armTwist'
import { freeModel } from '../scene/avatar/modelMemory'
import { bakeCloth, clothTest } from './bakeCloth'
import { fabrics } from './design'
import { openRig as open } from './importRig'
import { attachCloth, writeCloth } from './liveCloth'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = document.querySelector('canvas')!
const avatar = el<HTMLInputElement>('avatar'),
  motion = el<HTMLInputElement>('motion'),
  clips = el<HTMLSelectElement>('clip')
const breeze = el<HTMLInputElement>('breeze'),
  fabric = el<HTMLSelectElement>('fabric')
const controls = el<HTMLFieldSetElement>('controls'),
  status = el('status')
const pause = el('pause'),
  badge = el('badge')
const scene = new Scene(),
  camera = new PerspectiveCamera(29, 1, 0.04, 60)
const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
const orbit = new OrbitControls(camera, canvas)
orbit.enablePan = false
orbit.minDistance = 0.6
orbit.maxDistance = 10
orbit.maxPolarAngle = Math.PI * 0.56
const key = new DirectionalLight(0xfff2de, 2.45),
  rim = new DirectionalLight(0xb1fff3, 2.8)
key.position.set(2, 3, 4)
rim.position.set(-2, 2, -2)
scene.add(key, rim, new HemisphereLight(0xfffffe, 0xd1d2ee, 1.65))
const shadowMap = document.createElement('canvas')
shadowMap.width = shadowMap.height = 128
const ctx = shadowMap.getContext('2d')!
const radial = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
radial.addColorStop(0, '#001017ac')
radial.addColorStop(1, '#00101700')
ctx.fillStyle = radial
ctx.fillRect(0, 0, 128, 128)
const shadow = new Mesh(
  new PlaneGeometry(1.45, 0.94),
  new MeshBasicMaterial({ map: new CanvasTexture(shadowMap), transparent: true, depthWrite: false })
)
shadow.rotation.x = -Math.PI / 2
const focus = new Vector3(0, 0.96, 0),
  offset = new Vector3()
function resetView() {
  camera.position.copy(focus).add(offset.set(0, 0.18, Math.max(5.1, 2.9 / camera.aspect)))
  orbit.target.copy(focus)
  orbit.update()
}
el('reset').onclick = resetView
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = canvas
  if (!w || !h) return
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  resetView()
}).observe(canvas)
resetView()

// Reopen a private copy so recording never changes the displayed pose,
// accumulated cloth state, or a subsequent take.
async function record(source: File, clip: AnimationClip, settings: ReturnType<typeof attachCloth>['settings']) {
  if (!Number.isFinite(clip.duration) || clip.duration <= 0 || clip.duration > 60)
    throw new Error('Choose an animation up to 60 seconds to record.')
  const file = await open(source)
  const output = new Scene()
  try {
    const fresh = attachCloth(file.scene)
    output.userData = file.scene.userData
    output.add(...file.scene.children.slice())
    if (output.userData.companionClothSolver) output.userData.companionCloth = { version: 1, ...settings }
    else writeCloth(output, settings)
    const baked = await bakeCloth(output, settings, fresh.liveClip(clip), (fraction) => {
      status.textContent = 'Recording cloth · ' + Math.round(fraction * 100) + '%'
    })
    status.textContent = 'Packing GLB…'
    const exporter = new GLTFExporter()
    if (output.userData.avatarWorkshop?.portrait) sparseExpressions(exporter)
    const copyright = file.asset.copyright
    if (copyright)
      exporter.register((writer) => ({
        beforeParse() {
          const { asset } = (writer as unknown as { json: { asset: Record<string, unknown> } }).json
          asset.copyright = copyright
        }
      }))
    const bytes = await exporter.parseAsync(output, {
      binary: true,
      trs: true,
      animations: [bakeHairMotion(output, baked, (settings.breeze ?? 0) / 5)],
      maxTextureSize: 2048
    })
    if (!(bytes instanceof ArrayBuffer)) throw new Error('Could not export GLB.')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }))
    link.download = 'studio-performance.glb'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  } finally {
    freeModel(output)
    freeModel(file.scene)
  }
}

function setup(file: GLTF, source: File) {
  const root = file.scene
  const cloth = attachCloth(root)
  const hips = root.getObjectByName('Hips')!
  const twists = findTwistJoints(root)
  const mixer = new AnimationMixer(root)
  const guides = !!root.getObjectByName('HairGuide0_0')
  mixer.addEventListener('loop', () => {
    cloth.reset()
    if (guides) updateHair(root, mixer.time, true)
  })
  const height = hipHeight(root)
  const original = file.animations.map((clip) => cloth.liveClip(clip))
  original.push(clothTest(root))
  let list = original,
    activeTwists = twists
  const stop = () => {
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    cloth.reset()
    turnTwistJoints(twists)
  }
  function play() {
    stop()
    const clip = list[clips.selectedIndex]
    activeTwists = twists.filter(({ joint }) => !clip.tracks.some((track) => track.name === joint.name + '.quaternion'))
    mixer.clipAction(clip).play()
    if (guides) {
      mixer.update(0)
      updateHair(root, mixer.time, true)
    }
    paused = false
    pause.textContent = 'Pause'
    status.textContent = 'Playing ' + clips.selectedOptions[0].text
    status.removeAttribute('data-error')
  }
  function select(extra: AnimationClip[] = []) {
    list = [...original, ...extra]
    clips.replaceChildren(
      ...list.map(
        (clip, i) =>
          new Option((i >= original.length ? 'Imported · ' : '') + (clip.name || 'Take ' + (i + 1)), String(i))
      )
    )
    clips.selectedIndex = extra.length ? original.length : 0
    play()
  }
  return {
    cloth,
    play,
    record: () => record(source, list[clips.selectedIndex], cloth.settings),
    start() {
      scene.add(root, shadow)
      fabric.value = cloth.fabric
      breeze.value = String(cloth.breeze)
      el('empty').hidden = true
      motion.value = ''
      select()
      resetView()
    },
    load(other: GLTF) {
      const was = clips.selectedIndex
      stop()
      try {
        select(bindRigTakes(other, root))
      } catch (e) {
        clips.selectedIndex = was
        play()
        throw e
      }
    },
    step(dt: number) {
      if (dt > 0) {
        mixer.update(dt)
        turnTwistJoints(activeTwists)
        if (guides) updateHair(root, mixer.time, false, cloth.breeze / 5)
        cloth.update(dt)
      }
      hips.getWorldPosition(focus)
      shadow.position.set(focus.x, 0, focus.z)
      focus.y = height * 1.075
      camera.position.add(offset.subVectors(focus, orbit.target))
      orbit.target.copy(focus)
    },
    dispose() {
      stop()
      root.removeFromParent()
      freeModel(root)
    }
  }
}

let actor: ReturnType<typeof setup> | undefined
let paused = false
function labels() {
  badge.textContent = actor?.cloth.fabric === 'Off' ? 'Cloth off' : 'Live · ' + fabric.value
  el('percent').textContent = breeze.value + '%'
  breeze.disabled = fabric.value === 'Off'
}
for (const name of fabrics) fabric.add(new Option(name, name))
fabric.onchange = () => {
  actor?.cloth.setFabric(fabric.value as (typeof fabrics)[number])
  labels()
}
breeze.oninput = () => {
  actor?.cloth.setBreeze(Number(breeze.value))
  labels()
}
clips.onchange = () => actor?.play()
pause.onclick = () => {
  paused = !paused
  pause.textContent = paused ? 'Play' : 'Pause'
}
for (const input of [avatar, motion]) {
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    avatar.disabled = controls.disabled = true
    status.textContent = 'Opening local file…'
    status.removeAttribute('data-error')
    let data: GLTF | undefined
    try {
      data = await open(file)
      if (input === avatar) {
        const next = setup(data, file)
        data = undefined
        actor?.dispose()
        actor = next
        actor.start()
        labels()
      } else actor?.load(data)
    } catch (e) {
      input.value = ''
      status.textContent = e instanceof Error ? e.message : 'Could not load this GLB.'
      status.setAttribute('data-error', '')
    } finally {
      if (data) freeModel(data.scene)
      avatar.disabled = false
      controls.disabled = !actor
    }
  }
}
el('save').onclick = async () => {
  if (!actor) return
  avatar.disabled = controls.disabled = true
  status.textContent = 'Preparing recording…'
  status.removeAttribute('data-error')
  const wasPaused = paused
  paused = true
  try {
    await actor.record()
    status.textContent = 'Saved current performance.'
  } catch (e) {
    status.textContent = e instanceof Error ? e.message : 'Could not record animation.'
    status.setAttribute('data-error', '')
  } finally {
    paused = wasPaused
    avatar.disabled = controls.disabled = false
  }
}
let previous = 0
renderer.setAnimationLoop((t) => {
  const dt = Math.min(1 / 15, (t - previous) / 1000)
  previous = t
  if (!actor) return
  actor.step(paused ? 0 : dt)
  orbit.update()
  renderer.render(scene, camera)
})

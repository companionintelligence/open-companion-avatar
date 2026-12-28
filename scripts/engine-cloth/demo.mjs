/* global document, window, ResizeObserver */
import {
  AnimationClip,
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  LoadingManager,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Vector3,
  WebGLRenderer
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CompanionClothPlugin } from '../../packages/core/studio-assets/CompanionCloth.mjs'

import { demo } from './controls.mjs'

const canvas = document.getElementById('view')
const scene = new Scene()
const camera = new PerspectiveCamera(30, 1, 0.02, 50)
const center = new Vector3(0, 0.96, 0)
const offset = new Vector3()
let current,
  renderer,
  orbit,
  paused = false

function stage() {
  renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(1.65, window.devicePixelRatio))
  orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  orbit.minDistance = 1.1
  orbit.maxDistance = 6.8
  orbit.minPolarAngle = 0.55
  orbit.maxPolarAngle = 1.9
  scene.add(new HemisphereLight(0xf2f7ff, 0xa9b9ca, 2.25))
  for (const [x, z, color, power] of [
    [2, 3, 0xfff0df, 2.85],
    [-2, -3, 0xcde6ff, 2.9]
  ]) {
    const light = new DirectionalLight(new Color(color), power)
    light.position.set(x, 3, z)
    scene.add(light)
  }
  const pad = document.createElement('canvas')
  pad.width = pad.height = 128
  const context = pad.getContext('2d')
  const shade = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  shade.addColorStop(0, '#03080eaa')
  shade.addColorStop(1, '#03080e00')
  context.fillStyle = shade
  context.fillRect(0, 0, 128, 128)
  const shadow = new Mesh(
    new PlaneGeometry(1.65, 1.26),
    new MeshBasicMaterial({
      transparent: true,
      map: new CanvasTexture(pad),
      depthWrite: false
    })
  )
  shadow.rotation.x = -Math.PI / 2
  scene.add(shadow)
  const observer = new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    camera.updateProjectionMatrix()
  })
  observer.observe(canvas)
  let last = 0
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(1 / 15, (now - last) / 1000)
    last = now
    if (!current) return
    if (!paused) current.mixer.update(dt)
    current.hips.getWorldPosition(center)
    shadow.position.set(center.x, 0.002, center.z)
    center.y = 0.96
    camera.position.add(offset.subVectors(center, orbit.target))
    orbit.target.copy(center)
    orbit.update()
    renderer.render(scene, camera)
  })
}

function view(back) {
  camera.position.copy(center).add(new Vector3(back ? 1.7 : 0.5, 0.25, back ? -4.25 : 4.55))
  orbit.target.copy(center)
  orbit.update()
}

// The GLB contains neither of these tracks. Rotation is applied around the
// avatar's bind-space hips. Reversing the pivot changes the cape's inertia.
function pivot(hips, sign) {
  const times = []
  const values = []
  const up = new Vector3(0, 1, 0)
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * Math.PI * 2
    const yaw = sign * (t - Math.sin(t))
    times.push(i / 32)
    values.push(...new Quaternion().setFromAxisAngle(up, yaw).multiply(hips.quaternion).toArray())
  }
  return new AnimationClip(sign > 0 ? 'Turn left' : 'Turn right', 3, [
    new QuaternionKeyframeTrack(hips.name + '.quaternion', times, values)
  ])
}

function release({ gltf }) {
  gltf.cloth.dispose()
  gltf.scene.removeFromParent()
  const resources = new Set()
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return
    resources.add(node.geometry)
    if (node.skeleton) resources.add(node.skeleton)
    for (const material of [node.material].flat()) {
      resources.add(material)
      for (const texture of Object.values(material)) if (texture?.isTexture) resources.add(texture)
    }
  })
  for (const item of resources) {
    if (item.isTexture) item.image?.close?.()
    item.dispose()
  }
}

async function load(bytes) {
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw new Error('External resources are disabled.')
    return url
  })
  const loader = new GLTFLoader(manager).register(CompanionClothPlugin)
  const gltf = await loader.parseAsync(bytes, '')
  const hips = gltf.scene.getObjectByName('Hips')
  const clips = [...gltf.animations, pivot(hips, 1), pivot(hips, -1), null]
  if (current) release(current)
  const mixer = gltf.cloth.createMixer()
  current = { gltf, hips, mixer }
  scene.add(gltf.scene)
  return {
    cloth: gltf.cloth,
    clips,
    play(clip) {
      mixer.stopAllAction()
      gltf.cloth.reset()
      if (clip) mixer.clipAction(clip).reset().play()
      mixer.update(0)
      paused = false
    },
    pause(value) {
      paused = value
    }
  }
}

demo({ stage, view, load })

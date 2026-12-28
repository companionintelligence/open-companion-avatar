import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { loadBody, type Line } from '../live/stage.mjs'
import { performer } from '../live/performance.mjs'
import { immersiveCard } from './immersive'
import { lounge, contact } from './room'
import { clamp, ease, position, total } from './story'

export async function stage(view: HTMLElement) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(1.65, devicePixelRatio))
  view.append(renderer.domElement)
  const scene = new T.Scene()
  scene.background = new T.Color(0x374e4f)
  const camera = new T.PerspectiveCamera(36, 1, 0.03, 60)
  const origin = new T.Group()
  scene.add(origin)
  origin.add(camera)
  const card = immersiveCard()
  origin.add(card.panel)
  let tapeClock = 0,
    lastTick = 0,
    rolling = true
  const [body, room, studio] = await Promise.all([
    loadBody(scene, 'F07', true),
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/assets/environments/machine-room-02.glb'),
    new HDRLoader().loadAsync('/assets/environments/studio_small_03_1k.hdr')
  ])
  const model = new T.Group()
  const { group, trail } = lounge()
  const shadow = contact(0.93, 0.63)
  scene.add(group, room.scene, model, shadow)
  model.add(body.a)
  const reels: T.Mesh[] = []
  room.scene.traverse((item) => {
    if (!(item instanceof T.Mesh)) return
    if (item.name.startsWith('Reel')) reels.push(item)
    if (item.name === 'Lamps') item.visible = false
    item.material.toneMapped = false
    if (item.material.map) item.material.map.anisotropy = 4
  })
  studio.mapping = T.EquirectangularReflectionMapping
  scene.environment = studio
  scene.environmentIntensity = 0.34
  const light = (color: number, intensity: number, x: number, y: number, z: number) => {
    const bulb = new T.DirectionalLight(color, intensity)
    bulb.position.set(x, y, z)
    scene.add(bulb)
  }
  light(0xffeddc, 1.96, -3, 4, 4)
  light(0xb6ddf7, 0.63, 4, 2, 1)
  light(0xffedcb, 2.2, 1, 2, -2)
  scene.add(new T.HemisphereLight(0xfff5ef, 0xffd7ca, 1.18))
  const act = performer(body, { id: 'supper' })
  const faces: number[][] = []
  body.a.traverse((o) => {
    if (o instanceof T.Mesh && o.morphTargetInfluences?.length === 67) faces.push(o.morphTargetInfluences)
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const point = (name: string, child: string, goal: T.Vector3, weight: number) => {
    const bone = body.a.getObjectByName('Bip01_' + name)!
    const origin = body.at(name)
    const local = bone.parent!.getWorldQuaternion(new T.Quaternion()).invert()
    const direction = (p: T.Vector3) => p.sub(origin).applyQuaternion(local).normalize()
    const q = new T.Quaternion().setFromUnitVectors(direction(body.at(child)), direction(goal))
    bone.quaternion.premultiply(new T.Quaternion().slerp(q, weight))
    bone.updateMatrixWorld(true)
  }
  let w = 0,
    h = 0
  const draw = (
    i: number,
    t: number,
    duration: number,
    listen: boolean,
    line: Line | undefined,
    clock: number,
    anim: number
  ) => {
    if (!renderer.xr.isPresenting && (w !== view.clientWidth || h !== view.clientHeight)) {
      w = view.clientWidth
      h = view.clientHeight
      renderer.setSize(w, h, false)
      camera.aspect = w / h
    }
    const narrow = camera.aspect < 1.16
    const bay = i >= 2
    group.visible = !bay
    room.scene.visible = bay
    const walk = i === 1
    const turn = ease((t - 0.18) / 0.6)
    const stride = clamp((t - 0.45) / 4.35)
    const finish = ease((t - 4.48) / 0.91)
    const weight = walk ? turn * (1 - finish) : 0
    const distance = total * stride
    const [px, pz] = position(walk ? distance : 0)
    const [x, z] = bay ? [-0.68, -3.46] : [px, pz]
    const [xa, za] = position(distance - 0.21),
      [xb, zb] = position(distance + 0.21)
    const gesture = i === 2 ? ease((t - 0.53) / 0.85) * (1 - ease((t - 3.1) / 0.8)) : 0
    trail.visible = walk && !reduced
    if (trail.visible) trail.children.forEach((dot, j) => (dot.visible = j >= stride * (trail.children.length - 1)))
    if (rolling) tapeClock += Math.max(0, anim - lastTick)
    lastTick = anim
    for (const [j, reel] of reels.entries())
      reel.rotation.z = reduced ? 0 : tapeClock * (3 + (j % 3) / 2) + Math.sin(tapeClock * 1.7)
    model.position.set(x, 0, z)
    model.rotation.y = weight * Math.atan2(xb - xa, zb - za) + gesture * 0.56
    model.updateMatrixWorld(true)
    act(anim, -gesture * 0.03 - weight * 0.24, line, clock, listen, { weight, distance })
    if (!line && !walk) {
      const lift = (listen ? 0.13 : 0.18) * (1 - gesture * 0.65)
      for (const face of faces) {
        face[58] += lift
        face[59] += lift
        face[21] += lift * 0.37
        face[22] += lift * 0.37
      }
    }
    model.position.y = 0.032 - Math.min(body.at('L_Toe0').y, body.at('R_Toe0').y)
    shadow.position.set(x, 0.019, z)
    if (gesture > 0) {
      point('L_UpperArm', 'L_Forearm', new T.Vector3(x + 0.78, 1.04, z - 0.19), gesture)
      point('L_Forearm', 'L_Hand', new T.Vector3(0.535, 1.29, -4.4), gesture * 0.93)
    }
    card.panel.visible = renderer.xr.isPresenting
    if (renderer.xr.isPresenting) {
      origin.position.set(0, 0, bay ? -1.35 : 2.76)
      const side = walk ? -1 : 1
      card.panel.position.set(side * 0.83, walk ? 2.06 : 1.47, -2.05)
      card.panel.rotation.y = -side * 0.31
      renderer.render(scene, camera)
      return
    }
    origin.position.set(0, 0, 0)
    const progress = reduced ? 0.5 : ease(t / duration)
    const full = walk ? 1 - ease((t - 5.25) / 2.4) : 0
    const pan = i === 2 ? 1 - ease((t - 3.65) / 2.7) : 0
    // Leave room for June’s full stride and pointing hand above the
    // portrait captions. Widen only the two action shots.
    const portrait = clamp((1 - camera.aspect) * 2)
    const range =
      i === 0
        ? 1.91 - 0.3 * progress
        : i === 3
          ? 1.63 - 0.09 * progress
          : 1.88 + full * (2.18 + portrait * 1.62) + pan * (1.03 + portrait * 1.06)
    const center = 1.42 - (0.57 + portrait * 0.22) * full - 0.18 * pan
    const offset = narrow ? 0.03 + pan * portrait * 0.15 : Math.min(1.28, range * camera.aspect * 0.118)
    camera.position.set(x + 0.12 + pan * 0.38, 1.53 + full * 0.22 + pan * 0.09, z + range)
    camera.lookAt(x + offset + pan * 0.09, center + (narrow ? 0.09 : 0), z)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }

  return Object.assign(draw, {
    renderer,
    repaint: card.repaint,
    setDrive(playing: boolean) {
      rolling = playing
    }
  })
}

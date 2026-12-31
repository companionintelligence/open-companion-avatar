/* global document, window */
import {
  Engine,
  Scene,
  Color3,
  Color4,
  Vector3,
  Quaternion,
  HemisphericLight,
  DirectionalLight,
  ArcRotateCamera,
  Animation,
  AnimationGroup
} from '@babylonjs/core'
import { loadStudioAvatar } from '../../packages/core/studio-assets/CompanionClothBabylon.mjs'

import { demo } from './controls.mjs'

const canvas = document.getElementById('view')
let scene, camera, avatar

function stage() {
  const engine = new Engine(canvas, true, { alpha: true })
  scene = new Scene(engine)
  scene.useRightHandedSystem = true
  scene.clearColor = new Color4(0, 0, 0, 0)
  camera = new ArcRotateCamera('Orbit', 0, 1.4, 4.55, new Vector3(0, 0.96, 0), scene)
  camera.minZ = 0.03
  camera.fov = Math.PI / 6
  camera.lowerRadiusLimit = 1.1
  camera.upperRadiusLimit = 6.8
  camera.lowerBetaLimit = 0.55
  camera.upperBetaLimit = 1.9
  camera.wheelDeltaPercentage = 0.025
  camera.panningSensibility = 0
  camera.attachControl(canvas, false)
  const fill = new HemisphericLight('Fill', Vector3.Up(), scene)
  fill.groundColor = new Color3(0.68, 0.78, 0.86)
  fill.intensity = 1.7
  for (const [x, z, color, power] of [
    [2, 3, '#fff0df', 2.45],
    [-2, -3, '#cde6ff', 2.25]
  ]) {
    const light = new DirectionalLight('Key', new Vector3(-x, -3, -z).normalize(), scene)
    light.diffuse = Color3.FromHexString(color)
    light.intensity = power
  }
  window.addEventListener('resize', () => engine.resize())
  engine.runRenderLoop(() => {
    if (avatar) {
      const center = avatar.hips.getAbsolutePosition()
      camera.target.set(center.x, 0.96, center.z)
      scene.render()
    }
  })
}

function view(back) {
  const target = camera.target
  camera.setPosition(new Vector3(target.x + (back ? 1.7 : 0.5), 1.21, target.z + (back ? -4.25 : 4.55)))
}

function pivot(hips, sign) {
  const group = new AnimationGroup(sign > 0 ? 'Turn left' : 'Turn right', scene)
  const turn = new Animation('Pivot', 'rotationQuaternion', 32, Animation.ANIMATIONTYPE_QUATERNION)
  const keys = []
  for (let frame = 0; frame <= 96; frame++) {
    const phase = (frame / 96) * Math.PI * 2
    const angle = sign * (phase - Math.sin(phase))
    keys.push({ frame, value: Quaternion.RotationAxis(Vector3.Up(), angle).multiply(hips.rotationQuaternion) })
  }
  turn.setKeys(keys)
  group.addTargetedAnimation(turn, hips)
  return group
}

async function load(bytes) {
  const next = await loadStudioAvatar(scene, bytes, { autoplay: false })
  const hips = next.container.transformNodes.find((node) => node.name === 'Hips')
  const own = [pivot(hips, 1), pivot(hips, -1)]
  if (avatar) {
    avatar.cloth.dispose()
    for (const group of avatar.own) group.dispose()
  }
  avatar = { cloth: next, own, hips }
  return {
    cloth: next,
    clips: [...next.container.animationGroups, ...own, null],
    play: next.play,
    pause(value) {
      if (value) next.current?.pause()
      else next.current?.play(true)
    }
  }
}

demo({ stage, view, load })

/* global document, ResizeObserver, window */
import { Application, BLEND_NORMAL, Color, Entity, Quat, StandardMaterial, Texture, Vec3 } from 'playcanvas'
import { jointTrack, loadStudioAvatar } from '../../packages/core/studio-assets/CompanionClothPlayCanvas.mjs'
import { demo } from '../engine-cloth/controls.mjs'

const canvas = document.querySelector('canvas')
let app, avatar, hips
let distance = 4.55,
  yaw = 0,
  elevation = 0.08

function view(back) {
  yaw = back ? Math.PI - 0.39 : 0.12
  distance = 4.55
  elevation = 0.08
}

function shadow() {
  const pad = document.createElement('canvas')
  pad.width = pad.height = 128
  const ctx = pad.getContext('2d')
  const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  shade.addColorStop(0, '#060d18b8')
  shade.addColorStop(1, '#060d1800')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 128, 128)
  const map = new Texture(app.graphicsDevice, { width: 128, height: 128 })
  map.setSource(pad)
  const material = new StandardMaterial()
  material.useLighting = false
  material.diffuse = new Color(0.015, 0.03, 0.06)
  material.opacityMap = map
  material.opacityMapChannel = 'a'
  material.depthWrite = false
  material.blendType = BLEND_NORMAL
  material.update()
  const floor = new Entity('Contact', app)
  floor.addComponent('render', { type: 'plane', material })
  floor.setLocalScale(1.65, 1, 1.26)
  app.root.addChild(floor)
  return floor
}

function stage() {
  app = new Application(canvas, { graphicsDeviceOptions: { alpha: true, antialias: true }, devtools: false })
  app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio, 1.6)
  const resize = () => app.graphicsDevice.resizeCanvas(canvas.clientWidth, canvas.clientHeight)
  resize()
  new ResizeObserver(resize).observe(canvas)
  const camera = new Entity('Orbit', app)
  camera.addComponent('camera', { fov: 30, nearClip: 0.025, farClip: 60, clearColor: new Color(0, 0, 0, 0) })
  app.root.addChild(camera)
  app.scene.ambientLight = new Color(0.8, 0.84, 0.91)
  for (const [angle, color, intensity] of [
    [27, new Color(1, 0.96, 0.91), 1.58],
    [-142, new Color(0.77, 0.89, 1), 1.3],
    [105, new Color(0.93, 0.95, 1), 0.55]
  ]) {
    const lamp = new Entity('Studio light', app)
    lamp.addComponent('light', { type: 'directional', color, intensity })
    lamp.setEulerAngles(49, angle, 0)
    app.root.addChild(lamp)
  }
  const floor = shadow()
  const center = new Vec3(0, 0.96, 0)
  app.on('prerender', () => {
    if (hips) {
      const position = hips.getPosition()
      center.set(position.x, 0.96, position.z)
      floor.setPosition(center.x, 0.003, center.z)
    }
    const radius = Math.cos(elevation) * distance
    camera.setPosition(
      center.x + Math.sin(yaw) * radius,
      center.y + distance * Math.sin(elevation),
      center.z + Math.cos(yaw) * radius
    )
    camera.lookAt(center)
  })
  let start
  canvas.onpointerdown = (event) => {
    canvas.setPointerCapture(event.pointerId)
    start = event
  }
  canvas.onpointermove = (event) => {
    if (!start || !canvas.hasPointerCapture(event.pointerId)) return
    yaw -= (event.clientX - start.clientX) * 0.012
    elevation = Math.max(-0.27, Math.min(1.05, elevation + (event.clientY - start.clientY) * 0.007))
    start = event
  }
  canvas.onlostpointercapture = () => {
    start = null
  }
  canvas.onwheel = (event) => {
    event.preventDefault()
    distance = Math.min(6.8, Math.max(1.1, distance + event.deltaY * 0.004))
  }
  app.start()
}

function pivot(root, sign) {
  const times = [],
    values = []
  const start = root.findByName('Hips').getLocalRotation()
  for (let frame = 0; frame <= 96; frame++) {
    const phase = (frame * Math.PI) / 48
    const degrees = (sign * (phase - Math.sin(phase)) * 180) / Math.PI
    const turn = new Quat().setFromAxisAngle(Vec3.UP, degrees).mul(start)
    times.push(frame / 24)
    values.push(turn.x, turn.y, turn.z, turn.w)
  }
  return jointTrack(root, sign > 0 ? 'Turn left' : 'Turn right', 'Hips', 'localRotation', times, values)
}

async function load(bytes) {
  const next = await loadStudioAvatar(app, bytes, { autoplay: false })
  const turns = [pivot(next.root, 1), pivot(next.root, -1)]
  avatar?.dispose()
  avatar = next
  hips = avatar.root.findByName('Hips')
  return {
    cloth: avatar,
    clips: [...avatar.tracks, ...turns, null],
    play: avatar.play,
    pause(value) {
      if (value) avatar.current?.pause()
      else avatar.current?.resume()
    }
  }
}

demo({ stage, view, load })

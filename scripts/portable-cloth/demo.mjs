/* global document, window, ResizeObserver, requestAnimationFrame */
import { createCloth, createPose, readStudioGLB } from '../../packages/core/studio-assets/CompanionClothPortable.mjs'
import { createRenderer } from './renderer.mjs'
import { demo } from '../engine-cloth/controls.mjs'

const canvas = document.querySelector('canvas')
const camera = {}
let gl, current

function view(back) {
  camera.distance = 4.55
  camera.yaw = back ? Math.PI - 0.39 : 0.12
  camera.elevation = 0.08
}

function stage() {
  gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!gl) throw new Error('Enable hardware acceleration or try another local browser.')
  function resize() {
    const ratio = Math.min(window.devicePixelRatio, 1.65)
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio))
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio))
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  view(false)
  let start
  canvas.onpointerdown = (event) => {
    canvas.setPointerCapture(event.pointerId)
    start = event
  }
  canvas.onpointermove = (event) => {
    if (!start || !canvas.hasPointerCapture(event.pointerId)) return
    camera.yaw -= (event.clientX - start.clientX) * 0.012
    camera.elevation = Math.max(-0.27, Math.min(1.05, camera.elevation + (event.clientY - start.clientY) * 0.007))
    start = event
  }
  canvas.onlostpointercapture = () => {
    start = null
  }
  canvas.onwheel = (event) => {
    event.preventDefault()
    camera.distance = Math.min(6.8, Math.max(1.1, camera.distance + event.deltaY * 0.004))
  }
  let previous = 0
  function frame(now) {
    if (current) {
      try {
        current.advance(Math.min(1 / 15, (now - previous) / 1000))
      } catch (error) {
        // A bad animation key must not kill the render loop or prevent
        // opening a different local avatar.
        document.getElementById('status').textContent = error.message
        current.dispose()
        current = null
        document.querySelector('fieldset').disabled = true
      }
    }
    previous = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

// These local rotation clips are authored after import. Their key values
// compose a yaw with the bone's own bind orientation in glTF XYZW order.
function movement(model, name, joint, duration, angle) {
  const node = model.nodeIndex.get(joint)
  const [x, y, z, w] = model.document.nodes[node].rotation ?? [0, 0, 0, 1]
  const times = [],
    values = []
  for (let i = 0; i <= 96; i++) {
    const fraction = i / 96
    const half = 0.5 * angle(fraction * 2 * Math.PI)
    const c = Math.cos(half),
      s = Math.sin(half)
    times.push(duration * fraction)
    values.push(c * x + s * z, c * y + s * w, c * z - s * x, c * w - s * y)
  }
  return { name, duration, channels: [{ node, path: 'rotation', times, values }] }
}

async function load(bytes) {
  const model = readStudioGLB(bytes)
  const pose = createPose(model)
  const cloth = createCloth(model)
  const clips = [
    ...model.clips,
    movement(model, 'Shoulder twist', 'Spine2', 2.8, (t) => 0.52 * Math.sin(t)),
    movement(model, 'Turn left', 'Hips', 4, (t) => t - Math.sin(t)),
    movement(model, 'Turn right', 'Hips', 4, (t) => Math.sin(t) - t),
    null
  ]
  for (const clip of clips) pose.sample(clip, 0)
  const renderer = await createRenderer(gl, model, cloth)
  current?.dispose()
  let clip,
    time = 0,
    paused = false
  function advance(dt) {
    if (!paused) time += dt
    if (clip?.duration && time >= clip.duration) {
      time %= clip.duration
      cloth.reset()
    }
    const world = pose.sample(clip, time)
    cloth.update(dt, world)
    renderer.draw(world, camera, pose.morphs)
  }
  current = { advance, dispose: renderer.dispose }
  return {
    cloth,
    clips,
    play(next) {
      clip = next
      time = 0
      paused = false
      cloth.reset()
      advance(0)
    },
    pause(value) {
      paused = value
    }
  }
}

demo({ stage, view, load })

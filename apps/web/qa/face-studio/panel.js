import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import {
  ARKIT_52,
  regionOf,
  juneExpression,
  FaceCompositor,
  DEFAULT_FACE_LAYERS,
  FaceFrameReceiver,
  FaceTrackPlayer,
  MorphTargetFaceRig
} from '@ci-avatar/engine/face'

const byId = (id) => document.getElementById(id)
const pose = (sample, weights) => ({ schema: 'ci.face.v1', generation: 1, sample, state: 'pose', weights })
const stop = { ...pose(48000, {}), state: 'stop' }
const region = byId('group')
const nav = [...document.querySelectorAll('[data-preset]')]
const scrub = byId('progress')
const phrase = byId('phrase')
const status = (text) => {
  byId('state').textContent = text
}
const label = (key) =>
  key.replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase()).replace(/^./, (c) => c.toUpperCase())

async function setup() {
  const source = byId('asset')
  const glb = Uint8Array.from(atob(source.textContent), (c) => c.charCodeAt(0))
  source.remove()
  const { scene: body } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb.buffer, '')
  const meshes = []
  body.traverse((node) => {
    if (node.isMesh) node.frustumCulled = false
    if (node.morphTargetDictionary) meshes.push(node)
  })
  const rig = new MorphTargetFaceRig(meshes)
  const compositor = new FaceCompositor(DEFAULT_FACE_LAYERS)
  if (!ARKIT_52.every((name) => rig.has(name))) throw Error('Incomplete face')
  const scene = new T.Scene()
  scene.add(body, new T.HemisphereLight(0xfff9eb, 0xdad9ff, 1.63))
  for (const [x, y, z, t, power] of [
    [3, 3.4, 4, 0xffe5cb, 2.35],
    [-3, 2, -1, 0x8ce4ff, 3.7],
    [-2, 1, 3, 0xe6fcff, 0.62]
  ]) {
    const light = new T.DirectionalLight(t, power)
    light.position.set(x, y, z)
    scene.add(light)
  }

  const target = byId('photo')
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  const canvas = renderer.domElement
  target.prepend(canvas)
  const camera = new T.PerspectiveCamera(20, 1, 0.01, 20)
  let yaw = 0
  function view(angle) {
    yaw = Math.min(75, Math.max(-75, angle))
    const radians = (yaw * Math.PI) / 180
    const radius = 1.1 / Math.min(1, camera.aspect * 1.24)
    camera.position.set(Math.sin(radians) * radius, 1.6, Math.cos(radians) * radius)
    camera.lookAt(0, 1.575, 0)
    renderer.render(scene, camera)
  }
  new ResizeObserver(() => {
    const width = target.clientWidth,
      height = target.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height)
    view(yaw)
  }).observe(target)
  let start
  canvas.onpointerdown = (e) => {
    start = { x: e.clientX, angle: yaw }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) view(start.angle - (e.clientX - start.x) * 0.28)
  }
  for (const btn of document.querySelectorAll('[data-angle]'))
    btn.onclick = () => view(Number(btn.dataset.angle))
  const controls = new Map()
  let track, receiver, player, frames, sample, startTime, raf, lastShown, lastPose
  const show = (weights) => {
    lastPose = weights
    for (const [name, c] of controls) {
      const value = weights[name] ?? 0
      c.input.value = Math.round(value * 100)
      c.out.textContent = Math.round(value * 100) + '%'
    }
    compositor.begin()
    receiver.publish(compositor)
    compositor.applyTo(rig, 1 / 60)
    renderer.render(scene, camera)
  }
  function pause() {
    cancelAnimationFrame(raf)
    startTime = undefined
    byId('play').textContent = 'Play'
  }
  function seek(next) {
    const limit = Number(scrub.max)
    const t = Math.min(limit, Math.max(0, Math.floor(next)))
    if (!player || t < sample) {
      receiver = new FaceFrameReceiver()
      player = new FaceTrackPlayer(frames, receiver)
      lastShown = undefined
    }
    sample = t
    scrub.value = sample
    player.advance(frames[0].generation, sample)
    if (receiver.weights !== lastShown) {
      show(receiver.weights)
      lastShown = receiver.weights
    }
    byId('position').textContent = (sample / 24000).toFixed(2) + ' / ' + (limit / 24000).toFixed(2) + ' s'
  }
  function select(index, at = 0) {
    pause()
    const gen = Number(phrase.options[index].value)
    frames = track.filter((frame) => frame.generation === gen)
    player = undefined
    scrub.max = frames.at(-1).sample
    seek(at)
  }
  function load(input, name, at = 0) {
    // Validate every generation before replacing the current selection.
    new FaceTrackPlayer(input, new FaceFrameReceiver())
    const ends = new Map()
    for (const frame of input) ends.set(frame.generation, frame.state)
    if ([...ends.values()].some((state) => state !== 'stop')) throw Error('Missing final stop')
    phrase.replaceChildren()
    for (const gen of ends.keys()) phrase.add(new Option('Phrase ' + gen, String(gen)))
    phrase.hidden = ends.size < 2
    track = input
    select(0, at)
    byId('tag').textContent = 'June   /   ' + name
    for (const btn of nav) btn.setAttribute('aria-pressed', String(btn.textContent === name))
  }
  function manual(weights) {
    const clean = Object.fromEntries(Object.entries(weights).filter(([, v]) => v > 0))
    load([pose(0, clean), stop], Object.keys(clean).length ? 'Custom pose' : 'Neutral')
    status('A custom pose holds for two seconds. Export saves the pose and its release.')
  }
  function preset(btn) {
    const points = []
    for (let i = 0; i < 60; i++) {
      const weights = juneExpression({
        text: '',
        intent: btn.dataset.preset,
        duration: 2,
        elapsed: i / 30,
        accent: 0.75
      })
      points.push(pose(i * 800, weights))
    }
    load([...points, stop], btn.textContent, 16800)
    status('Preview a two-second expression. Editing a slider creates a new pose from this frame.')
  }
  // Lead with the controls that move in the speech presets.
  const order = ['brows', 'cheeks', 'eyelids', 'gaze', 'jaw', 'lips', 'tongue', 'nose']
  const groups = new Set()
  for (const key of [...ARKIT_52].sort((a, b) => order.indexOf(regionOf(a)) - order.indexOf(regionOf(b)))) {
    const group = regionOf(key)
    if (!groups.has(group)) {
      groups.add(group)
      region.add(new Option(label(group), group))
    }
    const row = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'range'
    input.min = 0
    input.max = 100
    input.value = 0
    input.setAttribute('aria-label', key)
    const out = document.createElement('output')
    out.setAttribute('aria-live', 'off')
    row.title = key
    row.append(label(key), input, out)
    input.oninput = () => manual({ ...lastPose, [key]: Number(input.value) / 100 })
    controls.set(key, { input, out, row, group })
    byId('channels').append(row)
  }
  function filter() {
    const query = byId('filter').value.toLowerCase().replace(/\s/g, '')
    let count = 0
    for (const [key, { row, group }] of controls) {
      const visible = (!region.value || region.value === group) && key.toLowerCase().includes(query)
      row.style.display = visible ? 'grid' : 'none'
      if (visible) count++
    }
    byId('count').textContent = count + ' / 52'
    byId('channels').scrollTop = 0
  }
  region.onchange = filter
  byId('filter').oninput = filter
  filter()
  for (const btn of nav) btn.onclick = () => preset(btn)
  phrase.onchange = () => select(phrase.selectedIndex)
  scrub.oninput = () => {
    pause()
    seek(Number(scrub.value))
  }
  function tick(time) {
    if (startTime === undefined) startTime = time - sample / 24
    seek((time - startTime) * 24)
    if (sample >= Number(scrub.max)) pause()
    else raf = requestAnimationFrame(tick)
  }
  byId('play').onclick = () => {
    if (startTime !== undefined) {
      pause()
      return
    }
    if (sample >= Number(scrub.max)) seek(0)
    byId('play').textContent = 'Pause'
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(tick)
  }
  byId('reset').onclick = () => {
    manual({})
    region.value = ''
    byId('filter').value = ''
    filter()
    view(0)
  }
  byId('open').onclick = () => byId('upload').click()
  byId('upload').onchange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    try {
      if (file.size > 4 * 1024 * 1024) throw Error('Large track')
      const data = (await file.text()).trim().split(/\r?\n/)
      if (data.length > 15000) throw Error('Too many frames')
      load(
        data.map((s) => JSON.parse(s)),
        'Recording'
      )
      status(
        'Opened ' +
          data.length +
          ' frames locally. Choose a phrase and press Play. Tracks contain facial movement only.'
      )
    } catch {
      status('Choose a valid ci.face.v1 JSONL file with a stop for each phrase, up to 4 MiB and 15,000 frames.')
    } finally {
      e.target.value = ''
    }
  }
  byId('export').onclick = () => {
    const text = track.map((frame) => JSON.stringify(frame)).join('\n') + '\n'
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'june-face.jsonl'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    status('Exported ' + track.length + ' frames for WebXR, Unity and Unreal.')
  }
  preset(nav[0])
}
setup().catch(() => {
  byId('tag').textContent = 'Preview unavailable'
  status('Open this file in a WebGL 2 browser with hardware acceleration enabled.')
})

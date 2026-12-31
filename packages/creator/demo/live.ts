import {
  type AnimationClip,
  AnimationMixer,
  AmbientLight,
  DirectionalLight,
  LoadingManager,
  Mesh,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import { importedMotion } from '../src/performanceMix'
import { portraitLight } from '../src/portraitLight'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { creditForPacks } from '../src/packs'
import { updateHair } from '../src/hair'
import { createFabric } from '../src/fabric'

const byId = (id: string) => document.getElementById(id)!
const canvas = document.querySelector('canvas')!
const status = (info: string) => {
  byId('message').textContent = info
}
async function run() {
  const text = atob(byId('model').textContent!)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  byId('model').remove()
  const manager = new LoadingManager().setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw Error('Only embedded data is supported.')
    return url
  })
  const loader = new GLTFLoader(manager)
  const { scene, animations } = await loader.parseAsync(bytes.buffer, '')
  const stage = new Scene()
  const design = scene.userData.avatarWorkshop
  const photo = scene.userData.captureRig
  const scale = design ? 1 + design.height * 0.0015 : 1
  const eyes = design?.portrait && scene.getObjectByName('LeftEye')
  const height = eyes
    ? eyes.getWorldPosition(new Vector3()).y + 0.16 * scale
    : design
      ? (design.seated ? 1.63 : 1.92) * scale
      : photo.height
  const key = new DirectionalLight(0xfff9f2, 1.05)
  stage.add(scene)
  if (!design?.portrait) stage.add(key, new AmbientLight(0xf8fbff, 2.32))
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const lights = portraitLight(renderer)
  if (design?.portrait) {
    renderer.shadowMap.enabled = true
    stage.add(lights.group)
  }
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.02, 12)
  const mixer = new AnimationMixer(scene)
  const fabric = createFabric(scene)
  const guides = scene.getObjectByName('HairGuide0_0')
  if (guides) {
    // The live solver owns guide rotations even when opening a recorded GLB.
    for (const clip of animations)
      clip.tracks = clip.tracks.filter((t) => !/^HairGuide\d+_\d+\.quaternion$/.test(t.name))
  }
  if (design?.portrait && fabric.count) {
    // The human GLB can also play without this solver. Ignore the recorded
    // weights here so opening another motion never blends two cloth poses.
    const baked = new Set(
      fabric.renderSurfaces.map(({ mesh }) => mesh.name + '.morphTargetInfluences'),
    )
    for (const clip of animations) clip.tracks = clip.tracks.filter((t) => !baked.has(t.name))
    status('Live fabric follows your motion. Drag to turn or use Wind to test the fit.')
  }
  const clips = document.querySelector('select')!
  const voice = byId('voice') as HTMLAudioElement
  const encoded = byId('recording').textContent!.trim()
  byId('recording').remove()
  const voiceTake = animations.findIndex((a) => a.name === 'Voice')
  const performanceTake = animations.findIndex((a) => a.name === 'Performance')
  const faceTake = animations.findIndex((a) => a.name === 'Face capture')
  const speech = voiceTake >= 0 ? voiceTake : performanceTake
  const hips = scene.getObjectByName('Hips')
  const restHips = hips?.position.clone()
  let discontinuity = false
  mixer.addEventListener('loop', ({ action }) => {
    if (/^(Performance$|Face capture$|Imported · )/.test(action.getClip().name))
      discontinuity = true
  })
  if (encoded && speech >= 0) {
    const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    voice.src = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
    status('Press play to hear the embedded recording. Save GLB keeps the animation only.')
  }
  if (performanceTake >= 0)
    status(
      voice.src
        ? speech === performanceTake
          ? 'Press Play to hear your performance. Save GLB keeps the animation only.'
          : 'Playing your performance. Choose Voice to hear your recording.'
        : 'Playing your performance. Drag to turn or load another motion.',
    )
  if (faceTake >= 0) status('Playing your face capture. Drag to turn or choose another motion.')
  const wind = byId('wind') as HTMLInputElement
  const breeze = scene.userData.companionCloth?.breeze
  const initialWind = Number.isFinite(breeze) ? String(breeze / 5) : '4'
  wind.value = initialWind
  byId('credit').textContent = design ? creditForPacks(design) : (photo.credit ?? '')
  const hasWind = !!(fabric.count || guides)
  byId('breeze').hidden = !hasWind
  if (!hasWind) byId('breeze').style.display = 'none'
  let angle = scene.getObjectByName('WorkshopCape') && !voice.src && performanceTake < 0 ? 2.56 : 0,
    playing = true,
    close =
      faceTake >= 0 ||
      (performanceTake < 0 && !!design?.portrait && (!fabric.count || !!voice.src)),
    hairTime = 0,
    turning = false,
    last = 0,
    next = 0
  const setPlaying = (value: boolean) => {
    playing = value
    byId('play').textContent = playing ? 'Pause' : 'Play'
  }
  const linked = () => Boolean(voice.src) && Number(clips.value) === speech
  const simulate = byId('simulate') as HTMLInputElement
  if (!hasWind) byId('hold-physics').style.display = 'none'
  wind.oninput = () => {
    if (!playing && !simulate.checked && design)
      updateHair(scene, hairTime, false, Number(wind.value))
  }
  const select = () => {
    voice.pause()
    voice.hidden = !linked()
    if (linked()) voice.currentTime = 0
    setPlaying(!linked())
    mixer.stopAllAction()
    const clip = animations[Number(clips.value)]
    mixer.clipAction(clip).reset().play()
    mixer.update(0)
    fabric.reset()
    hairTime = 0
    if (design) updateHair(scene, hairTime, true)
  }
  for (const [i, c] of animations.entries()) clips.add(new Option(c.name, String(i)))
  clips.onchange = select
  const defaultTake = animations.findIndex((a) => a.name === (fabric.count ? 'Walk' : 'Talk'))
  clips.value = String(
    faceTake >= 0
      ? faceTake
      : performanceTake >= 0
        ? performanceTake
        : voice.src
          ? speech
          : Math.max(0, defaultTake),
  )
  select()
  byId('save').onclick = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }))
    link.download = design ? 'Original-avatar.glb' : 'Photo-avatar.glb'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 3000)
  }
  const input = document.querySelector('input[type=file]') as HTMLInputElement
  byId('open').onclick = () => input.click()
  const original = animations.length
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    try {
      if (file.size < 28 || file.size > 96 * 1024 * 1024) throw Error()
      const buf = await file.arrayBuffer(),
        view = new DataView(buf)
      if (
        view.getUint32(0, true) !== 0x46546c67 ||
        view.getUint32(4, true) !== 2 ||
        view.getUint32(8, true) !== buf.byteLength ||
        view.getUint32(16, true) !== 0x4e4f534a
      )
        throw Error()
      const json = JSON.parse(
        new TextDecoder().decode(new Uint8Array(buf, 20, view.getUint32(12, true))),
      )
      if ([...(json.images ?? []), ...(json.buffers ?? [])].some((item) => item.uri !== undefined))
        throw Error()
      // Rebind only compatible tracks, excluding live hair and cloth.
      const donor = await loader.parseAsync(buf, '')
      const imported: AnimationClip[] = []
      try {
        for (const clip of donor.animations.slice(0, 32)) {
          const next = importedMotion(scene, donor.scene, clip, restHips)
          if (next) imported.push(next)
        }
      } finally {
        donor.scene.traverse((n) => {
          if (n instanceof Mesh) {
            n.geometry.dispose()
            for (const m of [n.material].flat()) {
              m.map?.dispose()
              m.normalMap?.dispose()
              m.roughnessMap?.dispose()
              m.dispose()
            }
          }
        })
      }
      if (!imported.length) throw Error()
      mixer.stopAllAction()
      for (const clip of animations.splice(original)) mixer.uncacheClip(clip)
      clips.length = original
      for (const c of imported) {
        clips.add(new Option(c.name, String(animations.length)))
        animations.push(c)
      }
      clips.value = String(original)
      select()
      status('Playing compatible body and face tracks from your local file.')
    } catch {
      status('Choose an embedded GLB up to 96 MB with matching animated joints.')
    }
  }
  voice.onplay = () => {
    if (linked()) setPlaying(true)
  }
  voice.onpause = () => {
    if (linked()) setPlaying(false)
  }
  voice.onseeking = () => {
    if (linked()) discontinuity = true
  }
  byId('play').onclick = () => {
    if (!linked()) setPlaying(!playing)
    else if (!voice.paused) voice.pause()
    else void voice.play().catch(() => status('Use the audio controls to play this recording.'))
  }
  byId('turn').onclick = () => {
    turning = !turning
    byId('turn').setAttribute('aria-pressed', String(turning))
  }
  byId('face').setAttribute('aria-pressed', String(close))
  byId('face').onclick = () => {
    close = !close
    byId('face').setAttribute('aria-pressed', String(close))
    angle = 0
  }
  byId('reset').onclick = () => {
    angle = 0
    wind.value = initialWind
    simulate.checked = false
    turning = close = false
    for (const k of ['turn', 'face']) byId(k).setAttribute('aria-pressed', 'false')
    select()
  }
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) angle -= e.movementX * 0.011
  }
  canvas.onkeydown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
      angle += e.key === 'ArrowRight' ? 0.22 : -0.22
  }
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    if (document.hidden) return
    if (linked()) {
      const action = mixer.clipAction(animations[speech])
      action.time = Math.min(voice.currentTime, action.getClip().duration)
      mixer.update(0)
    } else if (playing) mixer.update(dt)
    // A seek or a root-motion loop can jump several metres in one frame.
    // Rebase the solver on the new pose, even when playback is paused.
    if (discontinuity) {
      fabric.reset()
      hairTime = 0
      if (design) updateHair(scene, hairTime, true)
      discontinuity = false
    }
    // Keep the mixer and audio clock at the chosen pose while testing a
    // new wind load. A paused recording must never advance with the solver.
    if (playing || simulate.checked) {
      // The spring integrator takes absolute time, while cloth takes frame time.
      hairTime += dt
      if (design) updateHair(scene, hairTime, false, Number(wind.value))
      fabric.update(dt, Number(wind.value))
    }
    if (turning) angle += dt * 0.57
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const ratio = Math.min(2, devicePixelRatio, 1720 / Math.max(w, h))
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))
      renderer.setSize(Math.floor(w * ratio), Math.floor(h * ratio), false)
    const half =
      close && design
        ? (design.portrait ? Math.max(0.221, (0.18 * h) / w) : Math.max(0.46, (0.43 * h) / w)) *
          scale
        : height * (close ? Math.max(0.14, (0.13 * h) / w) : Math.max(0.56, (0.47 * h) / w))
    camera.top = half
    camera.bottom = -half
    camera.right = (half * w) / h
    camera.left = -camera.right
    const y =
      close && design ? (design.seated ? 1.24 : 1.59) * scale : height * (close ? 0.91 : 0.5)
    const target = new Vector3(0, y, 0)
    if (
      hips &&
      (Number(clips.value) === performanceTake || Number(clips.value) >= original) &&
      !close
    ) {
      hips.getWorldPosition(target)
      target.y = Math.max(y, (target.y + height * 0.52) * 0.5)
    }
    if (design?.portrait) {
      if (close) {
        scene.getObjectByName('LeftEye')!.getWorldPosition(target)
        target.lerp(scene.getObjectByName('RightEye')!.getWorldPosition(new Vector3()), 0.5)
        target.y -= 0.042 * scale
        target.z -= 0.06 * scale
      }
      lights.setup(scene, close, angle)
    }
    camera.position.set(4 * Math.sin(angle), 0, 4 * Math.cos(angle)).add(target)
    camera.lookAt(target)
    camera.updateProjectionMatrix()
    key.position.set(4 * Math.sin(angle + 0.5), 3, 4 * Math.cos(angle + 0.5))
    renderer.render(stage, camera)
    if (now > next) {
      byId('stats').textContent = fabric.count
        ? 'Live cloth · ' +
          fabric.triangles +
          ' triangles · ' +
          (fabric.stats.vertexFace + fabric.stats.edgeEdge) +
          ' self-contacts'
        : guides
          ? 'Live hair'
          : 'Local playback'
      next = now + 500
    }
  })
}
run().catch(() => status('Could not open this avatar. Use a browser with WebGL 2.'))

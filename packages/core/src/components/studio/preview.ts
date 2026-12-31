import {
  AnimationMixer,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type AnimationClip,
  type Mesh,
} from 'three'
import { portraitLight } from '@ci-avatar/creator/portraitLight'
import { updateHair } from '@ci-avatar/creator/motion'
import { isRecipe, isCreature, usesOwnMotion } from '@ci-avatar/creator/recipes'
import { VisemeSchedule, type BodyClips } from '@ci-avatar/engine'
import { recordingOf } from '../../services/tts/recordings'
import { bindAnimationClipToModel } from '../scene/avatar/animationTrackBinding'
import { findTwistJoints, turnTwistJoints } from '../scene/avatar/armTwist'
import { loadClipFile, forgetFailedClips } from '../scene/avatar/clipFiles'
import { packFaceShapes } from '../scene/avatar/faceShapes'
import { forgetFile, freeModel } from '../scene/avatar/modelMemory'
import { bodyClips } from '../scene/avatar/motionLibrary'
import { assemble, partsKey, stature } from './assemble'
import { frameOf, frames, type Design } from './design'
import { cloth } from './cloth'
import { reviewTake, type TakeReview } from './takeReview'
import { retarget } from './retarget'
import type { Performance } from './motionInference'
import { touchPads } from './touchPads'
import { faceAt, lookWeights, type FaceTake } from './faceTake'
import { bindSplats } from './boundSplats'
import { openPreviewRig, openRigTake } from './previewRig'

export const actions = {
  Idle: 'idle-stable',
  Wave: 'Waving',
  Walk: 'walking',
  Point: 'Pointing-Forward',
  Clap: 'Clapping',
  Talk: 'Talking',
  'Touch pads': 'idle-stable',
}
export type Action = keyof typeof actions

/** A short list of clip names, in order. Do not silently ignore misspelled or unsupported moves. */
export function readMoves(text: string): Action[] | undefined {
  const names = Object.keys(actions) as Action[]
  const words = text
    .trim()
    .replace(/[.!]$/, '')
    .split(/\s*(?:,\s*(?:then\s+|and\s+)?|\bthen\b|\band\b)\s*/i)
  if (words.length > 6) return
  const moves = words.map((word) => names.find((name) => name.toLowerCase() === word.toLowerCase()))
  if (moves.every((move): move is Action => !!move)) return moves
}

export const expressions = {
  Neutral: {},
  Smile: {
    mouthSmileLeft: 0.85,
    mouthSmileRight: 0.85,
    cheekSquintLeft: 0.25,
    cheekSquintRight: 0.25,
  },
  Blink: { eyeBlinkLeft: 1, eyeBlinkRight: 1 },
  Surprise: {
    jawOpen: 0.46,
    browInnerUp: 0.84,
    eyeWideLeft: 0.6,
    eyeWideRight: 0.6,
  },
  Pucker: { mouthPucker: 0.9, mouthFunnel: 0.3 },
}
export type Pose = {
  view: 'Face' | 'Body' | 'Left hand' | 'Right hand'
  yaw: number
  action: Action | 'Fly'
  remaining?: Action[]
  generated?: Performance
  rig?: File
  take?: 'embedded' | File
  expression: keyof typeof expressions
  coverage?: boolean
  splats?: boolean
  gaze?: number
  faceTake?: FaceTake
  paused: boolean
}

const samples = {
  Heart: 'neural-jane',
  Michael: 'neural-jack',
  Emma: 'neural-sasha',
  George: 'neural-john',
}
export const sampleLine = 'Our new designer starts tomorrow. Where should we begin?'

type PreviewAvatar = Awaited<ReturnType<typeof assemble | typeof openPreviewRig>>

function figure(avatar: PreviewAvatar, design: Design) {
  const imported = 'live' in avatar ? avatar : undefined
  const root = avatar.gltf.scene
  const cloud = bindSplats(root)
  const recipe = isRecipe(root.userData.avatarWorkshop) ? root.userData.avatarWorkshop : undefined
  const creature = isCreature(recipe?.family)
  let keyedHair = false
  // The mixer may skip unchanged channels on the next frame (including when
  // paused). Preserve its authored face beneath temporary expression overrides.
  const savedFace = new Map<Mesh, number[]>()
  function restoreFace() {
    for (const [mesh, levels] of savedFace) {
      const out = mesh.morphTargetInfluences!
      for (let i = 0; i < levels.length; i++) out[i] = levels[i]
    }
    savedFace.clear()
  }
  const mixer = new AnimationMixer(root)
  const { live } = imported ?? {}
  let simulation = usesOwnMotion(recipe)
    ? undefined
    : live
      ? { update: live.update, restore: live.reset, setBreeze: live.setBreeze }
      : cloth(root, design)
  const loop = () => simulation?.restore()
  if (live) mixer.addEventListener('loop', loop)
  let pads: ReturnType<typeof touchPads> | undefined
  const twists = findTwistJoints(root)
  const faces: Mesh[] = []
  root.traverse((child) => {
    if ((child as Mesh).morphTargetDictionary) faces.push(child as Mesh)
  })
  let activeTwists = twists,
    activeFaces = faces
  if (!imported) forgetFile(avatar.gltf)
  const hips = root.getObjectByName('Hips')
  return {
    root,
    hips,
    cloud,
    workshop: recipe,
    leftEye: root.getObjectByName('LeftEye'),
    rightEye: root.getObjectByName('RightEye'),
    hands: {
      'Left hand': root.getObjectByName('LeftHandMiddle1'),
      'Right hand': root.getObjectByName('RightHandMiddle1'),
    },
    face: live?.settings.face ?? design.face,
    embedded: imported?.embedded,
    get height() {
      return imported?.scale ?? stature(design)
    },
    style(next: Design) {
      if (!('style' in avatar)) return
      const rebuild =
        next.build !== design.build ||
        next.height !== design.height ||
        next.fabric !== design.fabric
      if (rebuild) simulation?.restore()
      avatar.style(next)
      if (rebuild && !usesOwnMotion(recipe)) simulation = cloth(root, next)
      else simulation?.setBreeze(next.breeze ?? 0)
      design = next
    },
    mixer,
    reset(clips?: BodyClips) {
      restoreFace()
      simulation?.restore()
      pads?.dispose()
      mixer.stopAllAction()
      mixer.uncacheRoot(root)
      turnTwistJoints(twists)
      pads = clips && touchPads(root, clips)
      if (pads) root.add(pads.props)
    },
    seek(at: number) {
      simulation?.restore()
      mixer.setTime(at)
      if (recipe && !creature && !keyedHair) updateHair(root, mixer.time, true)
    },
    start(bound: AnimationClip, offset = 0) {
      // A recorded take may already drive the twist joints or face. Avoid
      // replacing authored keys with procedural twist and blink values.
      const driven = new Set(bound.tracks.map((track) => track.name))
      keyedHair = bound.tracks.some(
        (t) => t.name.startsWith('Hair') && t.name.endsWith('.quaternion'),
      )
      activeTwists = twists.filter(({ joint }) => !driven.has(joint.name + '.quaternion'))
      activeFaces = faces.filter((mesh) => !driven.has(mesh.name + '.morphTargetInfluences'))
      mixer.clipAction(bound).play()
      mixer.setTime(offset)
      if (recipe && !creature && !keyedHair) updateHair(root, mixer.time, true)
    },
    update(dt: number, weights: Record<string, number>, override = false) {
      pads?.restore()
      restoreFace()
      mixer.update(dt)
      pads?.update(dt)
      turnTwistJoints(activeTwists)
      simulation?.update(dt)
      if (recipe && !creature && !keyedHair)
        updateHair(root, mixer.time, false, (design.breeze ?? 0) / 5)
      for (const mesh of override ? faces : activeFaces) {
        const levels = mesh.morphTargetInfluences!
        if (override && !activeFaces.includes(mesh)) savedFace.set(mesh, levels.slice())
        levels.fill(0)
        for (const [name, value] of Object.entries(weights)) {
          const target = mesh.morphTargetDictionary![name.replace('viseme:', 'viseme_')]
          if (target !== undefined) levels[target] = value
        }
      }
    },
    dispose() {
      cloud?.dispose()
      simulation?.restore()
      mixer.removeEventListener('loop', loop)
      pads?.dispose()
      mixer.stopAllAction()
      mixer.uncacheRoot(root)
      root.removeFromParent()
      freeModel(root)
    },
  }
}

// Only the studio owns these meshes, pose and speech clock. Trying a design never takes over the live conversation.
export function createPreview(
  canvas: HTMLCanvasElement,
  status: (message: string, error?: boolean) => void,
  advance: () => void,
  review?: (value?: TakeReview) => void,
) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(29, 1, 0.05, 12)
  const defaultFar = camera.far
  const key = new DirectionalLight(0xfff2de, 2.45)
  key.position.set(2, 3, 4)
  const rim = new DirectionalLight(0xb1fff3, 2.8)
  rim.position.set(-2, 2, -2)
  const basic = new HemisphereLight(0xfffffe, 0xd1d2ee, 1.65)
  const humanLights = portraitLight(renderer)
  scene.add(key, rim, basic, humanLights.group)
  let fitting: Design['fit']
  let current: ReturnType<typeof figure> | undefined
  let loading: string | File = '',
    motion = '',
    request = 0,
    clip = 0
  let ready = false
  let remaining: Action[] | undefined
  let generated: Performance | undefined
  let take: Pose['take']
  let facial: FaceTake | undefined
  let duration = 0
  let design: Design, pose: Pose
  let speech: HTMLAudioElement | undefined
  let time = 0,
    last = 0,
    dirty = true,
    disposed = false
  const schedule = new VisemeSchedule()

  const focus = new Vector3(),
    eye = new Vector3()
  function fit(view: Pose['view'], angle: number) {
    if (!current) return
    const close = view === 'Face'
    const height = current.height
    const detailed = pose.rig ? !!current.cloud : design.fit?.offsets
    const travelling = !!pose.generated || !!take
    // Move the camera, not the hips. World-space acceleration drives the
    // imported garment's inertia and must be preserved in the simulation.
    focus.set(0, 0, 0)
    if (travelling) current.hips?.getWorldPosition(focus)
    const hand = view === 'Left hand' || view === 'Right hand' ? current.hands[view] : undefined
    hand?.getWorldPosition(focus)
    const workshop = current.workshop
    const human = !!workshop?.portrait
    basic.visible = key.visible = rim.visible = !human
    humanLights.group.visible = renderer.shadowMap.enabled = human
    if (human) humanLights.setup(current.root, close, (angle * Math.PI) / 180)
    const rabbit = workshop?.family === 'rabbit'
    const trackFace = close && (workshop || detailed) && current.leftEye && current.rightEye
    if (trackFace) {
      current.leftEye!.getWorldPosition(focus)
      current.rightEye!.getWorldPosition(eye)
      focus.lerp(eye, 0.5)
      if (human) focus.z -= 0.05 * height
    }
    if (usesOwnMotion(workshop)) {
      const fly = pose.action === 'Fly'
      const stag = workshop?.family === 'stag'
      const dragon = workshop?.family === 'dragon'
      let span: number
      if (close) {
        current.root.getObjectByName('Head')?.getWorldPosition(focus)
        const head = height * (1 + (workshop?.headSize ?? 0) * 0.0014)
        // Allow for the crown in both the editor and the central 4:5 portrait crop.
        if (stag || dragon) {
          focus.y += (stag ? 0.18 : 0.075) * head
          span = head * (stag ? 1.56 : 1.27) * Math.max(1, 0.8 / camera.aspect)
        } else
          span =
            head *
            Math.max(
              workshop?.seated ? 0.86 : 1.14,
              (workshop?.seated ? 0.76 : 1.08) / camera.aspect,
            )
      } else {
        focus.set(0, (fly ? 1.06 : stag ? 0.91 : workshop?.seated ? 0.815 : 0.78) * height, 0)
        span =
          height *
          Math.max(
            fly ? 2.68 : stag ? 2.34 : 2.13,
            (fly ? 3.92 : workshop?.seated ? 1.54 : 2.92) / camera.aspect,
          )
      }
      const distance = (span * 0.5) / Math.tan((camera.fov * Math.PI) / 360)
      // Narrow canvases back the camera up to fit the full wingspan.
      camera.far = Math.max(defaultFar, distance + 2.5 * height)
      const yaw = (angle * Math.PI) / 180
      camera.position.set(
        focus.x + Math.sin(yaw) * distance,
        focus.y + 0.11 * distance,
        focus.z + Math.cos(yaw) * distance,
      )
      camera.lookAt(focus)
      camera.updateProjectionMatrix()
      return
    }
    camera.far = defaultFar
    const target = trackFace
      ? focus.y + (human ? -0.041 : workshop ? (rabbit ? 0.086 : 0.012) : -0.025) * height
      : hand
        ? focus.y
        : close
          ? (frameOf(current.face).eyes - (detailed ? 0.034 : 0.09)) * height
          : travelling
            ? 1.14 * height
            : workshop
              ? (rabbit ? 1.06 : 0.945) * height
              : 0.97 * (pose.rig ? height : 1)
    const span = hand
      ? Math.max(0.34, 0.32 / camera.aspect) * height
      : close
        ? workshop
          ? (human
              ? Math.max(0.428, 0.346 / camera.aspect)
              : Math.max(rabbit ? 0.9 : 0.69, 0.64 / camera.aspect)) *
            height *
            (1 + workshop.headSize * 0.0014)
          : (detailed
              ? Math.max(0.4, 0.345 / camera.aspect)
              : Math.max(0.59, 0.42 / camera.aspect)) * height
        : travelling
          ? Math.max(2.7, 2.15 / camera.aspect) * height
          : workshop
            ? Math.max(rabbit ? 2.56 : 2.32, 1.58 / camera.aspect) * height
            : Math.max(2.24, 1.44 / camera.aspect) * (pose.rig ? height : 1)
    const distance = (span * 0.5) / Math.tan((camera.fov * Math.PI) / 360)
    const yaw = (angle * Math.PI) / 180
    camera.position.set(
      focus.x + Math.sin(yaw) * distance,
      target + (workshop ? 0.04 : hand ? 0.015 : close ? (detailed ? 0.045 : 0.22) : 0.15),
      focus.z + Math.cos(yaw) * distance,
    )
    camera.lookAt(focus.x, target, focus.z)
    camera.updateProjectionMatrix()
  }

  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1, 1200 / Math.max(w, h)))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    dirty = true
  })
  resize.observe(canvas)

  const render = (now: number) => {
    if (
      !current ||
      !ready ||
      document.hidden ||
      (!dirty && ((pose.paused && !speech) || now - last < 32))
    )
      return
    if (current.cloud) {
      current.cloud.showCoverage(!!pose.coverage)
      current.cloud.drawable.visible = !pose.coverage && pose.splats !== false
    }
    const dt = pose.paused ? 0 : Math.min(0.08, (now - last) / 1000)
    time += dt
    last = now
    const blink = Math.max(0, 1 - Math.abs((time % 4.3) - 4) * 9)
    const weights: Record<string, number> = facial
      ? faceAt(facial, (current.mixer.time + dt) % (generated || take ? duration : facial.duration))
      : {
          eyeBlinkLeft: blink,
          eyeBlinkRight: blink,
          ...lookWeights(pose.gaze ?? 0),
          ...expressions[pose.expression],
        }
    if (speech) {
      for (const key of Object.keys(weights))
        if (/^(mouth|jaw|tongue)/.test(key)) delete weights[key]
      Object.assign(weights, schedule.weightsAt(speech.currentTime))
    }
    current.update(
      dt,
      weights,
      !!facial || !!speech || pose.expression !== 'Neutral' || !!pose.gaze,
    )
    fit(pose.view, pose.yaw)
    renderer.render(scene, camera)
    dirty = false
    if (remaining && current.mixer.time >= duration) {
      ready = false
      advance()
    }
  }
  renderer.setAnimationLoop(render)

  async function play() {
    if (
      !current ||
      (motion === pose.action &&
        remaining === pose.remaining &&
        generated === pose.generated &&
        take === pose.take &&
        facial === pose.faceTake)
    )
      return
    const id = ++clip
    const action = pose.action
    const actor = current
    motion = action
    remaining = pose.remaining
    generated = pose.generated
    take = pose.take
    facial = pose.faceTake
    review?.()
    const source = take === 'embedded' ? actor.embedded : take
    const stillCurrent = () => id === clip && actor === current && !disposed
    ready = false
    status('Loading move…')
    try {
      if ((generated || source) && !usesOwnMotion(actor.workshop)) {
        actor.reset()
        const bound = generated
          ? retarget(generated, actor.root)
          : take && take !== 'embedded'
            ? await openRigTake(take, actor.root, stillCurrent)
            : actor.embedded!
        if (!stillCurrent()) return
        if (generated) review?.(reviewTake(actor.root, bound, generated))
        actor.start(bound)
        duration = bound.duration
        ready = dirty = true
        status('')
        return
      }
      if (
        actor.workshop &&
        (usesOwnMotion(actor.workshop) || ['Idle', 'Walk', 'Wave', 'Talk', 'Fly'].includes(action))
      ) {
        const { animationClips } = await import('@ci-avatar/creator')
        if (!stillCurrent()) return
        actor.reset()
        const options = animationClips(actor.root)
        const bound =
          options.find(
            (c) => c.name === (actor.workshop?.seated && action === 'Walk' ? 'Roll' : action),
          ) ?? options[0]
        if (action !== 'Talk' && !actor.workshop.portrait)
          bound.tracks = bound.tracks.filter((t) => !t.name.endsWith('.morphTargetInfluences'))
        actor.start(bound)
        duration = bound.duration
        ready = dirty = true
        status('')
        return
      }
      if (action === 'Fly') return
      const [file, clips] = await Promise.all([
        loadClipFile('/assets/animations/' + actions[action] + '.glb'),
        action === 'Touch pads' ? bodyClips(frameOf(actor.face) === frames[0]) : undefined,
      ])
      if (!stillCurrent()) return
      if (action === 'Touch pads' && !clips) throw new Error('No motion set.')
      actor.reset(clips)
      const bound = bindAnimationClipToModel(file.animations[0], actor.root, action, {
        sourceRoot: file.scene,
        grown: actor.height,
        dropHeadAndNeck: action === 'Idle' || !!clips,
      })
      // Keep the feet in the booth even for a clip that walks across the room.
      const hips = bound.tracks.find((track) => track.name === 'Hips.position')
      if (hips)
        for (let i = 0; i < hips.values.length; i += 3) hips.values[i] = hips.values[i + 2] = 0
      actor.start(bound, action === 'Idle' && !facial ? 0.3 : 0)
      duration = clips ? 4.8 : action === 'Idle' ? 2.3 : bound.duration
      ready = true
      dirty = true
      status('')
    } catch {
      if (!stillCurrent()) return
      forgetFailedClips()
      // A camera drag must not retry a failed File read on every pointer event.
      if (!take || take === 'embedded') motion = ''
      status(
        take && take !== 'embedded'
          ? 'Could not play this animation. Choose a self-contained GLB with compatible skeletal motion.'
          : 'This move could not load. Choose another move.',
        true,
      )
    }
  }

  async function update(d: Design, next: Pose) {
    const changed = design !== d
    design = d
    pose = next
    dirty = true
    const key = next.rig ?? partsKey(d)
    const fit = next.rig ? undefined : d.fit
    if (loading !== key || fitting !== fit) {
      fitting = fit
      loading = key
      const id = ++request
      clip++
      current?.dispose()
      current = undefined
      motion = ''
      ready = false
      status(next.rig ? 'Opening local GLB…' : 'Fitting avatar…')
      let avatar: PreviewAvatar | undefined
      try {
        if (!next.rig && d.workshop) {
          await new Promise(requestAnimationFrame)
          if (disposed || request !== id) return
        }
        avatar = next.rig ? await openPreviewRig(next.rig) : await assemble(d)
        if (disposed || request !== id) return freeModel(avatar.gltf.scene)
        if (design !== d && 'style' in avatar) avatar.style(design)
        current = figure(avatar, design)
        packFaceShapes(renderer, current.root)
        scene.add(current.root)
      } catch {
        if (disposed || request !== id) return
        if (current) current.dispose()
        else if (avatar) freeModel(avatar.gltf.scene)
        current = undefined
        if (!next.rig) loading = ''
        status(
          next.rig
            ? 'Could not open this GLB. Choose a self-contained avatar exported from Studio.'
            : 'Could not fit this look. Try another style or check your connection.',
          true,
        )
        return
      }
    } else if (changed && !next.rig) current?.style(d)
    await play()
  }

  function stopVoice() {
    speech?.pause()
    speech = undefined
    dirty = true
  }
  const contextLost = () =>
    status('3D preview stopped. Close and reopen the studio to try again.', true)
  canvas.addEventListener('webglcontextlost', contextLost)
  return {
    update,
    seek(at: number) {
      if (!current || !ready || !generated) return
      // The active action loops. The last imported sample is held to the end.
      current.seek(Math.max(0, Math.min(at, duration - 0.00001)))
      dirty = true
    },
    stopVoice,
    hear(voice: Design['voice'], end: (error: boolean) => void) {
      stopVoice()
      const sample = recordingOf(samples[voice], sampleLine)
      if (!sample) return end(true)
      const { timings } = sample
      schedule.setFromArrays(timings.visemes, timings.vtimes, timings.vdurations)
      const audio = (speech = new Audio(sample.url))
      const finish = (failed: boolean) => {
        if (audio !== speech) return
        stopVoice()
        end(failed)
      }
      audio.onended = () => finish(false)
      audio.onerror = () => finish(true)
      void audio.play().catch(() => finish(true))
    },
    portrait() {
      if (!current || !ready || !canvas.width || !canvas.height) return
      const small = document.createElement('canvas')
      small.width = 144
      small.height = 180
      const ctx = small.getContext('2d')!
      ctx.fillStyle = '#315157'
      ctx.fillRect(0, 0, 144, 180)
      const { width: w, height: h } = canvas
      const width = Math.min(w, h * 0.8)
      const height = width / 0.8
      // Keep the projection at the canvas aspect. Only the central crop is 4:5.
      current.update(0, {})
      fit('Face', 0)
      renderer.render(scene, camera)
      ctx.drawImage(canvas, (w - width) / 2, (h - height) / 2, width, height, 0, 0, 144, 180)
      dirty = true
      return small.toDataURL('image/jpeg', 0.82)
    },
    dispose() {
      disposed = true
      stopVoice()
      canvas.removeEventListener('webglcontextlost', contextLost)
      renderer.setAnimationLoop(null)
      resize.disconnect()
      current?.dispose()
      renderer.dispose()
    },
  }
}

import {
  Box3,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { portraitLight } from '../src/portraitLight'
import { readyAvatar } from '../src/real'
import { createFabric } from '../src/fabric'
import { applyVoiceFrame, type VoiceTiming } from '../src/humanVoice'
import {
  createAvatar,
  disposeAvatar,
  poseAvatar,
  updateHair,
  isCreature,
  type Recipe,
} from '../src/index'

type Pose = Parameters<typeof poseAvatar>[2]
type Expression = Parameters<typeof poseAvatar>[3]
type Preset = 'front' | 'portrait'

/** One WebGL context draws the editor, sample portraits and PNG exports. */
export function viewport(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  floor: HTMLElement,
  initial: Recipe,
) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setClearColor(0, 0)
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
  const key = new DirectionalLight(0xfff3da, 1.95)
  key.position.set(2.9, 5.5, 3.9)
  const fill = new DirectionalLight(0xdff5ff, 0.78)
  fill.position.set(-3, 1.7, 3.3)
  const rim = new DirectionalLight(0xfffbec, 2.95)
  rim.position.set(-1.2, 3, -3)
  const studio = portraitLight(renderer)
  const hemisphere = new HemisphereLight(0xfffef7, 0xead9d0, 1.66)
  scene.add(key, fill, rim, hemisphere, studio.group)
  let pending = false
  function prepare(model: Scene, design: Recipe) {
    stage.classList.toggle('real-human', !!design.portrait)
    pending = !!design.portrait
    if (pending)
      void readyAvatar(model).then(() => {
        if (root === model) {
          pending = false
          dirty = true
        }
      })
  }

  let recipe = initial
  let speech: { timing: VoiceTiming; player: HTMLAudioElement } | undefined
  let root = createAvatar(recipe)
  let fabric = createFabric(root)
  let lastPose = 0
  let pose: Pose = 'idle',
    expression: Expression = recipe.portrait ? 'neutral' : 'smile',
    mode: Preset = recipe.portrait ? 'portrait' : 'front'
  let zoom = 1,
    yaw = isCreature(recipe.family) ? -0.79 : -0.25,
    elevation = isCreature(recipe.family) ? 0.115 : 0.055,
    time = 0.4,
    dirty = true
  let running = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let last = 0,
    lastDraw = 0
  const bounds = new Box3()
  const anchor = new Vector3(),
    face = new Vector3(),
    projected = new Vector3()
  function fit() {
    poseAvatar(root, time, pose, expression)
    updateHair(root, time, true)
    fabric.reset()
    lastPose = time
    root.updateMatrixWorld(true)
    bounds.setFromObject(root, true)
    dirty = true
  }
  scene.add(root)
  prepare(root, recipe)
  fit()
  function draw(width: number, height: number, portrait = false, collar = false) {
    const aspect = width / height
    const scale = 1 + recipe.height * 0.0015
    const head = 1 + recipe.headSize * 0.0014
    const close = portrait || mode === 'portrait'
    const creature = isCreature(recipe.family)
    const stag = recipe.family === 'stag'
    const flying = creature && pose === 'fly' && !portrait
    const human = !!recipe.portrait
    renderer.shadowMap.enabled = studio.group.visible = human
    for (const l of [key, fill, rim, hemisphere]) l.visible = !human
    face.set(0, 1.59 * scale, 0)
    if (human) {
      root.getObjectByName('LeftEye')!.getWorldPosition(face)
      face.lerp(root.getObjectByName('RightEye')!.getWorldPosition(projected), 0.5)
      face.y -= 0.038 * scale
      face.z -= 0.056 * scale
    }
    if (creature) root.getObjectByName('Head')!.getWorldPosition(face)
    if (recipe.seated) {
      root.getObjectByName('Head')!.getWorldPosition(face)
      face.y += 0.15 * scale
    }
    const tall = bounds.max.y
    const small = stage.clientWidth < 610
    const angle = portrait ? (creature && !collar ? -0.42 : -0.21) : yaw,
      tilt = portrait ? 0.07 : elevation
    if (human) studio.setup(root, close, angle)
    const full = creature
      ? scale * Math.max(flying ? 2.64 : stag ? 2.2 : 2.08, (flying ? 3.65 : 2.66) / aspect)
      : Math.max(
          recipe.seated ? 1.9 : 2.38,
          (tall + 0.07) / (small ? 0.84 : 0.8),
          Math.max(
            1.08,
            (bounds.max.x - bounds.min.x) * 1.09,
            recipe.seated ? (bounds.max.z - bounds.min.z) * 1.3 : 0,
          ) / aspect,
        )
    const detail = human
      ? Math.max(0.42, 0.34 / aspect) * scale * head
      : creature
        ? Math.max(stag ? 1.5 : 1.05, (stag ? 1.16 : 1.07) / aspect) * scale * head
        : Math.max(
            (tall - face.y) * 2.02 + 0.12 * scale,
            0.69 * head * scale,
            (0.82 * head * scale) / aspect,
          )
    const thumbnail = creature
      ? (collar ? 0.72 : stag ? 1.44 : 1.02) * scale * head
      : recipe.pack
        ? 1.32 * scale
        : Math.max(0.72, (tall / scale - 1.56) * 1.94) * scale
    const span = portrait ? thumbnail : (close ? detail : full) / zoom
    // Keep feet above the orbit controls. As zoom increases, follow the face.
    const middle = (flying ? scale : tall * 0.5) + (small ? 0.01 : -0.035) * span
    if (close) {
      anchor.copy(face)
      if (portrait && recipe.pack) anchor.y -= 0.2 * scale
      if (collar) anchor.y -= 0.425 * scale
      else if (stag || recipe.family === 'dragon') anchor.y += (stag ? 0.21 : 0.075) * scale * head
    } else {
      anchor.set(0, middle, 0).lerp(face, Math.max(0, Math.min(1, (zoom - 1) * 0.9)))
    }
    camera.position
      .set(Math.sin(angle) * Math.cos(tilt), Math.sin(tilt), Math.cos(angle) * Math.cos(tilt))
      .multiplyScalar(4)
      .add(anchor)
    camera.lookAt(anchor)
    camera.top = span / 2
    camera.bottom = -span / 2
    camera.right = (span * aspect) / 2
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    if (!portrait && (canvas.width !== width || canvas.height !== height))
      renderer.setSize(width, height, false)
    renderer.setViewport(0, 0, width, height)
    renderer.render(scene, camera)
    if (!portrait) {
      projected.set(0, 0, 0).project(camera)
      floor.style.top = 50 - projected.y * 50 + '%'
      floor.style.left = 50 + projected.x * 50 + '%'
      floor.style.width = (creature ? 150 : 110) / (span * aspect) + '%'
      floor.style.height = (creature ? 32 : 21) / span + '%'
      floor.hidden = close || tilt < -0.12 || Math.abs(projected.y) >= 1
    }
  }
  function render() {
    if (pending) return
    if (!stage.clientWidth || !stage.clientHeight) return
    poseAvatar(root, time, pose, expression)
    if (speech) applyVoiceFrame(root, speech.timing, speech.player.currentTime)
    if (pose !== 'rest' && time > lastPose) fabric.update(time - lastPose)
    lastPose = time
    const ratio = Math.min(
      devicePixelRatio,
      2,
      1800 / Math.max(stage.clientWidth, stage.clientHeight),
    )
    draw(Math.round(stage.clientWidth * ratio), Math.round(stage.clientHeight * ratio))
    dirty = false
  }
  // Resize only when the pixel dimensions change. Resizing the WebGL
  // buffer once per frame can exhaust a mobile GPU's allocation budget.
  const resize = new ResizeObserver(() => {
    dirty = true
  })
  resize.observe(stage)
  renderer.setAnimationLoop((now) => {
    if (document.hidden) return
    if (running && last) time += Math.min(0.08, (now - last) * 0.001)
    last = now
    if (!dirty && ((!running && (!speech || speech.player.paused)) || now - lastDraw < 30)) return
    render()
    lastDraw = now
  })
  function rotate(dx: number, dy = 0) {
    yaw += dx
    elevation = Math.max(-0.83, Math.min(0.92, elevation + dy))
    dirty = true
  }
  function magnify(amount: number) {
    zoom = Math.max(0.68, Math.min(2.6, zoom * amount))
    dirty = true
  }
  function cameraMode(preset: Preset) {
    mode = preset
    zoom = 1
    const side = isCreature(recipe.family) && mode === 'front'
    yaw = side ? -0.79 : recipe.seated && preset === 'front' ? -0.53 : 0
    elevation = side ? 0.115 : 0.045
    dirty = true
  }
  let pointer: number | undefined,
    previousX = 0,
    previousY = 0
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== undefined) return
    canvas.setPointerCapture(e.pointerId)
    pointer = e.pointerId
    previousX = e.clientX
    previousY = e.clientY
  })
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return
    rotate(0.012 * (previousX - e.clientX), 0.009 * (e.clientY - previousY))
    previousX = e.clientX
    previousY = e.clientY
  })
  canvas.addEventListener('lostpointercapture', () => {
    pointer = undefined
  })
  canvas.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'ArrowLeft':
        rotate(0.22)
        break
      case 'ArrowRight':
        rotate(-0.22)
        break
      case 'ArrowUp':
        rotate(0, 0.15)
        break
      case 'ArrowDown':
        rotate(0, -0.15)
        break
      case 'Home':
        document.getElementById('reset')!.click()
        break
      case '+':
      case '=':
        magnify(1.15)
        break
      case '-':
        magnify(1 / 1.15)
        break
      default:
        return
    }
    e.preventDefault()
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return
      e.preventDefault()
      magnify(Math.exp(-Math.sign(e.deltaY) * 0.08))
    },
    { passive: false },
  )
  return {
    rotate,
    magnify,
    cameraMode,
    speech(timing?: VoiceTiming, player?: HTMLAudioElement) {
      speech = timing && player ? { timing, player } : undefined
      dirty = true
    },
    get playing() {
      return running
    },
    set playing(next: boolean) {
      running = next
    },
    pose(next: Pose, value: Expression) {
      if (next !== pose) time = 0.4
      pose = next
      expression = value
      fit()
    },
    rebuild(next: Recipe) {
      if (next === recipe) {
        dirty = true
        return
      }
      const fresh = createAvatar(next)
      fabric.dispose()
      scene.remove(root)
      disposeAvatar(root)
      scene.add(fresh)
      root = fresh
      fabric = createFabric(root)
      const changed =
        isCreature(recipe.family) !== isCreature(next.family) || !!recipe.seated !== !!next.seated
      const different = !!recipe.portrait !== !!next.portrait
      recipe = next
      prepare(root, recipe)
      if (different) {
        cameraMode(next.portrait ? 'portrait' : 'front')
        document.getElementById('portrait')!.setAttribute('aria-pressed', String(!!next.portrait))
      } else if (changed) cameraMode(mode)
      fit()
    },
    thumbnail(design: Recipe, collar = false) {
      const original = root,
        before = recipe
      const output = document.createElement('canvas')
      output.width = Math.min(320, canvas.width)
      output.height = Math.min(Math.round(output.width * (collar ? 0.49 : 0.7)), canvas.height)
      recipe = design
      scene.remove(original)
      root = createAvatar(recipe)
      scene.add(root)
      try {
        poseAvatar(root, 0.35, 'idle', 'smile')
        root.updateMatrixWorld(true)
        bounds.setFromObject(root, true)
        draw(output.width, output.height, true, collar)
        output
          .getContext('2d')!
          .drawImage(
            canvas,
            0,
            canvas.height - output.height,
            output.width,
            output.height,
            0,
            0,
            output.width,
            output.height,
          )
        return output.toDataURL()
      } finally {
        scene.remove(root)
        disposeAvatar(root)
        scene.add(original)
        root = original
        recipe = before
        fit()
        if (!renderer.getContext().isContextLost() && !recipe.portrait) render()
      }
    },
    async capture() {
      const model = root
      await readyAvatar(model)
      if (model !== root) throw new Error('Design changed during capture.')
      const ratio = stage.clientWidth / stage.clientHeight
      const height = Math.min(1920, 1920 / ratio)
      poseAvatar(root, time, pose, expression)
      draw(Math.round(height * ratio), Math.round(height))
      const data = new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) =>
          blob ? resolve(blob) : reject(new Error('Image encoding failed.')),
        ),
      )
      dirty = true
      return data
    },
  }
}

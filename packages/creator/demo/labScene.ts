import {
  type AnimationAction,
  AnimationMixer,
  Mesh,
  MeshStandardMaterial,
  CanvasTexture,
  SRGBColorSpace,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import {
  createAvatar,
  disposeAvatar,
  readyAvatar,
  poseAvatar,
  updateHair,
  createFabric,
  ensembles,
} from '../src/index'
import { poseArms } from '../src/performanceClip'
import { clip, type Performance } from './recordFace'
import { poseHumanFace } from '../src/humanFaceMotion'
import { portraitLight } from '../src/portraitLight'
import { studyHead } from './labHead'
import { footwear, type Character, type Layout, type Kind } from './labData'

type Panel = 'body' | 'head' | 'detail' | Kind | 'collar'
const paper = '#f8f6f1',
  ink = '#173933'
const colors = {
  paper: ['#faf9f5', '#d4d1c7'],
  slate: ['#cedae3', '#596976'],
  sunset: ['#ffdbae', '#a46656'],
  night: ['#666883', '#19192c'],
}
function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}
export function sampleAction(action: AnimationAction, time: number) {
  // The lab owns the playback clock. Advancing a looping mixer to duration
  // wraps to frame zero, even when the user is paused on the last frame.
  action.time = Math.max(0, Math.min(action.getClip().duration, time))
  action.getMixer().update(0)
}
export function labScene() {
  const gl = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  const stage = new Scene(),
    camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 15)
  gl.shadowMap.enabled = true
  const lights = portraitLight(gl)
  stage.add(lights.group)
  let model: Scene | undefined, fabric: ReturnType<typeof createFabric> | undefined
  let signature = '',
    preview: AnimationAction | undefined,
    performance: Performance | undefined,
    elapsed = 0
  const dir = new Vector3(),
    center = new Vector3()
  function stop() {
    preview?.stop()
    if (model) preview?.getMixer().uncacheRoot(model)
    preview = undefined
    performance = undefined
    elapsed = 0
  }
  const clay = new MeshStandardMaterial({ color: 0xc5b9a7, roughness: 0.8 })
  let coverage: MeshStandardMaterial | undefined
  function clear() {
    coverage?.map?.dispose()
    coverage?.dispose()
    coverage = undefined
    stop()
    fabric?.dispose()
    if (model) disposeAvatar(model)
    model = undefined
    signature = ''
  }
  async function use(c: Character) {
    const key = JSON.stringify(c.recipe)
    if (model && signature === key) return readyAvatar(model)
    clear()
    signature = key
    model = createAvatar(c.recipe)
    model.userData.labActor = true
    stage.add(model)
    fabric = createFabric(model)
    const actor = model
    await readyAvatar(actor)
    const fit = c.recipe.portrait?.identity
    if (!fit || actor !== model) return
    const photo = new Image()
    photo.src = fit.skin.patch
    await photo.decode()
    if (actor !== model) return
    // Reuse the bake's actual alpha after rejection and feathering.
    const map = newCanvas(1024, 1024)
    const ctx = map.getContext('2d')!
    ctx.drawImage(photo, 740, 420, 262, 218)
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = '#19cfb3'
    ctx.fillRect(0, 0, 1024, 1024)
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#847d79'
    ctx.fillRect(0, 0, 1024, 1024)
    const texture = new CanvasTexture(map)
    texture.colorSpace = SRGBColorSpace
    coverage = new MeshStandardMaterial({ map: texture, roughness: 0.8 })
  }
  function pose(
    c: Character,
    mode: Panel,
    take?: Performance,
    time = 0,
    wind = 0,
    manual?: Record<string, number>,
  ) {
    const root = model!
    if (take) {
      if (performance !== take) {
        stop()
        poseAvatar(root, 0, 'rest', 'neutral')
        preview = new AnimationMixer(root).clipAction(clip(root, take)).play()
        performance = take
        elapsed = -1
      }
      sampleAction(preview!, time)
      root.updateMatrixWorld(true)
      const restart = elapsed < 0 || time < elapsed || time - elapsed > 0.15
      updateHair(root, time, restart, wind * 20)
      if (restart) fabric?.reset()
      else if (time > elapsed) fabric?.update(time - elapsed, wind)
      elapsed = time
    } else {
      stop()
      const neutral = mode === 'outfit' || mode === 'shoes' || mode === 'collar'
      const action = neutral ? 'stand' : c.shot.pose
      poseAvatar(
        root,
        action === 'wave' ? 1.32 : action === 'walk' ? 0.11 : 0.38,
        action === 'wave' || action === 'walk' ? action : 'idle',
        c.shot.expression,
      )
      if (manual) poseHumanFace(root, manual)
      if (action === 'reference' && c.shot.arms.length === 12) poseArms(root, c.shot.arms)
      updateHair(root, 0, true)
      if (wind) updateHair(root, 0, false, wind * 20)
      fabric?.reset()
    }
    root.updateMatrixWorld(true)
  }
  function render(
    ctx: CanvasRenderingContext2D,
    c: Character,
    mode: Panel,
    angle: number,
    x: number,
    y: number,
    w: number,
    h: number,
    back: 'plain' | 'scene' | 'clear' = 'plain',
    zoom = 1,
    moving = false,
  ) {
    const root = model!,
      close = ['head', 'detail', 'hair', 'collar'].includes(mode)
    const shoes = mode === 'shoes'
    const actorHeight = root.getObjectByName('LeftEye')!.getWorldPosition(dir).y + 0.128
    const ratio = w / h
    root.getObjectByName('Hips')!.getWorldPosition(center)
    const look = c.shot.look
    if (close) {
      root.getObjectByName('LeftEye')!.getWorldPosition(center)
      center.lerp(root.getObjectByName('RightEye')!.getWorldPosition(dir), 0.5)
      center.y += mode === 'collar' ? -0.249 : mode === 'hair' ? 0 : -0.032
      center.z -= 0.055
    } else center.y = shoes ? 0.103 : actorHeight * 0.505
    const range = shoes
      ? Math.max(0.32, 0.61 / ratio)
      : close
        ? Math.max(mode === 'detail' ? 0.292 : mode === 'collar' ? 0.35 : 0.428, 0.32 / ratio)
        : Math.max(
            1.12 * actorHeight,
            ((c.shot.pose === 'stand' && !performance) || mode === 'outfit' ? 0.69 : 1.05) / ratio,
          )
    const span = range / zoom
    const a = (angle * Math.PI) / 180
    camera.position
      .set(Math.sin(a), shoes ? 0.38 : 0.022, Math.cos(a))
      .multiplyScalar(4)
      .add(center)
    camera.lookAt(center)
    camera.top = span / 2
    camera.bottom = -camera.top
    camera.right = (span * ratio) / 2
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    const hide: Mesh[] = []
    lights.setup(root, close)
    if (shoes || mode === 'outfit' || mode === 'hair') {
      root.traverse((m) => {
        if (!(m instanceof Mesh) || !m.visible) return
        const keep = shoes
          ? m.name === 'Footwear'
          : mode === 'hair'
            ? m.name.startsWith('Hair')
            : m.name === 'Wardrobe' || m.parent?.name === 'Wardrobe' || m.name === 'Footwear'
        if (!keep) {
          hide.push(m)
          m.visible = false
        }
      })
    }
    try {
      // Resolve subpixel fibers in a still close-up. Keep animation at its
      // native resolution and cap the temporary framebuffer on large screens.
      const scale = close && !moving ? Math.max(1, Math.min(2, 1920 / Math.max(w, h))) : 1
      const rw = Math.round(w * scale),
        rh = Math.round(h * scale)
      if (gl.domElement.width !== rw || gl.domElement.height !== rh) gl.setSize(rw, rh, false)
      gl.render(stage, camera)
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, y, w, h)
      ctx.clip()
      if (back !== 'clear') {
        if (back === 'scene') {
          const [u, v] = colors[look]
          const grad = ctx.createRadialGradient(
            x + 0.46 * w,
            y + 0.36 * h,
            0,
            x + 0.48 * w,
            y + 0.37 * h,
            Math.max(w, h) * 0.78,
          )
          grad.addColorStop(0, u)
          grad.addColorStop(1, v)
          ctx.fillStyle = grad
        } else ctx.fillStyle = '#fff'
        ctx.fillRect(x, y, w, h)
      }
      if (!close && zoom === 1 && !shoes) {
        ctx.save()
        ctx.translate(x + w * 0.5, y + h * (0.5 + center.y / span))
        ctx.scale(1, 0.115)
        const r = h * 0.19
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
        grad.addColorStop(0, '#1a1c2180')
        grad.addColorStop(1, '#1a1c2100')
        ctx.fillStyle = grad
        ctx.fillRect(-r, -r, 2 * r, 2 * r)
        ctx.restore()
      }
      if (scale > 1) ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(gl.domElement, x, y, w, h)
      ctx.restore()
    } finally {
      hide.forEach((m) => (m.visible = true))
    }
  }
  function sheet(c: Character, layout: Layout, zh: boolean, scale = 1, asset?: Kind) {
    const { recipe: r, shot: s } = c
    const p = r.portrait!
    const sizes = {
      classic: [1600, 1200],
      studio: [1800, 1200],
      lineup: [1920, 1080],
      outfit: [1800, 1200],
      render: [1080, 1440],
    }
    const [width, height] = asset ? [900, 1100] : sizes[layout]
    const canvas = newCanvas(Math.round(width * scale), Math.round(height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.scale(scale, scale)
    function fill(color: string, x: number, y: number, w: number, h: number) {
      ctx.fillStyle = color
      ctx.fillRect(x, y, w, h)
    }
    function label(
      text: string,
      x: number,
      y: number,
      size = 25,
      max = 1100,
      weight = 550,
      color = ink,
    ) {
      ctx.fillStyle = color
      ctx.font = weight + ' ' + size + 'px system-ui,sans-serif'
      ctx.fillText(text, x, y, max)
    }
    function panel(
      mode: Panel,
      a: number,
      x: number,
      y: number,
      w: number,
      h: number,
      bg: 'plain' | 'scene' | 'clear' = 'plain',
    ) {
      pose(c, mode)
      ctx.save()
      ctx.scale(1 / scale, 1 / scale)
      render(
        ctx,
        c,
        mode,
        a,
        ...([x, y, w, h].map((v) => Math.round(v * scale)) as [number, number, number, number]),
        bg,
      )
      ctx.restore()
    }
    const angle = s.angle
    fill(layout === 'lineup' ? 'white' : paper, 0, 0, width, height)
    if (asset) {
      if (asset === 'shoes') {
        panel('shoes', -36, 0, 0, width, 550)
        panel('shoes', 126, 0, 550, width, 550)
      } else if (asset === 'hair') {
        panel('hair', -28, 0, 0, width, 640)
        panel('hair', 93, 0, 640, 450, 460)
        panel('hair', 180, 450, 640, 450, 460)
      } else panel(asset, angle, 0, 0, width, height)
    } else if (layout === 'render') panel('body', angle, 0, 0, width, height, 'scene')
    else if (layout === 'studio') {
      panel('head', angle, 0, 0, 645, 1200, 'scene')
      for (const [i, a] of [0, 90, 180].entries())
        panel('body', a, 646 + 385 * i, 0, 384, 1200, 'scene')
      fill('#11221e92', 0, 1062, 645, 138)
      label(c.name, 36, 1140, 48, 565, 650, '#fff')
    } else if (layout === 'lineup') {
      for (const [i, a] of [0, 90, 180].entries()) {
        panel('body', a, 400 * i, 30, 400, 1020)
        panel('head', i === 0 ? 0 : i === 1 ? 46 : 90, 1190, 360 * i, 718, 360)
      }
      label(c.name, 30, 54, 33, 500)
    } else {
      label(c.name, 49, 82, 56, 670, 655)
      label(
        layout === 'outfit'
          ? zh
            ? '服装参考'
            : 'WARDROBE STUDY'
          : zh
            ? '角色设定'
            : 'CHARACTER STUDY',
        width - 340,
        70,
        24,
        298,
        650,
      )
      label(c.bio || c.tags || ensembles[p.look], 52, 127, 24, width - 136, 420)
      fill('#a4b4ad', 50, 154, width - 100, 2)
      if (layout === 'classic') {
        for (const [i, a] of [0, 90, 180].entries())
          panel('body', a, 45 + 324 * i, 187, 321, 930, 'clear')
        panel('head', angle, 1040, 187, 517, 466, 'scene')
        panel('head', 86, 1040, 666, 260, 302)
        panel('detail', -6, 1310, 666, 247, 302)
        label(ensembles[p.look] + '   /   ' + p.cut + '   /   ' + footwear(r), 1040, 1024, 26, 500)
        label(c.tags, 1040, 1073, 22, 499, 450)
      } else {
        for (const [i, a] of [0, 90, 180].entries())
          panel('body', a, 28 + 321 * i, 195, 310, 940, 'clear')
        for (const [i, a] of [0, 180].entries()) panel('outfit', a, 1000 + 245 * i, 191, 240, 555)
        panel('collar', -23, 1490, 191, 264, 267)
        panel('shoes', -34, 1490, 464, 264, 282)
        label(ensembles[p.look] + '   /   ' + footwear(r), 1000, 815, 30, 746)
        // Sample the actual shirt, trouser and shoe renders, including authored textures.
        const sampled = [
          [183, 529],
          [213, 589],
          [168, 796],
          [1640, 603],
          [1599, 627],
        ].map(([x, y]) => {
          const v = ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data
          return '#' + Array.from(v.slice(0, 3), (k) => k.toString(16).padStart(2, '0')).join('')
        })
        sampled.forEach((color, i) => {
          fill(color, 1000 + i * 153, 868, 140, 139)
          label(color, 1001 + i * 153, 1047, 21, 135)
        })
      }
      for (const [i, text] of (zh ? ['正面', '侧面', '背面'] : ['FRONT', 'SIDE', 'BACK']).entries())
        label(text, 140 + 323 * i, 1160, 19, 150, 650)
    }
    return canvas
  }
  return {
    use,
    pose,
    sheet,
    stop,
    clear,
    dispose() {
      clear()
      clay.dispose()
      gl.dispose()
    },
    study: (file: File) => studyHead(file, gl, stage),
    draw(
      canvas: HTMLCanvasElement,
      c: Character,
      a: number,
      z: number,
      close: boolean,
      surface = 'skin',
      moving = false,
    ) {
      const skin = model!.getObjectByName('Expression') as Mesh
      const saved = skin.material
      if (surface === 'clay') skin.material = clay
      if (surface === 'coverage' && coverage) skin.material = coverage
      try {
        render(
          canvas.getContext('2d')!,
          c,
          close ? 'head' : 'body',
          a,
          0,
          0,
          canvas.width,
          canvas.height,
          'scene',
          z,
          moving,
        )
      } finally {
        skin.material = saved
      }
    },
  }
}

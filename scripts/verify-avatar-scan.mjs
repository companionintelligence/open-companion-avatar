// Run against a local web Vite server. No captures or GLBs enter the report.
// pnpm exec node scripts/verify-avatar-scan.mjs /private/photos --distance 4.7 --holdout
// pnpm exec node scripts/verify-avatar-scan.mjs /private/turn.webm --url http://127.0.0.1:5173
import { chromium } from '@playwright/test'
import { constants } from 'node:fs'
import { copyFile, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:5173' },
    distance: { type: 'string', default: '3.5' },
    holdout: { type: 'boolean' },
    output: { type: 'string' },
    portrait: { type: 'string', multiple: true },
    model: { type: 'string' },
    help: { type: 'boolean' }
  }
})
if (values.help || positionals.length !== 1) {
  console.error(
    'Usage: node scripts/verify-avatar-scan.mjs <photo-folder|video> [--url http://127.0.0.1:5198] [--distance metres] [--holdout] [--model existing.glb | --portrait close-up.jpg --output new-file.glb]'
  )
  console.error(
    'Use 8–24 numbered photos or a full turn video. Holdout fits even indices of 16–24 photos or 16 standard video frames and measures interleaved views. The GLB is temporary unless --output is given.'
  )
  process.exit(values.help ? 0 : 1)
}
const { origin, hostname, protocol } = new URL(values.url)
if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname) || !['http:', 'https:'].includes(protocol))
  throw new Error('Use a local Vite server on loopback.')
const input = resolve(positionals[0])
const photos = (await stat(input)).isDirectory()
const files = photos
  ? (await readdir(input)).filter((n) => /\.(?:jpe?g|png|webp)$/i.test(n)).map((n) => join(input, n))
  : [input]
const distance = Number(values.distance)
if (!Number.isFinite(distance) || distance <= 0) throw new Error('Use a positive camera distance in metres.')
if (values.holdout && photos && (files.length < 16 || files.length > 24 || files.length % 2))
  throw new Error('Holdout requires an even number of 16–24 photos.')
if (values.output && !/\.glb$/i.test(values.output)) throw new Error('Use a new .glb path for --output.')
if (values.model && (values.output || values.portrait)) throw new Error('An existing model can only be measured.')
const studio = fileURLToPath(new URL('../packages/core/src/components/studio/', import.meta.url)).replaceAll('\\', '/')
const config = {
  base: '/@fs/' + studio.replace(/^\//, ''),
  distance,
  holdout: !!values.holdout
}

// Executed in the browser. Give the reconstruction step only training photos.
// The scoring step reloads the saved bytes through Studio's GLB importer.
async function fit({ base, distance, holdout }) {
  const { document } = globalThis
  const { scanCapture, scanFiles } = await import(base + 'scanCapture.ts')
  const all = scanFiles([...document.querySelector('#input').files])
  const fit = holdout && all.length > 1 ? all.filter((_, i) => i % 2 === 0) : all
  const file = await scanCapture(
    fit,
    distance,
    (s) => console.log('Scan: ' + s),
    new AbortController().signal,
    document.querySelector('#portrait').files.length ? [...document.querySelector('#portrait').files] : undefined
  )
  const a = document.createElement('a')
  a.download = 'scan.glb'
  a.href = URL.createObjectURL(file)
  a.click()
}

async function measure({ base, distance, holdout }) {
  const { document } = globalThis
  const { scanViews } = await import(base + 'scanCapture.ts')
  const { calibrate } = await import(base + 'scanSurface.ts')
  const { matte } = await import(base + 'scanStereo.ts')
  const { traceHair } = await import(base + 'scanHairCapture.ts')
  const { restoreHair } = await import(base + 'scanHair.ts')
  const { openRig } = await import(base + 'importRig.ts')
  const { MeshBasicMaterial, PerspectiveCamera, WebGLRenderer, Vector3 } = await import(
    base + '../../../node_modules/three/build/three.module.js'
  )
  const file = document.querySelector('#result').files[0]
  const { scene } = await openRig(file)
  const inputs = [...document.querySelector('#input').files]
  const video = inputs.length === 1
  const signal = new AbortController().signal
  const views = await scanViews(inputs, () => {}, signal)
  views.forEach(matte)
  // Hair recovery can change camera calibration. Measure every silhouette
  // against the same unmodified pose matte, including held-out video frames.
  const referenceViews = views.map((view) => ({
    ...view,
    mask: view.mask.slice()
  }))
  await traceHair(referenceViews, signal)
  referenceViews.forEach(restoreHair)
  const fitFrames = (sequence) => (holdout && !video ? sequence.filter((_, i) => i % 2 === 0) : sequence)
  const training = fitFrames(views)
  const meta = scene.userData.companionScan
  if (!meta || meta.views !== training.length) throw new Error('Unexpected scan metadata.')
  const { cameras, joints } = calibrate(fitFrames(referenceViews), distance)
  // Undo the single global vertical translation used to put the exported
  // feet on the floor, derived solely from the training hip landmarks.
  scene.updateMatrixWorld(true)
  const hips = scene.getObjectByName('Hips').getWorldPosition(new Vector3())
  const ground = (joints[23][1] + joints[24][1]) / 2 - hips.y
  const eye = 0.89 - ground
  const verticalScale = { value: 0 }
  // Inspect the decoded GLB, independently of the atlas generator. Join
  // split edges by their exact exported coordinates, including the boundary
  // between garment and body meshes. Strands have their own texture.
  function textureJoins(scale = 1) {
    const vertices = new Map()
    const edges = new Map()
    const errors = []
    const canvas = document.createElement('canvas')
    let pixels
    const read = (u, v, channel) => {
      const x = Math.max(0, Math.min(canvas.width - 1.001, u * canvas.width - 0.5))
      const y = Math.max(0, Math.min(canvas.height - 1.001, v * canvas.height - 0.5))
      const a = Math.floor(x),
        b = Math.floor(y)
      const offset = 4 * (a + b * canvas.width) + channel
      const row = (i) => pixels[i] + (x - a) * (pixels[i + 4] - pixels[i])
      return (1 - y + b) * row(offset) + (y - b) * row(offset + 4 * canvas.width)
    }
    scene.traverse((mesh) => {
      if (
        !mesh.isMesh ||
        mesh.name === 'Studio_Strands' ||
        mesh.name === 'Wolf3D_Teeth' ||
        mesh.name.startsWith('Wolf3D_Eye') ||
        !mesh.material.map
      )
        return
      const {
        index,
        attributes: { position, uv }
      } = mesh.geometry
      if (!index || !uv) throw new Error('Expected an indexed scan surface with UVs.')
      if (!pixels) {
        const img = mesh.material.map.image
        canvas.width = img.width / scale
        canvas.height = img.height / scale
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      }
      const ids = Array.from({ length: position.count }, (_, i) => {
        const key = [position.getX(i), position.getY(i), position.getZ(i)].join(',')
        if (!vertices.has(key)) vertices.set(key, vertices.size)
        return vertices.get(key)
      })
      for (let i = 0; i < index.count; i++) {
        const a = index.getX(i),
          b = index.getX(i % 3 === 2 ? i - 2 : i + 1)
        const key = ids[a] + ',' + ids[b]
        const old = edges.get(key)
        if (!old) {
          edges.set(ids[b] + ',' + ids[a], [uv.getX(b), uv.getY(b), uv.getX(a), uv.getY(a)])
          continue
        }
        edges.delete(key)
        if (old[0] === uv.getX(a) && old[1] === uv.getY(a) && old[2] === uv.getX(b) && old[3] === uv.getY(b)) continue
        for (const t of [0.25, 0.5, 0.75]) {
          const u = old[0] * (1 - t) + old[2] * t,
            v = old[1] * (1 - t) + old[3] * t
          const x = uv.getX(a) * (1 - t) + uv.getX(b) * t,
            y = uv.getY(a) * (1 - t) + uv.getY(b) * t
          let error = 0
          for (let k = 0; k < 3; k++) error += Math.abs(read(u, v, k) - read(x, y, k))
          errors.push(error / 3)
        }
      }
    })
    canvas.width = canvas.height = 0
    if (!errors.length) return null
    errors.sort((a, b) => a - b)
    return {
      edges: errors.length / 3,
      mean: errors.reduce((a, b) => a + b, 0) / errors.length,
      p95: errors[Math.floor(errors.length * 0.95)]
    }
  }
  const seams = textureJoins()
  const halfResolutionSeams = textureJoins(2)
  let meshes = 0
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    const { map, side } = mesh.material
    if (!map) {
      if (!mesh.material.color) throw new Error('A scan mesh is missing its texture.')
      mesh.material = new MeshBasicMaterial({ color: mesh.material.color, side })
      return
    }
    // Unlit base colour avoids measuring an arbitrary virtual light source.
    mesh.material = new MeshBasicMaterial({ map, side })
    // A stacked-camera capture is vertically rectified. Cancel perspective
    // division on that axis only, retaining the horizontal lens and depth.
    mesh.material.onBeforeCompile = (shader) => {
      shader.uniforms.verticalScale = verticalScale
      shader.vertexShader =
        'uniform float verticalScale;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nif (verticalScale > 0.0) gl_Position.y = (verticalScale * max(-0.45, mvPosition.y) - projectionMatrix[2].y) * gl_Position.w + min(0.0, mvPosition.y + 0.45) * projectionMatrix[1].y;'
        )
    }
    mesh.frustumCulled = false
    meshes++
  })
  if (!meshes) throw new Error('Empty scan.')
  const { bindSplats } = await import(base + 'boundSplats.ts')
  const splats = bindSplats(scene)
  if (scene.userData.companionSplats && !splats) throw new Error('Invalid Gaussian binding.')
  const renderer = new WebGLRenderer({ alpha: true, antialias: false })
  const gl = renderer.getContext()
  const camera = new PerspectiveCamera()
  renderer.debug.onShaderError = (_gl, _p, v, f) => {
    throw new Error(String(gl.getShaderInfoLog(v)) + gl.getShaderInfoLog(f))
  }
  function compare(view, index) {
    if (!splats) return measureFrame(view, index)
    splats.drawable.visible = false
    const mesh = measureFrame(view, index)
    splats.drawable.visible = true
    splats.drawable.material.uniforms.verticalScale.value = verticalScale.value
    const enhanced = measureFrame(view, index)
    return {
      ...enhanced,
      meshRGB: mesh.rgbMAE,
      meshSSIM: mesh.ssim,
      meshHeadSSIM: mesh.headSSIM,
      meshHeadMAE: mesh.headMAE,
      meshIoU: mesh.iou,
      visibleSplats: splats.drawable.geometry.instanceCount
    }
  }
  function measureFrame(view, index) {
    const { width, height, cx, cy, scale, sin, cos, pixels, mask, distance } = view
    renderer.setSize(width, height, false)
    verticalScale.value = (2 * (view.verticalScale ?? 0)) / height
    camera.position.set(sin * distance, eye, cos * distance)
    camera.lookAt(0, eye, 0)
    camera.aspect = width / height
    camera.fov = (2 * Math.atan(height / (2 * scale * distance)) * 180) / Math.PI
    camera.updateProjectionMatrix()
    // Camera calibration uses pixel indices. WebGL samples at pixel centres.
    camera.projectionMatrix.elements[8] = 1 - (2 * (cx + 0.5)) / width
    camera.projectionMatrix.elements[9] = (2 * (cy + 0.5)) / height - 1
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    renderer.render(scene, camera)
    const rendered = new Uint8Array(width * height * 4)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rendered)
    let intersection = 0,
      union = 0,
      error = 0,
      headError = 0,
      headPixels = 0,
      headUnion = 0
    // Local luminance SSIM on non-overlapping 8x8 blocks. Ignore blocks
    // with less than half their area shared. IoU is reported separately.
    const cols = Math.ceil(width / 8),
      blocks = new Float64Array(6 * cols * Math.ceil(height / 8))
    const headRow = cy - 0.63 * (view.verticalScale ?? scale)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        const j = 4 * ((height - 1 - y) * width + x)
        const body = rendered[j + 3] >= 128
        if (mask[i] || body) {
          union++
          if (y < headRow) headUnion++
        }
        if (!mask[i] || !body) continue
        intersection++
        const k = 6 * ((y >> 3) * cols + (x >> 3))
        const a = 0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]
        const b = 0.299 * rendered[j] + 0.587 * rendered[j + 1] + 0.114 * rendered[j + 2]
        blocks[k]++
        blocks[k + 1] += a
        blocks[k + 2] += b
        blocks[k + 3] += a * a
        blocks[k + 4] += b * b
        blocks[k + 5] += a * b
        let difference = 0
        for (let c = 0; c < 3; c++) difference += Math.abs(pixels[4 * i + c] - rendered[j + c])
        error += difference
        if (y < headRow) {
          headPixels++
          headError += difference
        }
      }
    }
    if (!intersection) throw new Error('No overlap at view ' + index + '. Check calibration and WebGL.')
    let scores = 0,
      n = 0,
      heads = 0,
      nh = 0
    for (let k = 0; k < blocks.length; k += 6) {
      const count = blocks[k]
      if (count < 32) continue
      const x = blocks[k + 1] / count,
        y = blocks[k + 2] / count
      const varsum = (blocks[k + 3] + blocks[k + 4]) / count - x * x - y * y
      const cov = blocks[k + 5] / count - x * y
      const score = ((2 * x * y + 6.5025) * (2 * cov + 58.5225)) / ((x * x + y * y + 6.5025) * (varsum + 58.5225))
      scores += score
      n++
      if (Math.floor(k / (6 * cols)) * 8 + 4 < headRow) {
        heads += score
        nh++
      }
    }
    const angle = Math.atan2(sin, cos)
    const sector = ['front', 'side', 'back', 'side'][(Math.floor((angle * 2) / Math.PI + 0.50000001) + 4) % 4]
    return {
      index,
      angle: (angle * 180) / Math.PI,
      sector,
      intersection,
      union,
      iou: intersection / union,
      ssim: n ? scores / n : null,
      headSSIM: nh ? heads / nh : null,
      headIoU: headPixels / Math.max(1, headUnion),
      headMAE: headPixels ? headError / (3 * headPixels) : null,
      rgbMAE: error / (intersection * 3)
    }
  }
  async function interleavedVideo() {
    const { frames, turnTime } = await import(base + 'capture.ts')
    const { openBodyDetector } = await import(base + 'detect.ts')
    const n = cameras.length
    if (n !== 16) throw new Error('Expected the standard 16-frame video fit.')
    const { width, height } = training[0]
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const detector = await openBodyDetector()
    const results = []
    let index = 0
    try {
      await frames(
        inputs[0],
        2 * n,
        signal,
        async (source) => {
          const frame = index++
          const i = Math.floor(frame / 2)
          ctx.drawImage(source, 0, 0, width, height)
          const pixels = ctx.getImageData(0, 0, width, height).data
          const identical = (view) => {
            for (let p = 0; p < pixels.length; p++) if (pixels[p] !== view.pixels[p]) return false
            return true
          }
          if (frame % 2 === 0) {
            if (turnTime(frame, 2 * n, source.duration) !== turnTime(i, n, source.duration) || !identical(training[i]))
              throw new Error('The even video samples must reproduce the original fit frames.')
            return
          }
          if (training.some(identical))
            throw new Error(
              'The video repeats a fit frame at index ' + frame + '. Use a higher frame rate for holdout.'
            )
          const result = detector.detect(canvas)
          try {
            const sil = result.segmentationMasks?.[0]
            if (result.landmarks.length !== 1 || !sil || sil.width !== width || sil.height !== height)
              throw new Error('Missing body in holdout frame ' + frame + '.')
            const mask = Uint8Array.from(sil.getAsFloat32Array(), (v) => Number(v > 0.48))
            // Interpolate the calibrated orbit across the seam, without using
            // the withheld mask or landmarks to improve the camera estimate.
            const a = cameras[i],
              b = cameras[(i + 1) % n]
            const angle = Math.atan2(a.sin + b.sin, a.cos + b.cos)
            const view = {
              ...a,
              pixels,
              mask,
              sin: Math.sin(angle),
              cos: Math.cos(angle)
            }
            for (const key of ['cx', 'cy', 'scale', 'verticalScale'])
              if (a[key] !== undefined) view[key] = (a[key] + b[key]) / 2
            matte(view)
            results.push(compare(view, frame))
          } finally {
            result.close()
          }
        },
        true
      )
      if (results.length !== n) throw new Error('Incomplete video holdout.')
      return results
    } finally {
      detector.close()
    }
  }
  try {
    // Compare to the original capture, before any pose stabilization used
    // in carving. Calibration may have replaced a camera's mask and pixels.
    const fitted = cameras.map((view, i) => compare({ ...view, ...training[i] }, holdout ? i * 2 : i))
    let unseen, holdoutMethod
    if (holdout && video) {
      unseen = await interleavedVideo()
      holdoutMethod =
        'Odd video frames at interpolated cameras. Even timestamps and decoded pixels match the standard fit.'
    } else if (holdout) {
      const reference = calibrate(referenceViews, distance).cameras
      unseen = reference
        .filter((_, i) => i % 2 === 1)
        .map((view, i) => compare({ ...view, ...views[i * 2 + 1] }, i * 2 + 1))
      holdoutMethod = 'Odd photos at cameras calibrated from the complete sequence after GLB export.'
    }
    return {
      glbBytes: file.size,
      scan: meta,
      gaussianCount: splats?.count,
      seams,
      halfResolutionSeams,
      groundMetres: ground,
      fitted,
      unseen,
      holdoutMethod
    }
  } finally {
    splats?.dispose()
    renderer.dispose()
  }
}

function report(views) {
  const stats = (rows) => {
    const metric = (key) => {
      const values = rows.map((r) => r[key]).filter(Number.isFinite)
      if (!values.length) return null
      return {
        mean: values.reduce((a, b) => a + b, 0) / values.length,
        min: Math.min(...values),
        max: Math.max(...values)
      }
    }
    return rows.length
      ? {
          count: rows.length,
          iou: metric('iou'),
          rgbMAE: metric('rgbMAE'),
          ssim: metric('ssim'),
          headSSIM: metric('headSSIM'),
          meshSSIM: metric('meshSSIM'),
          meshHeadSSIM: metric('meshHeadSSIM'),
          meshRGB: metric('meshRGB'),
          meshHeadMAE: metric('meshHeadMAE'),
          meshIoU: metric('meshIoU'),
          visibleSplats: metric('visibleSplats'),
          headIoU: metric('headIoU'),
          headMAE: metric('headMAE')
        }
      : null
  }
  const sectors = Object.fromEntries(
    ['front', 'side', 'back'].map((s) => [s, stats(views.filter((v) => v.sector === s))])
  )
  return { all: stats(views), ...sectors, views }
}

const work = await mkdtemp(join(tmpdir(), 'verify-avatar-'))
let browser
try {
  browser = await chromium.launch({
    downloadsPath: work,
    args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage']
  })
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  )
  page.on('console', (m) => {
    if (m.text().startsWith('Scan: ')) console.error(m.text())
  })
  await page.goto(origin + '/assets/studio-v1/NOTICE-vision.txt')
  await page.setContent(
    '<input type=file id=input multiple><input type=file id=result><input type=file id=portrait multiple>'
  )
  await page.locator('#input').setInputFiles(files)
  const path = values.model ? resolve(values.model) : join(work, 'scan.glb')
  if (!values.model) {
    if (values.portrait) await page.locator('#portrait').setInputFiles(values.portrait.map((path) => resolve(path)))
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 300000 }),
      page.evaluate(fit, config)
    ])
    await download.saveAs(path)
  }
  if (values.output) await copyFile(path, values.output, constants.COPYFILE_EXCL)
  await page.locator('#result').setInputFiles(path)
  const { fitted, unseen, ...details } = await page.evaluate(measure, config)
  console.log(
    JSON.stringify(
      {
        distanceMetres: distance,
        ...details,
        metrics:
          'Unweighted per-view statistics. IoU uses the pose matte. RGB MAE is mean absolute sRGB error per channel (0–255) on overlapping pixels. SSIM uses 8x8 blocks of overlapping luminance with >=32 pixels. Mesh metrics disable bound splats on the same model. Head metrics use the top 26 cm in normalized coordinates. Missing head overlap scores zero IoU and null MAE. Seams compare bilinear base colour at three points along each split edge, in mean absolute sRGB units (0–255).',
        extraPortrait: values.model ? undefined : !!values.portrait,
        fitted: report(fitted),
        heldOut: unseen ? report(unseen) : undefined
      },
      (_, v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v),
      2
    )
  )
} finally {
  await browser?.close()
  await rm(work, { recursive: true, force: true })
}

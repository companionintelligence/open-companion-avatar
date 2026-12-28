// Exercise the local production tracker, retargeter and a GLB round trip.
// No dev server, downloads, stored takes, output meshes or frame logs.
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    rig: { type: 'string' },
    face: { type: 'boolean' },
    chromium: { type: 'string' },
    help: { type: 'boolean' }
  }
})
if (values.help || !values.rig || !positionals.length) {
  console.error(
    'Usage: node scripts/verify-avatar-video-motion.mjs --rig <Studio GLB> [--face] [--chromium <executable>] <video> [more videos...]'
  )
  process.exit(values.help ? 0 : 1)
}

const rig = resolve(values.rig)
const core = fileURLToPath(new URL('../packages/core/', import.meta.url))
const origin = 'http://127.0.0.1'
const bundle = await build({
  stdin: {
    resolveDir: join(core, 'src/components/studio'),
    contents: `
      export { videoMotion } from './videoMotion'
      export { captureFace, animateFace } from './faceTake'
      export { retarget } from './retarget'
      export { turning } from './trajectory'
      export { AnimationMixer, Quaternion, Vector3, Texture, MeshStandardMaterial, LoadingManager } from 'three'
      export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
      export { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
      export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
    `
  },
  bundle: true,
  write: false,
  format: 'esm'
})

// Give Chromium a secure loopback origin without opening a port. Only
// the application bundle and installed tracker files can be requested.
async function serve(route) {
  const url = new URL(route.request().url())
  if (url.origin !== origin) return route.abort()
  if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<input type=file multiple>' })
  if (url.pathname === '/bundle.js')
    return route.fulfill({ contentType: 'application/javascript', body: bundle.outputFiles[0].text })
  if (url.pathname === '/assets/studio-v1/pose_landmarker_lite.task')
    return route.fulfill({ path: join(core, 'studio-assets/pose_landmarker_lite.task') })
  if (url.pathname === '/assets/studio-v1/face_landmarker.task')
    return route.fulfill({ path: join(core, 'studio-assets/face_landmarker.task') })
  const wasm = url.pathname.match(/^\/assets\/studio-v1\/(vision_wasm(?:_nosimd)?_internal\.(wasm|js))$/)
  if (wasm)
    return route.fulfill({
      contentType: wasm[2] === 'wasm' ? 'application/wasm' : 'application/javascript',
      path: join(core, 'node_modules/@mediapipe/tasks-vision/wasm', wasm[1])
    })
  return route.abort()
}

// Runs entirely inside the ephemeral browser page. Only return numbers.
async function measure(face) {
  const {
    videoMotion,
    captureFace,
    animateFace,
    retarget,
    turning,
    AnimationMixer,
    Quaternion,
    Vector3,
    Texture,
    MeshStandardMaterial,
    LoadingManager,
    GLTFLoader,
    GLTFExporter,
    MeshoptDecoder
  } = await import('/bundle.js')
  const [video, avatar] = globalThis.document.querySelector('input').files
  const manager = new LoadingManager().setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw new Error('Use a self-contained Studio GLB.')
    return url
  })
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
  // Only geometry and animation matter for this check. Skip texture decoding.
  loader.register(() => ({ name: 'skipTextures', loadTexture: () => Promise.resolve(new Texture()) }))
  const { scene: source } = await loader.parseAsync(await avatar.arrayBuffer(), '')
  source.traverse((o) => {
    if (o.isMesh) o.material = new MeshStandardMaterial()
  })
  const signal = new AbortController().signal
  const take = face ? await captureFace(video, signal, () => {}) : await videoMotion(video, signal)
  const clip = face ? animateFace(source, take) : retarget(take, source)
  const bytes = await new GLTFExporter().parseAsync(source, { binary: true, trs: true, animations: [clip] })
  const {
    scene,
    animations: [animation]
  } = await loader.parseAsync(bytes, '')
  const duration = face ? take.duration : take.frames / take.fps
  if (!animation || Math.abs(animation.duration - duration) > 1e-5) throw new Error('GLB duration mismatch.')

  const mix = new AnimationMixer(scene)
  mix.clipAction(animation).play()
  if (face) {
    // Start from the original rig so a missing mesh or channel cannot
    // silently disappear from the set of controls we check on playback.
    const channels = []
    const names = new Set()
    let meshes = 0,
      eyeMeshes = 0
    source.traverse((original) => {
      if (!original.isMesh || !original.morphTargetDictionary) return
      const keys = Object.keys(take.frames[0]).filter((key) => original.morphTargetDictionary[key] !== undefined)
      if (!keys.length) return
      const mesh = scene.getObjectByName(original.name)
      if (
        !mesh?.morphTargetInfluences ||
        !animation.tracks.some((t) => t.name === original.name + '.morphTargetInfluences')
      )
        throw new Error('Missing facial animation track in GLB.')
      meshes++
      if (keys.every((key) => key.startsWith('eyeLook'))) eyeMeshes++
      for (const key of keys) {
        const index = mesh.morphTargetDictionary?.[key]
        if (index === undefined) throw new Error('GLB lost a named facial control.')
        names.add(key)
        channels.push({ key, index, mesh })
      }
    })
    if (!channels.length) throw new Error('No named facial controls to verify.')
    let maxWeightError = 0
    for (const [i, frame] of take.frames.entries()) {
      mix.setTime(i / 20)
      for (const { key, index, mesh } of channels)
        maxWeightError = Math.max(maxWeightError, Math.abs(mesh.morphTargetInfluences[index] - frame[key]))
    }
    if (!Number.isFinite(maxWeightError) || maxWeightError > 1e-4)
      throw new Error('GLB facial weights differ from the captured take.')
    return {
      frames: take.frames.length,
      tracked: take.observed,
      repaired: take.frames.length - take.observed,
      durationSeconds: animation.duration,
      meshes,
      eyeMeshes,
      namedControls: names.size,
      gazeControls: [...names].filter((key) => key.startsWith('eyeLook')).length,
      meshControls: channels.length,
      maxWeightError
    }
  }
  const hips = scene.getObjectByName('Hips')
  const head = scene.getObjectByName('Head')
  const skin = scene.getObjectByName('Wolf3D_Outfit_Footwear') ?? scene.getObjectByName('Wolf3D_Body')
  if (!skin?.isSkinnedMesh || !hips || !head) throw new Error('Expected a Studio body rig.')
  const vertex = new Vector3()
  const height = (i) => skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld).y
  const soles = []
  scene.updateMatrixWorld(true)
  for (let i = 0; i < skin.geometry.attributes.position.count; i++) if (height(i) < 0.16) soles.push(i)
  if (!soles.length) throw new Error('No foot vertices near the floor.')

  const deg = 180 / Math.PI
  const report = {
    frames: take.frames,
    tracked: take.video.tracked,
    repaired: take.video.repaired,
    durationSeconds: animation.duration,
    modelYawDeg: turning(take, 0, take.frames).arc * deg,
    glbYawDeg: 0,
    peakHipYawStepDeg: 0,
    peakHeadStepDeg: 0,
    maxHorizontalTravelM: 0,
    meanUpperArmErrorDeg: 0,
    maxUpperArmErrorDeg: 0,
    lowestSoleMm: Infinity,
    highestSoleMm: -Infinity,
    contactFrames: 0,
    maxContactErrorMm: 0
  }
  let lastYaw, lastHead, start
  const pos = (name) => scene.getObjectByName(name).getWorldPosition(new Vector3())
  for (let i = 0; i < take.frames; i++) {
    mix.setTime(i / take.fps)
    scene.updateMatrixWorld(true)
    const root = pos('Hips').setY(0)
    start ??= root
    report.maxHorizontalTravelM = Math.max(report.maxHorizontalTravelM, root.distanceTo(start))
    const facing = new Vector3(0, 0, 1).applyQuaternion(hips.getWorldQuaternion(new Quaternion()))
    const yaw = Math.atan2(facing.x, facing.z)
    const look = head.getWorldQuaternion(new Quaternion())
    if (i) {
      const delta = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw)) * deg
      report.glbYawDeg += delta
      report.peakHipYawStepDeg = Math.max(report.peakHipYawStepDeg, Math.abs(delta))
      report.peakHeadStepDeg = Math.max(report.peakHeadStepDeg, look.angleTo(lastHead) * deg)
    }
    lastYaw = yaw
    lastHead = look

    const joint = (j) => new Vector3().fromArray(take.joints, 66 * i + 3 * j)
    for (const [offset, name] of ['Left', 'Right'].entries()) {
      const expected = joint(18 + offset).sub(joint(16 + offset))
      const actual = pos(name + 'ForeArm').sub(pos(name + 'Arm'))
      const error = actual.angleTo(expected) * deg
      report.meanUpperArmErrorDeg += error / (2 * take.frames)
      report.maxUpperArmErrorDeg = Math.max(report.maxUpperArmErrorDeg, error)
    }
    let gap = Infinity
    for (const index of soles) gap = Math.min(gap, height(index) * 1000)
    report.lowestSoleMm = Math.min(report.lowestSoleMm, gap)
    report.highestSoleMm = Math.max(report.highestSoleMm, gap)
    if (take.contacts.subarray(4 * i, 4 * i + 4).some(Boolean)) {
      report.contactFrames++
      report.maxContactErrorMm = Math.max(report.maxContactErrorMm, Math.abs(gap))
    }
  }
  if (!Object.values(report).every(Number.isFinite)) throw new Error('Non-finite GLB measurement.')
  return report
}

const browser = await chromium.launch({ executablePath: values.chromium, args: ['--disable-dev-shm-usage'] })
try {
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false })
  await context.route('**/*', serve)
  for (const [i, video] of positionals.entries()) {
    const page = await context.newPage()
    const timeout = setTimeout(() => void page.close(), 180_000)
    try {
      if ((await stat(video)).size > 80 * 1024 * 1024) throw new Error('Choose a video up to 80 MB.')
      await page.goto(origin)
      await page.locator('input').setInputFiles([resolve(video), rig])
      const report = await page.evaluate(measure, values.face ?? false)
      console.log(JSON.stringify({ clip: i + 1, ...report }))
    } catch (error) {
      console.error(
        'Clip ' +
          (i + 1) +
          ' failed. ' +
          error.message.split('\n')[0].replaceAll(video, '<video>').replaceAll(rig, '<rig>')
      )
      process.exitCode = 1
    } finally {
      clearTimeout(timeout)
      await page.close()
    }
  }
} finally {
  await browser.close()
}

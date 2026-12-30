// node scripts/turntable/views.mjs avatar.glb renders [--video | --speech]
// Generate offline comparisons, or a synthetic capture pair for integration tests.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve, sep } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const [, , file, output, mode] = process.argv
if (!file || !output) throw Error('Expected a GLB and an output folder')
const local = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const three = resolve(dirname(local.resolve('three')), '..')
const model = await readFile(file)
await mkdir(output, { recursive: true, mode: 0o700 })
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal']
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.origin !== 'http://localhost') return r.abort()
    if (u.pathname === '/')
      return r.fulfill({
        contentType: 'text/html',
        body: '<script type="importmap">{"imports":{"three":"/build/three.module.js","three/addons/":"/examples/jsm/"}}</script>'
      })
    if (u.pathname === '/model.glb') return r.fulfill({ contentType: 'model/gltf-binary', body: model })
    const path = resolve(three, '.' + u.pathname)
    if (!path.startsWith(three + sep) || !path.endsWith('.js')) return r.abort()
    return r.fulfill({ contentType: 'text/javascript', path })
  })
  await page.goto('http://localhost/')
  const info = await page.evaluate(async () => {
    const T = await import('three')
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js')
    const { scene: actor } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/model.glb')
    const scene = new T.Scene(),
      pivot = new T.Group()
    scene.add(pivot)
    pivot.add(actor)
    const arm = (s) =>
      actor.getObjectByName('Bip01_' + s + '_UpperArm') ??
      actor.getObjectByName('mixamorig' + (s === 'L' ? 'Left' : 'Right') + 'Arm')
    const point = (b) => b.getWorldPosition(new T.Vector3())
    if (arm('L') && arm('R') && point(arm('L')).x < point(arm('R')).x) actor.rotation.y += Math.PI
    for (const s of ['L', 'R']) {
      const bone = arm(s)
      const child = bone?.children.find((b) => /forearm/i.test(b.name))
      if (!child) continue
      const original = point(child).sub(point(bone)).normalize()
      const dest = new T.Vector3(s === 'L' ? 0.22 : -0.22, -1, 0.08).normalize()
      const q = new T.Quaternion().setFromUnitVectors(original, dest)
      const parent = bone.parent.getWorldQuaternion(new T.Quaternion())
      bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent))
    }
    actor.updateMatrixWorld(true)
    actor.traverse((o) => {
      if (o.isSkinnedMesh) {
        o.skeleton.update()
        o.frustumCulled = false
      }
    })
    const bounds = new T.Box3().setFromObject(actor, true),
      h = bounds.max.y - bounds.min.y
    const center = bounds.getCenter(new T.Vector3())
    actor.position.sub(new T.Vector3(center.x, bounds.min.y, center.z))
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, h * 10)
    const renderer = new T.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true
    })
    renderer.setSize(810, 1080)
    scene.background = new T.Color(0xd8dcdb)
    scene.add(new T.HemisphereLight(0xfff9ef, 0xece0de, 1.65))
    const light = new T.DirectionalLight(0xfff9f2, 1.6)
    light.position.set(3, 5, 5)
    scene.add(light)
    const head = actor.getObjectByName('Bip01_Head') ?? actor.getObjectByName('mixamorigHead')
    if (head) actor.position.z -= point(head).z
    const controls = []
    actor.traverse((mesh) => {
      for (const [name, index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
        const match = name.match(/^AA_VI_(\d\d)_(.+)$/)
        if (match)
          controls.push({
            mesh,
            index,
            slot: Number(match[1]),
            label: match[2]
          })
      }
    })
    const canvas = document.createElement('canvas')
    canvas.width = 810
    canvas.height = 1200
    window.renderTurn = (part, a) => {
      const speech = part === 'speech'
      pivot.rotation.y = speech ? 0 : a
      const face = part !== 'body'
      const slot = Math.floor(a / 24)
      if (speech) {
        const amount = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (a % 24) / 7))
        for (const c of controls) {
          c.mesh.morphTargetInfluences[c.index] = c.slot === slot ? amount : c.slot === slot - 1 ? 1 - amount : 0
        }
      }
      const span = h * (face ? 0.22 : 1.14),
        cy = face ? h - span * 0.42 : h * 0.5
      camera.position.set(0, cy, h * 3)
      Object.assign(camera, {
        left: -span * 0.375,
        right: span * 0.375,
        top: span * 0.5,
        bottom: -span * 0.5
      })
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
      if (speech) {
        const ctx = canvas.getContext('2d')
        ctx.drawImage(renderer.domElement, 0, 0)
        ctx.fillStyle = '#081a1e'
        ctx.fillRect(0, 1080, canvas.width, 120)
        ctx.font = '600 21px monospace'
        ctx.fillStyle = '#a0ebd6'
        ctx.fillText('AVATAR STUDIO   /   DIRECT SPEECH SHAPES', 28, 1121)
        ctx.fillText(String(slot + 1).padStart(2, '0') + ' / 15', 680, 1121)
        ctx.font = '600 36px sans-serif'
        ctx.fillStyle = '#fff'
        ctx.fillText(controls.find((c) => c.slot === slot).label, 28, 1172)
        return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]
      }
      return renderer.domElement.toDataURL('image/jpeg', 0.95).split(',')[1]
    }
    return { height: h, head: head?.name, arm: arm('L')?.name }
  })
  console.log(info)
  const speech = mode === '--speech'
  for (const type of speech ? ['speech'] : ['face', 'body']) {
    const video = speech || mode === '--video'
    const count = speech ? 15 * 24 : video ? 288 : 8
    const proc = video
      ? spawn(
          'ffmpeg',
          [
            '-loglevel',
            'error',
            '-n',
            '-f',
            'image2pipe',
            '-r',
            '24',
            '-c:v',
            'mjpeg',
            '-i',
            '-',
            '-an',
            '-pix_fmt',
            'yuv420p',
            '-c:v',
            'libx264',
            '-threads',
            '3',
            '-crf',
            '15',
            '-movflags',
            '+faststart',
            resolve(output, type + '.mp4')
          ],
          { stdio: ['pipe', 'ignore', 'inherit'] }
        )
      : null
    const done = proc ? once(proc, 'exit') : null
    let data
    for (let i = 0; i < count; i++) {
      if (!speech || i % 24 <= 7)
        data = Buffer.from(
          await page.evaluate(([t, a]) => window.renderTurn(t, a), [type, speech ? i : (i * 2 * Math.PI) / count]),
          'base64'
        )
      if (!speech && i % (count / 8) === 0)
        await writeFile(resolve(output, type + '-' + (i * 360) / count + '.jpg'), data, { mode: 0o600 })
      if (proc && !proc.stdin.write(data)) await once(proc.stdin, 'drain')
    }
    if (proc) {
      proc.stdin.end()
      if ((await done)[0] !== 0) throw Error('Video encoding failed')
    }
  }
} finally {
  await browser.close()
}

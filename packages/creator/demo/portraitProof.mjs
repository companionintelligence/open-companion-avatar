// Generate the same portraits and cuts shown in both pickers from live geometry.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { Buffer } from 'node:buffer'
const dir = dirname(fileURLToPath(import.meta.url))
const out = resolve(process.argv[2] ?? resolve(dir, 'portraits'))
await mkdir(out, { recursive: true })
const app = await build({
  stdin: {
    resolveDir: dir,
    contents: `
import * as T from 'three'
import {createAvatar,readyAvatar,disposeAvatar,people,cuts,poseAvatar} from '../src/index'
import {portraitLight} from '../src/portraitLight'
const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
renderer.shadowMap.enabled=true
const scene=new T.Scene()
const lights=portraitLight(renderer)
scene.add(lights.group)
const camera=new T.PerspectiveCamera(19,1,.01,12)
window.designs={people,cuts}
window.shot=async (r,width,height,yaw,span,expression,mime)=>{
  const model=createAvatar(r)
  await readyAvatar(model)
  scene.add(model)
  poseAvatar(model,.28,'idle',expression)
  model.updateMatrixWorld(true)
  const left=model.getObjectByName('LeftEye').getWorldPosition(new T.Vector3())
  const right=model.getObjectByName('RightEye').getWorldPosition(new T.Vector3())
  const center=left.lerp(right,.5)
  center.y-=span*.095
  center.z-=.054
  if(span>1)center.set(0,.915,0)
  lights.setup(model,span<1)
  camera.position.set(Math.sin(yaw),.042,Math.cos(yaw)).multiplyScalar(span*.5/Math.tan(camera.fov*Math.PI/360)).add(center)
  camera.lookAt(center)
  camera.aspect=width/height
  camera.updateProjectionMatrix()
  // Resolve subpixel hairs into the thumbnail on a transparent background.
  const scale=Math.max(1,Math.min(3,Math.floor(2048/Math.max(width,height))))
  renderer.setSize(width*scale,height*scale)
  renderer.render(scene,camera)
  const thumbnail=document.createElement('canvas')
  thumbnail.width=width
  thumbnail.height=height
  const ctx=thumbnail.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(renderer.domElement,0,0,width,height)
  const bytes=thumbnail.toDataURL(mime,.94)
  scene.remove(model)
  disposeAvatar(model)
  return bytes.split(',')[1]
}
`,
  },
  write: false,
  bundle: true,
  minify: true,
  platform: 'browser',
  target: 'es2022',
})
const browser = await chromium.launch({
  args: [
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
})
try {
  const page = await browser.newPage({ offline: true })
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      console.log(m.text().slice(0, 500))
      if (m.type() === 'error') errors.push(m.text())
    }
  })
  page.on('pageerror', (e) => {
    console.log(e)
    errors.push(e)
  })
  await page.addScriptTag({ content: app.outputFiles[0].text })
  const { people, cuts } = await page.evaluate(() => window.designs)
  async function render(
    name,
    r,
    yaw = -0.24,
    span = 0.365,
    w = 360,
    h = 360,
    exp = 'neutral',
    ext = 'webp',
  ) {
    const data = await page.evaluate(
      (args) => window.shot(...args),
      [r, w, h, yaw, span, exp, 'image/' + ext],
    )
    await writeFile(resolve(out, name + '.' + ext), Buffer.from(data, 'base64'))
    console.log(name)
  }
  for (const { name, recipe } of people) {
    if (process.argv[3] && !process.argv[3].split(',').includes(name)) continue
    const id = 'human-' + name.toLowerCase()
    await render(id, recipe, -0.24, recipe.portrait.cut === 'coils' ? 0.41 : 0.365)
    if (process.argv.includes('--review')) {
      await render(id + '-face', recipe, -0.24, 0.34, 650, 700, 'neutral', 'png')
      await render(id + '-profile', recipe, 1.5, 0.37, 440, 480, 'neutral', 'png')
      await render(id + '-smile', recipe, 0, 0.33, 460, 520, 'smile', 'png')
      await render(id + '-body', recipe, 0.12, 2.08, 412, 816, 'neutral', 'png')
    }
  }
  for (const cut of cuts) {
    if (process.argv[3] && !process.argv[3].split(',').includes('cut-' + cut)) continue
    await render(
      'cut-' + cut,
      {
        ...people[0].recipe,
        portrait: { ...people[0].recipe.portrait, cut },
      },
      -0.47,
      0.39,
      240,
      240,
    )
  }
  if (errors.length) throw Error('Rendering failed')
} finally {
  await browser.close()
}

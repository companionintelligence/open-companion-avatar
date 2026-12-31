// Generate the face landmark → HM08 triangle table from the bundled CC0 rig.
// Offline. Recalibrate only when replacing topology or the local landmark model.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { writeFile } from 'node:fs/promises'
import process from 'node:process'
import { visionFiles } from './vision.mjs'
const dir = fileURLToPath(new URL('.', import.meta.url))
const script = await build({
  stdin: {
    resolveDir: dir,
    contents: `
import {Scene,Vector3,OrthographicCamera,WebGLRenderer,Color} from 'three'
import {people,createAvatar,readyAvatar,disposeAvatar} from '../src/index'
import {humanForm} from '../src/realBody'
import {portraitLight} from '../src/portraitLight'
import {detect} from './photographs'
window.calibrate=async()=>{
 const detector=await detect('face')
 const renderer=new WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
 renderer.setSize(832,832)
 const stage=new Scene(), lights=portraitLight(renderer)
 stage.background=new Color(0xb0aca5)
 stage.add(lights.group)
 const s=.169,cam=new OrthographicCamera(-s,s,s,-s,.1,5)
 const fits=[]
 for(const {recipe:r} of people){
  const config={...r,glasses:false,earrings:'none',portrait:{...r.portrait,cut:'none'}}
  const model=createAvatar(config)
  await readyAvatar(model)
  stage.add(model)
  model.updateMatrixWorld(true)
  const form=humanForm(new Scene(),config),pts=form.points
  const {geometry:g,ids}=form.body()
  const cy=pts[13606*3+1]-.025
  cam.position.set(0,cy,1)
  lights.setup(model,true)
  renderer.render(stage,cam)
  const marks=detector.detect(renderer.domElement).faceLandmarks[0]
  if(!marks)throw Error('Missing calibration face')
  const xy=marks.slice(0,468).map(p=>[(p.x-.5)*2*s,cy+(.5-p.y)*2*s])
  const index=Array.from(g.index.array,i=>ids[i])
  const tris=[]
  for(let i=0;i<index.length;i+=3){
   const row=index.slice(i,i+3)
   if(row.every(id=>pts[id*3+1]>cy-.126 && pts[id*3+2]>pts[13606*3+2]-.055))tris.push(row)
  }
  const depth=xy.map(([x,y])=>{
    let high=-Infinity
    for(const [a,b,c] of tris){
      const x0=pts[c*3],y0=pts[c*3+1]
      const ax=pts[3*a]-x0,ay=pts[3*a+1]-y0,bx=pts[3*b]-x0,by=pts[3*b+1]-y0
      const det=ax*by-ay*bx
      if(det<=1e-13)continue
      const u=((x-x0)*by-(y-y0)*bx)/det,v=(ax*(y-y0)-ay*(x-x0))/det
      if(u>=0&&v>=0&&u+v<=1)high=Math.max(high,pts[3*a+2]*u+pts[3*b+2]*v+pts[3*c+2]*(1-u-v))
    }
    return high
  })
  fits.push({pts,xy,tris,depth})
  g.dispose();disposeAvatar(model)
 }
 // Select the front-facing triangle and barycentric point with the lowest
 // total image error across the nine identities, independent of UV seams.
 const result=[]
 for(let k=0;k<468;k++){
  let best=Infinity,row
  for(const ids of fits[0].tris){
   let aa=0,bb=0,ab=0,at=0,bt=0
   for(const {pts,xy} of fits)for(let j=0;j<2;j++){
     const origin=pts[ids[2]*3+j]
     const a=pts[ids[0]*3+j]-origin,b=pts[ids[1]*3+j]-origin,t=xy[k][j]-origin
     aa+=a*a;bb+=b*b;ab+=a*b;at+=a*t;bt+=b*t
   }
   const det=aa*bb-ab*ab
   if(det<1e-17)continue
   const a=Math.max(0,(bb*at-ab*bt)/det),b=Math.max(0,(aa*bt-ab*at)/det)
   const wa=a/Math.max(1,a+b),wb=b/Math.max(1,a+b),wc=1-wa-wb
   let score=0
   for(const {pts,xy,depth} of fits){
    for(let j=0;j<3;j++){
     const q=wa*pts[3*ids[0]+j]+wb*pts[3*ids[1]+j]+wc*pts[3*ids[2]+j]
     score+=j===2?Math.max(0,Math.max(depth[k],pts[13606*3+2]-.036)-q-.002)**2*.63:(q-xy[k][j])**2
    }
   }
   if(score<best){best=score;row=[...ids,Math.round(wa*10000),Math.round(wb*10000)]}
  }
  result.push(row)
 }
 return result
}`,
  },
  write: false,
  bundle: true,
  platform: 'browser',
  minify: true,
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
  page.on('pageerror', (e) => console.error(e))
  await page.setContent(await visionFiles())
  await page.addScriptTag({ content: script.outputFiles[0].text })
  const data = await page.evaluate(() => window.calibrate())
  if (data.length !== 468 || !data.every((r) => r?.length === 5))
    throw Error('Landmark calibration failed')
  await writeFile(
    process.argv[2] ?? new URL('../real/face-bindings.json', import.meta.url),
    JSON.stringify(data) + '\n',
  )
  console.log('Calibrated', data.length, 'landmarks')
} finally {
  await browser.close()
}

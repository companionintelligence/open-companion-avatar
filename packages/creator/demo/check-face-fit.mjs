// Compare one, three and five training views with extra held-out views.
// With FIT_TURN, fit that video and hold out every supplied photo.
// Input photographs remain local. The default output contains numbers only.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { visionFiles } from './vision.mjs'
import { writeFile } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
const dir = fileURLToPath(new URL('.', import.meta.url))
const app = await build({
  stdin: {
    resolveDir: dir,
    contents: `
import {fitPortrait,evaluateHoldout} from './portraitInput'
import {fitTurn} from './videoFit'
import {checkSkin} from './skinHoldout'
import {capturePerformance,duration} from './recordFace'
import {people,isRecipe} from '../src/index'
import {labScene} from './labScene'
import {sample} from './labData'
window.test=async(shot,name,track,skin)=>{
 const files=Array.from(document.getElementById('images').files)
 const start=people.find(x=>x.name===name).recipe
 const scene=shot?labScene():null
 const results=[]
 const video=document.getElementById('turn').files[0]
 if(track&&!video)throw Error('FIT_TRACK=1 requires FIT_TURN')
 const sizes=video?[0]:files.length>=6?[1,3,5]:[Math.min(5,files.length)]
 const targets=files.slice(sizes.at(-1))
 for(const n of sizes){
  const {recipe,evidence}=video
    ? await fitTurn(start,video,()=>{},new AbortController().signal)
    : await fitPortrait(start,files.slice(0,n),()=>{})
  if(!isRecipe(recipe))throw Error('Fitted recipe rejected')
  const holdouts=[]
  for(const file of targets)holdouts.push(await evaluateHoldout(start,recipe,file))
  const identity=recipe.portrait.identity
  if(identity.version!==2)throw Error('Expected fitted face proportions')
  let performance
  if(track){
    const motion=await capturePerformance(video,()=>{},new AbortController().signal)
    performance={seconds:duration(motion),observed:motion.observed,frames:motion.samples.length,
      peakJaw:Math.max(...motion.samples.map(f=>f.jawOpen??0))}
  }
  if(skin && n===sizes.at(-1)) {
    if(!targets.length)throw Error('FIT_SKIN=1 requires held-out photos')
    const errors=await checkSkin(start,recipe,targets)
    errors.forEach((value,i)=>{holdouts[i].skin=value})
  }
  results.push({n,evidence,holdouts,bytes:JSON.stringify(recipe).length,views:identity.views,performance})
  if(scene&&n===sizes.at(-1)){
    const c=sample(recipe)
    await scene.use(c)
    const canvas=document.createElement('canvas')
    canvas.width=1380;canvas.height=540
    const ctx=canvas.getContext('2d')
    for(let k=0;k<3;k++){
      const shot=document.createElement('canvas')
      shot.width=460;shot.height=540
      scene.pose(c,'head');scene.draw(shot,c,[-38,0,45][k],1.32,true)
      ctx.drawImage(shot,k*460,0)
    }
    window.preview=canvas.toDataURL('image/png').split(',')[1]
  }
 }
 scene?.dispose()
 return results
}
`,
  },
  platform: 'browser',
  write: false,
  minify: true,
  bundle: true,
})
const files = process.argv.slice(2)
if (!files.length)
  throw Error('Pass a front photo, four additional portraits and one or more withheld photos.')
const browser = await chromium.launch({
  args: [
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
})
try {
  const p = await browser.newPage({ offline: true })
  const errors = []
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Unexpected network request')
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 140))
  })
  await p.setContent(
    (await visionFiles()) + '<input id="turn" type="file"><input id="images" type="file" multiple>',
  )
  await p.addScriptTag({ content: app.outputFiles[0].text })
  if (process.env.FIT_TURN) await p.setInputFiles('#turn', process.env.FIT_TURN)
  await p.setInputFiles('#images', files)
  const report = await p.evaluate(
    ([shot, name, track, skin]) => window.test(shot, name, track, skin),
    [
      !!process.env.FIT_PREVIEW,
      process.env.FIT_PERSON ?? 'Leila',
      process.env.FIT_TRACK === '1',
      process.env.FIT_SKIN === '1',
    ],
  )
  if (process.env.FIT_TRACK === '1' && !report[0]?.performance?.observed)
    throw Error('No performance samples tracked')
  if (errors.length) throw Error(errors.join('\n'))
  console.log(JSON.stringify(report, null, 2))
  if (process.env.FIT_PREVIEW)
    await writeFile(
      process.env.FIT_PREVIEW,
      Buffer.from(await p.evaluate(() => window.preview), 'base64'),
    )
} finally {
  await browser.close()
}

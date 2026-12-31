// Build a synthetic, speech-free calibration stream locally. Its pictures
// are never shown and never leave this machine.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

export function fixture() {
  const args = [
    '-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=448x448:rate=25',
    '-frames:v','16','-an','-c:v','libx264','-pix_fmt','yuv444p','-crf','14',
    '-tune','zerolatency','-preset','veryfast','-x264-params',
    'aud=1:keyint=48:min-keyint=48:scenecut=0:bframes=0:rc-lookahead=0:sync-lookahead=0:ref=1:threads=1',
    '-f','h264','pipe:1'
  ]
  const job=spawnSync('ffmpeg',args,{timeout:30000,maxBuffer:2**20})
  if(job.error)throw job.error
  assert.equal(job.status,0,'ffmpeg with libx264 is required')
  const data=job.stdout
  // libx264 emits a four-byte Annex B start code before each delimiter.
  const aud=Buffer.from([0,0,0,1,9])
  const starts=[]
  for(let i=data.indexOf(aud);i>=0;i=data.indexOf(aud,i+aud.length))starts.push(i)
  assert.equal(starts.length,16)
  assert.equal(starts[0],0)
  return starts.map((offset,i)=>data.subarray(offset,starts[i+1]??data.length))
}

export function packet(unit,seq,overrides={}){
  const h={event:'frame',id:'synthetic',seq,pts_ms:seq*40,level:87,aperture:0.031,
    transport:'h264',bytes:unit.length,...overrides}
  return Buffer.concat([Buffer.from(JSON.stringify(h)+'\n'),unit])
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const frames=fixture()
  writeFileSync(new URL('probe.bin',import.meta.url),Buffer.concat(frames.map((b,i)=>packet(b,i))),{mode:0o600})
  console.log('Generated 16 local synthetic AVC frames.')
}

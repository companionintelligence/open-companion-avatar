// A true pipe test. No sockets or server credentials, no recordings.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture, packet } from './make-probe.mjs'

const decoder = fileURLToPath(new URL('native-relay',import.meta.url))
const frames = fixture()
const encode = (h,b=Buffer.alloc(0))=>Buffer.concat([Buffer.from(JSON.stringify({bytes:b.length,...h})+'\n'),b])
const cancel = encode({event:'cancel',id:'synthetic'})
const ready = encode({event:'ready',id:'synthetic'})
const done = encode({event:'end',id:'synthetic',frames:16})
const first = packet(frames[0],0)
const launch=()=>{
  const child=spawn(decoder,[],{stdio:['pipe','pipe','ignore'],timeout:30000,killSignal:'SIGKILL'})
  child.stdin.on('error',()=>{})
  return child
}
const worker=launch()
const closed=once(worker,'close')
let buffered=Buffer.alloc(0)
const messages=worker.stdout[Symbol.asyncIterator]()
async function receive(){
  for(;;) {
    const e=buffered.indexOf(10)
    if(e>=0){
      const header=JSON.parse(buffered.subarray(0,e))
      const stop=e+1+header.bytes
      if(buffered.length>=stop) {
        const body=buffered.subarray(e+1,stop)
        buffered=buffered.subarray(stop)
        return [header,body]
      }
    }
    const part=await messages.next()
    assert.equal(part.done,false)
    buffered=Buffer.concat([buffered,part.value])
  }
}
const verify=async i=>{
  const [h,jpeg]=await receive()
  assert.equal(h.event,'frame')
  assert.equal(h.id,'synthetic')
  assert.equal(h.seq,i)
  assert.equal(h.pts_ms,40*i)
  assert.equal(h.aperture,0.031)
  assert.equal(h.hop_bytes,frames[i].length)
  assert.equal(h.transport,undefined)
  assert.equal(h.level,undefined)
  assert.ok(Number.isFinite(h.relay_ms)&&h.relay_ms>=0)
  assert.equal(jpeg.readUInt16BE(),0xffd8)
  assert.equal(jpeg.readUInt16BE(jpeg.length-2),0xffd9)
  return jpeg
}
try{
  worker.stdin.write(ready)
  for(let i=0;i<first.length;i+=37)worker.stdin.write(first.subarray(i,i+37))
  assert.equal((await receive())[0].event,'ready')
  // The opening picture must arrive before any following frame or EOF.
  const jpeg=await verify(0)
  worker.stdin.write(cancel)
  worker.stdin.write(encode({event:'frame',id:'direct',seq:0,pts_ms:0},jpeg))
  assert.equal((await receive())[0].event,'cancel')
  assert.deepEqual((await receive())[1],jpeg)
  worker.stdin.write(ready)
  assert.equal((await receive())[0].event,'ready')
  for(let i=0;i<frames.length;i++){
    worker.stdin.write(packet(frames[i],i))
    await verify(i)
  }
  worker.stdin.end(done)
  assert.equal((await receive())[0].frames,frames.length)
  assert.equal((await closed)[0],0)
  assert.equal(buffered.length,0)
}finally{if(worker.exitCode===null)worker.kill('SIGKILL')}

const bad=[
  first.subarray(0,-1),packet(frames[0],0,{level:200}),packet(frames[1],1),
  packet(frames[0],0,{pts_ms:40}),packet(frames[0],0,{transport:'unknown'}),
  packet(frames[0],0,{bytes:1048577}),packet(Buffer.of(1,2,3),0),
  Buffer.concat([first,first]),Buffer.concat([first,cancel,packet(frames[1],1)]),
  Buffer.concat([first,packet(frames[1],1,{id:'another'})])
]
for(const payload of bad) {
  const p=launch()
  const exit=once(p,'close')
  p.stdout.resume()
  p.stdin.end(payload)
  assert.equal((await exit)[0],1)
}
console.log('16 AVC packets, first frame before EOF, cancel, JPEG passthrough and 10 malformed inputs passed.')

// A separate decoder process works on a fixed synthetic clip. This must not
// queue pictures on the actual stream or delay the speech worker.
import {spawn} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'

export async function probe(){
  const elapsed=performance.now()
  try {
    const bytes=await readFile(new URL('probe.bin',import.meta.url))
    if(bytes.length>2**20)throw Error()
    const wire=await new Promise((resolve,reject)=>{
      const p=spawn(fileURLToPath(new URL('native-relay',import.meta.url)),[],{
        stdio:['pipe','pipe','ignore'],timeout:1800,killSignal:'SIGKILL'})
      const data=[]
      let received=0
      p.stdout.on('data',chunk=>{
        received+=chunk.length
        if(received>5*2**20){ p.kill('SIGKILL');return }
        data.push(chunk)
      })
      p.once('error',reject)
      p.stdin.once('error',reject)
      p.once('close',code=>code===0?resolve(Buffer.concat(data)):reject(Error()))
      p.stdin.end(bytes)
    })
    const frames=[]
    let i=0
    while(i<wire.length) {
      const end=wire.indexOf(10,i)
      if(end<0)throw Error()
      const m=JSON.parse(wire.toString('utf8',i,end))
      if(!Number.isSafeInteger(m.bytes)||m.bytes<0||m.bytes>2**20)throw Error()
      i=end+1+m.bytes
      if(m.event==='frame'){
        if(!Number.isFinite(m.relay_ms)||m.seq!==frames.length)throw Error()
        frames.push(m.relay_ms)
      }
    }
    if(frames.length!==16||i!==wire.length)throw Error()
    const wall_ms=Math.round(performance.now()-elapsed)
    const peak_ms=Math.max(...frames)
    const mean_ms=Math.round(frames.reduce((a,b)=>a+b,0)*100/16)/100
    return {status:wall_ms<=450&&mean_ms<=14&&peak_ms<=45?'pass':'busy',wall_ms,mean_ms,peak_ms}
  }catch{
    return {status:'unavailable'}
  }
}

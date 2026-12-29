import {diagnostics} from './transport.mjs'

// Keep a busy host off the AVC path until a local dry run succeeds. A fresh
// calibration never delays an audio reply, even if the probe process stalls.
export class Adaptive {
  #grade={status:'pending'}
  #run
  #epoch=0
  #avoid=new Set()
  #cooldown=0
  #failures=0
  constructor(run){
    this.#run=run
    this.#calibrate()
  }
  #calibrate(){
    const id=++this.#epoch
    this.#grade={status:'pending'}
    this.#run().then(value=>{if(id===this.#epoch)this.#grade=value},
      ()=>{if(id===this.#epoch)this.#grade={status:'unavailable'}})
  }
  choose(edge,actor){
    return edge===448 && this.#grade.status==='pass' && !this.#avoid.has(actor) ? 'avc' : 'jpeg'
  }
  end(mode,packets,edge,actor) {
    const data=diagnostics(packets)
    const sample=this.#grade
    let decision='steady'
    if(edge!==448)decision='size_requires_jpeg'
    else if(data.frames<8)decision='short_turn'
    else if(mode==='avc') {
      const inefficient=data.wire_bytes>data.decoded_bytes
      if(inefficient)this.#avoid.add(actor)
      const stressed=data.relay_peak_ms>100 ||
        (data.relay_over_40>=2 && (data.relay_p95_ms>24 || data.excess_p95_ms>40))
      if(stressed){
        this.#grade={status:'pressure'}
        this.#cooldown=2**Math.min(++this.#failures,3)
        decision='relay_pressure'
      } else if(inefficient)decision='jpeg_is_smaller'
      else this.#failures=0
    } else if(this.#grade.status!=='pass') {
      if(this.#grade.status==='pending')decision='probe_pending'
      else if(--this.#cooldown<=0 || (data.worst_lag_ms>40 && data.excess_p95_ms>40)){
        this.#calibrate()
        this.#cooldown=2**Math.min(++this.#failures,3)
        decision='probe_compression'
      } else decision='relay_cooldown'
    } else if(this.#avoid.has(actor))decision='jpeg_is_smaller'
    else decision='probe_passed'
    return {policy:2,calibration:sample,transport_mode:mode,
      next_mode:this.choose(edge,actor),decision,transport:data}
  }
}

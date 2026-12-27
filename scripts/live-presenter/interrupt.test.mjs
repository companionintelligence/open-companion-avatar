import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ReplyPlayback } from './interrupt.mjs'
function build(){
  const turn=new ReplyPlayback('current')
  turn.record('Please check.',0,24000)
  turn.record('Additional details.',24000,12000)
  return turn
}
test('closed connection and stale packets cannot interrupt a different turn',()=>{
 const t=build()
 assert.equal(t.interrupt({id:'earlier',heardSamples:100}),false)
 assert.equal(t.finish(),null)
 assert.equal(t.interrupt({id:'current',heardSamples:25555}),true)
 assert.equal(t.interrupt({id:'current',heardSamples:0}),false)
 assert.equal(t.record('Late',36000,32000),false)
 assert.deepEqual(t.finish(),{history:'Please check. [Interrupted by visitor]',ack:{event:'interrupted',id:'current'}})
 assert.equal(t.finish(),null)
})
test('a cut before the first phrase never injects unheard text',()=>{
 for(const n of [0, 23999]){
  const t=build()
  t.interrupt({id:'current',heardSamples:n})
  assert.equal(t.finish().history,'[Interrupted by visitor]')
 }
})
test('sample counts, sequence and history are bounded',()=>{
 for(const n of [-1, Infinity, .4, '1', undefined]){
  assert.throws(()=>build().interrupt({id:'current',heardSamples:n}))
 }
 const t=build()
 assert.throws(()=>t.record('gap',36400,200))
 t.record('a'.repeat(1000),36000,1)
 t.interrupt({id:'current',heardSamples:100000})
 assert.ok(t.finish().history.length<600)
})

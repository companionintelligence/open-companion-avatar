import {test} from 'node:test'
import assert from 'node:assert/strict'
import {guideGate} from './guide-gate.mjs'
import {homeGuide} from './home-guide.mjs'

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

test('the first microphone submission waits for verified public context', async () => {
 const gate=guideGate()
 assert.equal(await gate.ready(),false)
 const barrier=deferred()
 gate.start(()=>barrier.promise)
 let forwarded=0
 const speech=gate.ready().then(ok=>{if(ok)forwarded++})
 await Promise.resolve()
 assert.equal(forwarded,0)
 barrier.resolve({publicTokens:120})
 await speech
 assert.equal(forwarded,1)
 gate.clear()
 assert.equal(await gate.ready(),false)
})
test('a failed, replaced or aborted session cannot reuse a pending preparation', async () => {
 const gate=guideGate()
 for(const proof of [false,null,{}, {publicTokens:0}, {publicTokens:1.5}, {publicTokens:'1'}]){
   await gate.start(()=>proof)
   assert.equal(await gate.ready(),false)
 }
 const barrier=deferred()
 gate.start(()=>barrier.promise)
 const first=gate.ready()
 await gate.start(()=>{throw Error('transport')})
 barrier.resolve({publicTokens:100})
 assert.equal(await first,false)
 assert.equal(await gate.ready(),false)
 const controller=new AbortController()
 await gate.start(()=>({publicTokens:150}))
 controller.abort()
 assert.equal(await gate.ready(controller.signal),false)
})
test('the public scene is a fixture and no private read is implied', () => {
 assert.match(homeGuide,/virtual home/)
 assert.match(homeGuide,/lack access to private data/)
 assert.doesNotMatch(homeGuide,/@|https?:|\.wav|localhost|demo-2/)
})

test('disconnect invalidates a verified guide and any in-flight approval', async () => {
  const gate = guideGate()
  const pending = deferred()
  gate.start(() => pending.promise)
  const allowed = gate.ready()
  gate.clear()
  pending.resolve({publicTokens: 1})
  assert.equal(await allowed, false)
  assert.equal(await gate.ready(), false)
})

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'
import { attach, persona, warmupPresenter } from './session.mjs'
import { prepareVoice, waitForVoice } from './startup.mjs'

const first = 'What is in the archive?'
const second = 'What do the reels do?'
const boot = { op: 'boot', name: 'sasha' }
const clip = { bytes: Buffer.alloc(480, 5), timings: { visemes: ['aa'] } }

// The socket and all three workers stay in process. A single event-loop tick
// drains the promise chains unless a test deliberately holds a worker open.
function fixture({
  pocket = false,
  inference,
  renderer,
  questions = [first, second],
  model = () => ['Tape drives.', 'Watch the reels.'],
  synthesize = () => clip,
  recognize = () => questions.shift()
} = {}) {
  const ws = new EventEmitter()
  const packets = [],
    prompts = [],
    reports = [],
    signals = []
  ws.readyState = 1
  ws.bufferedAmount = 0
  ws.send = (data) => packets.push(JSON.parse(data))
  ws.close = (code, reason) => {
    ws.readyState = 3
    ws.closed = { code, reason }
    ws.emit('close')
  }
  attach(ws, {
    pocket,
    inference,
    renderer,
    recognize,
    synthesize,
    answer(messages, signal) {
      prompts.push(messages)
      signals.push(signal)
      return model(messages, signal)
    },
    report: (row) => reports.push(row)
  })
  const control = (msg) => ws.emit('message', Buffer.from(JSON.stringify(msg)), false)
  const audio = (size = 8000) => ws.emit('message', Buffer.alloc(size), true)
  const begin = (op = boot) => {
    control(op)
    const ready = packets.at(-1)
    assert.equal(ready?.event, 'ready')
    assert.equal(ready.renderer, 'gaussian')
    assert.ok(ready.id)
    return ready.id
  }
  return {
    ws,
    packets,
    prompts,
    reports,
    signals,
    control,
    audio,
    begin,
    next: () => begin({ op: 'next' }),
    events: () => packets.map((p) => p.event)
  }
}

test('streams timed 24 kHz PCM in order and retains the complete reply for a follow-up', async () => {
  const s = fixture()
  const id = s.begin()
  s.audio()
  await flush()
  assert.deepEqual(s.events(), ['intro', 'ready', 'heard', 'speech', 'speech', 'end', 'spoken'])
  assert.equal(s.packets[0].canInterrupt, true)
  assert.ok(s.packets.slice(1).every((row) => row.id === id))
  assert.equal(s.packets[2].text, first)
  for (const [seq, row] of s.packets.slice(3, 5).entries()) {
    assert.equal(row.seq, seq)
    assert.equal(row.offset, seq * 240)
    assert.equal(row.rate, 24000)
    assert.deepEqual(row.timings, clip.timings)
    assert.deepEqual(Buffer.from(row.pcm, 'base64'), clip.bytes)
  }
  assert.equal(s.reports[0].phrases, 2)
  assert.equal(s.reports[0].localSafety, false)
  assert.notEqual(s.next(), id)
  s.audio()
  await flush()
  assert.deepEqual(s.prompts[1], [
    { role: 'system', content: persona },
    { role: 'user', content: first },
    { role: 'assistant', content: 'Tape drives. Watch the reels.' },
    { role: 'user', content: second }
  ])
  assert.equal(s.packets.at(-1).event, 'spoken')
})

test('interrupt while generating aborts the model and drops even a late, uncancellable phrase', async () => {
  const gate = Promise.withResolvers()
  const s = fixture({
    async *model(messages) {
      if (messages.at(-1).content === first) {
        yield 'First sentence.'
        await gate.promise
        yield 'Stale sentence.'
      } else yield 'New answer.'
    }
  })
  const id = s.begin()
  s.audio()
  await flush()
  assert.equal(s.packets.at(-1).event, 'speech')
  s.control({ op: 'interrupt', id, heardSamples: 239 })
  assert.equal(s.signals[0].aborted, true)
  assert.deepEqual(s.packets.at(-1), { event: 'interrupted', id })
  const next = s.next()
  s.audio()
  gate.resolve()
  await flush()
  assert.deepEqual(s.events().slice(4), ['interrupted', 'ready', 'heard', 'speech', 'end', 'spoken'])
  assert.ok(s.packets.slice(5).every((row) => row.id === next))
  assert.equal(s.packets.at(-3).text, 'New answer.')
  assert.equal(s.prompts[1][2].content, '[Interrupted by visitor]')
  assert.equal(s.reports.length, 1)
})

test('interrupt after spoken keeps only phrases actually heard, once', async () => {
  const s = fixture()
  const id = s.begin()
  s.audio()
  await flush()
  assert.equal(s.packets.at(-1).event, 'spoken')
  s.control({ op: 'interrupt', id, heardSamples: 300 })
  assert.deepEqual(s.packets.at(-1), { event: 'interrupted', id })
  s.next()
  s.audio()
  await flush()
  assert.deepEqual(s.prompts[1].slice(1), [
    { role: 'user', content: first },
    { role: 'assistant', content: 'Tape drives. [Interrupted by visitor]' },
    { role: 'user', content: second }
  ])
})

test('an urgent turn uses the local reply and never reaches the model or later history', async () => {
  const urgent = 'I was stabbed'
  const s = fixture({ questions: [urgent, second] })
  s.begin()
  s.audio()
  await flush()
  assert.equal(s.prompts.length, 0)
  assert.equal(s.reports[0].localSafety, true)
  assert.equal(s.packets.find((row) => row.event === 'speech').text, urgentReply(urgent).response)
  s.next()
  s.audio()
  await flush()
  assert.deepEqual(s.prompts, [
    [
      { role: 'system', content: persona },
      { role: 'user', content: second }
    ]
  ])
})

test('closing during synthesis aborts playback and discards delayed speech', async () => {
  const speech = Promise.withResolvers()
  const s = fixture({ synthesize: () => speech.promise })
  s.begin()
  s.audio()
  await flush()
  s.ws.emit('close')
  assert.equal(s.signals[0].aborted, true)
  speech.resolve(clip)
  await flush()
  assert.deepEqual(s.events(), ['intro', 'ready', 'heard'])
  assert.deepEqual(s.reports, [])
})

for (const [name, action] of [
  ['audio before boot', (s) => s.audio()],
  [
    'duplicate boot',
    (s) => {
      s.begin()
      s.control(boot)
    }
  ],
  [
    'next before audio',
    (s) => {
      s.begin()
      s.control({ op: 'next' })
    }
  ],
  [
    'two simultaneous utterances',
    (s) => {
      s.begin()
      s.audio()
      s.audio()
    }
  ],
  [
    'a stale interruption',
    (s) => {
      s.begin()
      s.audio()
      s.control({ op: 'interrupt', id: 'wrong', heardSamples: 0 })
    }
  ],
  [
    'negative playback position',
    (s) => {
      const id = s.begin()
      s.audio()
      s.control({ op: 'interrupt', id, heardSamples: -1 })
    }
  ],
  ['malformed JSON', (s) => s.ws.emit('message', Buffer.from('{'), false)],
  ['oversized control', (s) => s.control({ ...boot, extra: 'x'.repeat(1024) })],
  ...[7998, 8001, 640002].map((size) => [
    `invalid PCM length ${size}`,
    (s) => {
      s.begin()
      s.audio(size)
    }
  ])
]) {
  test('rejects ' + name + ' and ignores subsequent packets', async () => {
    const s = fixture()
    action(s)
    assert.deepEqual(s.ws.closed, {
      code: 1011,
      reason: 'Presenter unavailable'
    })
    const count = s.packets.length
    s.control(boot)
    s.audio()
    await flush()
    assert.equal(s.packets.length, count)
    assert.equal(s.prompts.length, 0)
  })
}

for (const [name, options] of [
  ['blank transcript', { recognize: () => '   ' }],
  ['oversized transcript', { recognize: () => 'x'.repeat(801) }],
  ['empty answer', { model: () => [] }],
  ['missing visemes', { synthesize: () => ({ ...clip, timings: { visemes: [] } }) }],
  ['odd PCM byte count', { synthesize: () => ({ ...clip, bytes: Buffer.alloc(3) }) }]
]) {
  test('rejects ' + name + ' without emitting speech', async () => {
    const s = fixture(options)
    s.begin()
    s.audio()
    await flush()
    assert.deepEqual(s.ws.closed, {
      code: 1011,
      reason: 'Presenter unavailable'
    })
    assert.ok(!s.events().includes('speech'))
    assert.deepEqual(s.reports, [])
  })
}

test('a silent clip prompts a local retry without altering the last exchange', async () => {
  const s = fixture({ questions: [first, null, second] })
  s.begin()
  s.audio()
  await flush()
  s.next()
  s.audio()
  await flush()
  assert.equal(s.packets.at(-1).event, 'spoken')
  assert.match(s.packets.at(-3).text, /try again/)
  assert.equal(s.prompts.length, 1)
  s.next()
  s.audio()
  await flush()
  assert.deepEqual(
    s.prompts[1].slice(1).map((m) => m.content),
    [first, 'Tape drives. Watch the reels.', second]
  )
})

test('Halo primes voice and safety while recognition loads, then waits for both workers', async () => {
  const recognition = Promise.withResolvers()
  const speech = Promise.withResolvers()
  const model = Promise.withResolvers()
  const events = []
  const signal = new AbortController().signal
  const profile = { model: 'test' }
  const ready = prepareVoice(
    {
      asr: { ready: recognition.promise },
      tts: { ready: Promise.resolve() },
      llm: {
        resident: (s) => {
          assert.equal(s, signal)
          return model.promise
        }
      },
      synthesize(text, s) {
        assert.equal(s, signal)
        assert.equal(text, 'Welcome to the museum.')
        events.push('voice')
        return speech.promise
      },
      urgentReply: () => events.push('safety')
    },
    signal
  ).then((result) => {
    events.push('ready')
    return result
  })
  await flush()
  assert.deepEqual(events, ['safety'])
  model.resolve(profile)
  await flush()
  assert.deepEqual(events, ['safety', 'voice'])
  speech.resolve()
  await flush()
  assert.deepEqual(events, ['safety', 'voice'])
  recognition.resolve()
  assert.equal(await ready, profile)
  assert.deepEqual(events, ['safety', 'voice', 'ready'])
})

for (const failure of ['model', 'asr', 'tts', 'voice', 'safety', 'expired']) {
  test('startup stays closed when a dependency fails: ' + failure, async () => {
    const controller = new AbortController()
    function step(which) {
      if (failure === which) throw Error(failure)
    }
    if (failure === 'expired') controller.abort(Error(failure))
    await assert.rejects(
      prepareVoice(
        {
          asr: { ready: Promise.resolve().then(() => step('asr')) },
          tts: { ready: Promise.resolve().then(() => step('tts')) },
          llm: { resident: async () => step('model') },
          synthesize: () => step('voice'),
          urgentReply: () => step('safety')
        },
        controller.signal
      ),
      new RegExp(failure)
    )
  })
}

test('optional early page loading gates conversational upgrades on all voice dependencies', async () => {
  for (const ok of [true, false]) {
    const boot = Promise.withResolvers()
    const decisions = []
    const verify = waitForVoice(boot.promise)
    assert.equal(verify.length, 2)
    verify({}, (...args) => decisions.push(args))
    await flush()
    assert.deepEqual(decisions, [])
    if (ok) boot.resolve()
    else boot.reject(Error('unavailable'))
    await flush()
    assert.deepEqual(decisions, [ok ? [true] : [false, 503]])
  }
})

test('an exhibit receives a timed answer without pretending to hear speech', async () => {
  const s = fixture({ recognize: () => assert.fail('no microphone for a selection') })
  const id = s.begin()
  assert.equal(s.packets[0].exhibits, true)
  s.control({ op: 'exhibit', id, target: 'tape' })
  await flush()
  assert.deepEqual(s.events(), ['intro', 'ready', 'speech', 'speech', 'end', 'spoken'])
  assert.match(s.prompts[0].at(-1).content, /tape reel/)
  const again = s.next()
  s.control({ op: 'exhibit', id: again, target: 'console' })
  await flush()
  assert.equal(s.prompts[1][2].content, 'Tape drives. Watch the reels.')
  assert.match(s.prompts[1].at(-1).content, /console/)
})

test('rejects unknown, stale and repeated exhibit selections', () => {
  for (const failure of ['unknown', 'stale', 'busy']) {
    const s = fixture()
    const id = s.begin()
    if (failure === 'busy') s.control({ op: 'exhibit', id, target: 'console' })
    s.control({ op: 'exhibit', id: failure === 'stale' ? 'old' : id,
      target: failure === 'unknown' ? '__proto__' : 'tape' })
    assert.equal(s.ws.readyState, 3)
  }
})

test('only a server-selected pool route changes the private presenter handshake', () => {
  const local = fixture()
  local.begin({ ...boot, via: 'pool' })
  assert.equal(local.packets[0].via, 'dedicated')
  const hub = fixture({ inference: 'pool' })
  hub.begin({ ...boot, via: 'dedicated' })
  assert.equal(hub.packets[0].via, 'pool')
})

test('June keeps her own identity for follow-ups and never requests a Sasha portrait', async () => {
  const s = fixture({ renderer: { ready: true, idle: 'wrong identity' } })
  s.control({ op: 'boot', name: 'june', hotJoin: true })
  for (let i = 0; i < 2; i++) {
    if (i) s.control({ op: 'next' })
    assert.equal(s.packets.at(-1).renderer, 'rig')
    s.audio()
    await flush()
    assert.match(s.prompts[i][0].content, /^You are June,/)
    assert.doesNotMatch(s.prompts[i][0].content, /Strix Halo/)
    assert.match(s.prompts[i][0].content, /no search tools/)
    assert.equal(s.packets.at(-1).event, 'spoken')
  }
  assert.equal(s.events().includes('idle'), false)
  assert.equal(s.events().filter((v) => v === 'speech').length, 4)
})

test('the optional readiness turn overlaps workers and gates acceptance', async () => {
  const warm = Promise.withResolvers()
  const rec = Promise.withResolvers()
  const events = []
  const ready = prepareVoice({
    llm: { resident: () => 'pool' }, asr: { ready: rec.promise }, tts: { ready: Promise.resolve() },
    urgentReply: () => {}, synthesize: () => events.push('speech'),
    warmup() { events.push('probe'); return warm.promise }
  }, AbortSignal.timeout(3000))
  waitForVoice(ready)({}, ok => events.push(ok))
  await flush()
  assert.deepEqual(events, ['probe', 'speech'])
  rec.resolve()
  await flush()
  assert.equal(events.length, 2)
  warm.reject(Error('unverified'))
  await assert.rejects(ready, /unverified/)
  assert.deepEqual(events, ['probe', 'speech', false])
})

for (const failure of ['none', 'catalog', 'recognizer', 'tts', 'safety', 'probe']) {
  test('private Hub boot can overlap Kokoro but gates every dependency: ' + failure, async () => {
    const catalog = Promise.withResolvers()
    const recognizer = Promise.withResolvers()
    const tts = Promise.withResolvers()
    const safety = Promise.withResolvers()
    const probe = Promise.withResolvers()
    const calls = []
    const marks = []
    const decisions = []
    const ready = prepareVoice(
      {
        llm: { resident: () => catalog.promise },
        asr: { ready: recognizer.promise },
        tts: { ready: Promise.resolve() },
        urgentReply: () => safety.promise,
        synthesize(text) {
          calls.push(text)
          return tts.promise
        },
        warmup: () => probe.promise,
        overlapCatalog: true,
        mark: label => marks.push(label)
      },
      AbortSignal.timeout(3000)
    )
    waitForVoice(ready)({}, (...args) => decisions.push(args))
    await flush()
    assert.deepEqual(calls, ['Welcome to the museum.'])
    assert.deepEqual(decisions, [])
    const stages = { catalog, recognizer, tts, safety, probe }
    const pending = failure === 'none' ? 'catalog' : failure
    for (const [stage, task] of Object.entries(stages)) {
      if (stage !== pending) task.resolve()
    }
    await flush()
    assert.deepEqual(decisions, [])
    assert.equal(marks.length, 4)
    if (failure === 'none') {
      catalog.resolve({ via: 'pool' })
      assert.deepEqual(await ready, { via: 'pool' })
      assert.deepEqual(decisions, [[true]])
      assert.deepEqual(marks.sort(), ['asrReadyMs', 'hubVerifiedMs', 'modelCheckMs', 'safetyReadyMs', 'ttsReadyMs'])
    } else {
      stages[failure].reject(Error(failure))
      await assert.rejects(ready, new RegExp(failure))
      assert.deepEqual(decisions, [[false, 503]])
      assert.equal(marks.length, 4)
    }
  })
}

test('expired startup never submits a readiness request', async () => {
  const calls = []
  await assert.rejects(
    prepareVoice(
      {
        llm: { resident: () => calls.push('catalog') },
        asr: { ready: Promise.resolve() },
        tts: { ready: Promise.resolve() },
        urgentReply: () => calls.push('safety'),
        synthesize: () => calls.push('voice'),
        warmup: () => calls.push('probe')
      },
      AbortSignal.abort(Error('expired'))
    ),
    /expired/
  )
  assert.deepEqual(calls, [])
})

test('bind opt-in Pocket guides to fixed voices and keep Sasha video out of their turns', async () => {
  for (const [name,voice] of [['mara','af_heart'],['leo','am_michael']]) {
    const voices=[]
    const s=fixture({pocket:true,renderer:{ready:true,idle:'wrong identity'},synthesize:(_text,_signal,key)=>{
      voices.push(key)
      return clip
    }})
    s.control({op:'boot',name,flash:true,voice:'arbitrary',prompt:'untrusted',hotJoin:true})
    for (const i of [1,2]){
      if (i===2)s.control({op:'next'})
      assert.equal(s.packets.at(-1).renderer,'rig')
      s.audio()
      await flush()
      const guide=s.prompts.at(-1)[0].content
      assert.match(guide,new RegExp('You are '+name,'i'))
      assert.ok(!guide.includes('untrusted'))
    }
    assert.deepEqual(voices,Array(4).fill(voice))
    assert.ok(!s.events().includes('idle'))
  }
})

test('reject Pocket without the worker flag and reject unknown presenter IDs',()=>{
  for(const [pocket,name] of [[false,'mara'],[false,'leo'],[true,'../mara']]){
    const s=fixture({pocket})
    s.control({op:'boot',name})
    assert.equal(s.ws.closed?.code,1011)
  }
})

test('Hub warmup uses the same fixed prefix as the first live turn for each presenter', async () => {
  for (const name of ['june', 'sasha', 'mara', 'leo']) {
    const options = { inference: 'pool', pocket: ['mara', 'leo'].includes(name) }
    const signal = AbortSignal.timeout(3000)
    const calls = []
    await warmupPresenter({ warmup: (...args) => calls.push(args) }, name, options, signal)
    const s = fixture(options)
    s.control({ op: 'boot', name, prompt: 'untrusted', voice: 'untrusted' })
    s.audio()
    await flush()
    const system = s.prompts[0][0]
    assert.equal(system.role, 'system')
    assert.deepEqual(calls, [[system.content, signal]])
    assert.match(system.content, new RegExp('^You are ' + name + ',', 'i'))
    assert.ok(!system.content.includes('untrusted'))
  }
})

test('disabled presenters and non-Hub routes cannot send a warmup', async () => {
  const calls = []
  const llm = { warmup: (...args) => calls.push(args) }
  for (const name of ['mara', 'leo']) {
    await assert.rejects(warmupPresenter(llm, name, { inference: 'pool', pocket: false }), /disabled/)
    await assert.rejects(warmupPresenter(llm, name, { inference: 'dedicated', pocket: true }), /Hub pool/)
  }
  for (const name of ['../mara', 'Sasha', 'constructor', '']) {
    await assert.rejects(warmupPresenter(llm, name, { inference: 'pool', pocket: true }), /Unknown/)
  }
  assert.deepEqual(calls, [])
})

test('a failed Pocket Hub probe cannot open the readiness gate', async () => {
  const llm = { warmup: async () => { throw Error('Missing placement receipt') } }
  await assert.rejects(
    warmupPresenter(llm, 'mara', { inference: 'pool', pocket: true }),
    /Missing placement receipt/
  )
})

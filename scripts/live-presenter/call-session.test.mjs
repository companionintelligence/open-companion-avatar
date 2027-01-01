import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { serveCall } from './call-session.mjs'

const model = 'gemma4:e4b'
const pcm = Buffer.alloc(24000, 3).toString('base64')
const show = { details: { format: 'gguf' } }
const row = (content, done = false) =>
  JSON.stringify({ model, message: { role: 'assistant', content }, done }) + '\n'

function call(t, opts = {}) {
  const sent = [],
    requests = []
  let portrait,
    closed = 0
  const ws = Object.assign(new EventEmitter(), {
    readyState: 1,
    bufferedAmount: 0,
    send: (value) => sent.push(Buffer.isBuffer(value) ? value : JSON.parse(value)),
    close() {
      this.readyState = 3
      this.emit('close')
    },
  })
  t.after(() => ws.close())
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body)
    requests.push({ url, init, body })
    if (url.endsWith('/show')) return Response.json(opts.show?.() ?? show)
    if (url.endsWith('/generate'))
      return Response.json({
        model,
        done: true,
        done_reason: 'load',
        response: '',
      })
    return (
      opts.chat?.(init.signal) ?? new Response(row('Two plus two is four. ') + row('Try another one!', true))
    )
  })
  const renderer = {
    transcribe: async () => 'What is two plus two?',
    speak: async (_text, audio) => audio(pcm),
    close: () => closed++,
    ...opts.renderer,
  }
  serveCall(ws, {
    model: opts.model ?? model,
    clearVisit: opts.clearVisit,
    createRenderer: async (name, send, signal, profile, visit) => {
      portrait = send
      return opts.create?.(name, signal, renderer, visit) ?? renderer
    },
  })
  const send = (p) =>
    ws.emit('message', Buffer.isBuffer(p) ? p : Buffer.from(JSON.stringify(p)), Buffer.isBuffer(p))
  if (opts.boot !== false) send({ op: 'boot', name: 'jane', model: 'malicious:cloud', ...opts.boot })
  return {
    ws,
    sent,
    send,
    requests,
    closed: () => closed,
    portrait: (...args) => portrait(...args),
    events: () => sent.map((p) => p.event),
    chats: () => requests.filter((r) => r.url.endsWith('/chat')).map((r) => r.body.messages),
  }
}

test('host speaks the opening sentence before the answer finishes streaming, with continuous sample offsets', async (t) => {
  let finish
  const c = call(t, {
    chat: () =>
      new Response(
        new ReadableStream({
          start(controller) {
            const bytes = new TextEncoder().encode(row('Café sounds good. '))
            controller.enqueue(bytes.slice(0, bytes.indexOf(195) + 1))
            controller.enqueue(bytes.slice(bytes.indexOf(195) + 1))
            finish = () => {
              controller.enqueue(new TextEncoder().encode(row('See you there!', true)))
              controller.close()
            }
          },
        })
      ),
  })
  await tick()
  assert.deepEqual(c.events(), ['intro', 'ready'])
  assert.equal(c.sent[0].via, 'dedicated')
  assert.equal(c.sent[0].canInterrupt, true)
  assert.equal(c.sent[1].renderer, 'gaussian')
  c.ws.bufferedAmount = 1024 ** 2
  c.portrait('stale')
  c.ws.bufferedAmount = 0
  c.portrait('fresh')
  c.send(Buffer.alloc(16000, 10))
  await tick()
  assert.deepEqual(c.events(), ['intro', 'ready', 'portrait', 'heard', 'speech'])
  assert.deepEqual(c.sent[2], { event: 'portrait', jpeg: 'fresh' })
  assert.equal(c.sent[3].text, 'What is two plus two?')
  assert.equal(c.sent[4].text, 'Café sounds good.')
  finish()
  await tick()
  assert.deepEqual(c.events().slice(-2), ['speech', 'spoken'])
  const id = c.sent[1].id
  for (const [i, item] of c.sent.slice(4, 6).entries()) {
    assert.equal(item.id, id)
    assert.equal(item.pcm, pcm)
    assert.equal(item.rate, 24000)
    assert.equal(item.seq, i)
    assert.equal(item.offset, i * 12000)
    assert.deepEqual(item.timings.visemes, [])
  }
  assert.ok(
    c.requests.every(
      ({ url, init, body }) =>
        url.startsWith('http://127.0.0.1:11434/api/') && init.redirect === 'error' && body.model === model
    )
  )
  const req = c.requests.at(-1).body
  assert.equal(req.stream, true)
  assert.equal(req.think, false)
  assert.equal(req.messages.at(-1).content, 'What is two plus two?')
  assert.ok(c.requests.slice(0, -1).every(({ body }) => !body.messages && !body.prompt))
})

test('a follow-up remembers at most four turns, including only completely heard phrases after interruption', async (t) => {
  const c = call(t, { boot: { name: 'mara' } })
  await tick()
  for (let i = 0; i < 6; i++) {
    if (i) c.send({ op: 'next' })
    c.send({ op: 'ask', text: 'Turn ' + i })
    await tick()
    assert.equal(c.sent.at(-1).event, 'spoken')
    if (i === 4) {
      const id = c.sent.at(-1).id
      c.send({ op: 'interrupt', id, heardSamples: 12001 })
      assert.deepEqual(c.sent.at(-1), { event: 'interrupted', id })
    }
  }
  const messages = c.chats().at(-1)
  assert.equal(messages.length, 10)
  assert.match(messages[0].content, /Mara/)
  assert.equal(messages[1].content, 'Turn 1')
  assert.equal(messages.at(-2).content, 'Two plus two is four. [Interrupted by visitor]')
})

test('interrupt aborts recognition or generation, ignores late callbacks and accepts another turn', async (t) => {
  let last, late, done
  const c = call(t, {
    renderer: {
      transcribe: (_pcm, signal) =>
        new Promise((resolve) => {
          last = signal
          done = resolve
        }),
      speak: (_text, send, signal) =>
        new Promise((resolve) => {
          last = signal
          late = send
          done = resolve
        }),
    },
  })
  await tick()
  for (const input of [Buffer.alloc(8000, 55), { op: 'ask', text: 'Another' }]) {
    const id = c.sent.at(-1).id
    c.send(input)
    await tick()
    assert.equal(last.aborted, false)
    c.send({ op: 'interrupt', id, heardSamples: 0 })
    assert.equal(last.aborted, true)
    assert.equal(c.sent.at(-1).event, 'interrupted')
    c.send({ op: 'next' })
    // ASR and TTS share one worker each. The phone can already be recording
    // again, but cannot submit the next turn into a still-occupied worker.
    assert.equal(c.sent.at(-1).event, 'interrupted')
    late?.(pcm)
    done('late')
    await tick()
    assert.equal(c.sent.at(-1).event, 'ready')
    assert.notEqual(c.sent.at(-1).id, id)
  }
  assert.equal(c.chats().length, 1)
  assert.ok(!c.events().includes('speech'))
})

test('empty microphone input returns to the listener without invoking chat or adding history', async (t) => {
  const c = call(t, { renderer: { transcribe: async () => '  ' } })
  await tick()
  for (const b of [0, 2]) {
    c.send(Buffer.alloc(8000, b))
    await tick()
    assert.equal(c.sent.at(-1).event, 'unheard')
    c.send({ op: 'next' })
  }
  c.send({ op: 'ask', text: 'Hello' })
  await tick()
  assert.equal(c.chats().length, 1)
  assert.equal(c.chats()[0].length, 2)
})

test('remote aliases cannot receive history, including if the operator replaces a local model mid-call', async (t) => {
  let metadata = show
  const c = call(t, { show: () => metadata })
  await tick()
  assert.equal(c.sent.at(-1).event, 'ready')
  metadata = { ...show, remote_host: 'https://example.invalid' }
  c.send({ op: 'ask', text: 'Secret' })
  await tick()
  assert.equal(c.chats().length, 0)
  assert.deepEqual(c.sent.at(-1), { event: 'failure', code: 'model' })
  assert.equal(c.closed(), 1)
})

test('a session closed during boot disposes a late renderer, with no media after disconnect', async (t) => {
  let load, signal
  const c = call(t, {
    create: (_name, connection, renderer) =>
      new Promise((resolve) => {
        signal = connection
        load = () => resolve(renderer)
      }),
  })
  await tick()
  c.ws.close()
  assert.equal(signal.aborted, true)
  load()
  c.portrait('late')
  await tick()
  assert.equal(c.closed(), 1)
  assert.ok(!c.events().includes('ready'))
  assert.ok(!c.events().includes('portrait'))
})

test('a socket that never sends boot is closed before allocating a renderer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const c = call(t, { boot: false })
  t.mock.timers.tick(5000)
  assert.equal(c.ws.readyState, 3)
  assert.equal(c.requests.length, 0)
  assert.equal(c.closed(), 0)
})

test('voice activity resets the idle deadline, outgoing portrait traffic does not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const c = call(t)
  await tick()
  t.mock.timers.tick(175000)
  c.send({ op: 'ask', text: 'Hello' })
  await tick()
  t.mock.timers.tick(179000)
  c.portrait('still moving')
  assert.equal(c.ws.readyState, 1)
  t.mock.timers.tick(1000)
  assert.deepEqual(c.sent.at(-1), { event: 'failure', code: 'idle' })
  assert.equal(c.closed(), 1)
  c.portrait('late')
  assert.equal(c.sent.at(-1).event, 'failure')
})

test('disconnect cancels a pending loopback model call and releases the renderer', async (t) => {
  let pending
  const c = call(t, {
    chat: (signal) =>
      new Promise((_resolve, reject) => {
        pending = signal
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
  })
  await tick()
  c.send({ op: 'ask', text: 'Hello' })
  await tick()
  c.ws.close()
  await tick()
  assert.equal(pending.aborted, true)
  assert.equal(c.closed(), 1)
  assert.equal(c.sent.at(-1).event, 'heard')
})

test('a hung renderer times out, aborts and tears down once without logging input', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  const c = call(t, {
    renderer: {
      transcribe: (_pcm, s) => {
        signal = s
        return new Promise(() => {})
      },
    },
  })
  await tick()
  c.send(Buffer.alloc(8000, 1))
  await tick()
  t.mock.timers.tick(30000)
  assert.equal(signal.aborted, true)
  assert.deepEqual(c.sent.at(-1), { event: 'failure', code: 'audio' })
  assert.equal(c.closed(), 1)
})

for (const [name, options, bad] of [
  ['unsupported actor', { boot: { name: '__proto__' } }],
  ['cloud tag', { model: 'other:cloud' }],
  ['missing local weights', { show: () => ({}) }],
  ['unbounded typed question', {}, { op: 'ask', text: 'x'.repeat(501) }],
  ['early reservation', {}, { op: 'next' }],
  ['odd PCM', {}, Buffer.alloc(8001)],
  ['oversized PCM', {}, Buffer.alloc(640002)],
  ['stale interrupt', {}, { op: 'interrupt', id: 'other', heardSamples: 0 }],
  ['broken stream', { chat: () => new Response(row('secret')) }, { op: 'ask', text: 'Q' }],
  ['renderer emits no audio', { renderer: { speak: async () => {} } }, { op: 'ask', text: 'Q' }],
]) {
  test('fail closed on ' + name, async (t) => {
    const c = call(t, options)
    await tick()
    if (bad) c.send(bad)
    await tick()
    assert.equal(c.sent.at(-1).event, 'failure')
    assert.equal(c.ws.readyState, 3)
    assert.ok(!JSON.stringify(c.sent).includes('secret'))
  })
}

test('speak complete opening clauses and match each portrait to its turn and audio offset', async (t) => {
  const timings = { visemes: ['PP'], vtimes: [0], vdurations: [50] }
  const c = call(t, {
    chat: () =>
      new Response(row('Use a simple example to explain what ') + row('you mean. ') + row('Try it.', true)),
    renderer: {
      async speak(_text, audio, _signal, { id, offset }) {
        audio(pcm, timings)
        c.portrait('live', id, offset + 24)
      },
    },
  })
  await tick()
  const id = c.sent[1].id
  c.send({ op: 'ask', text: 'How do I clarify something?' })
  await tick()
  const speech = c.sent.filter((p) => p.event === 'speech')
  assert.deepEqual(
    speech.map((p) => p.text),
    ['Use a simple example to explain what you mean.', 'Try it.']
  )
  assert.deepEqual(speech[0].timings, timings)
  c.send({ op: 'next' })
  await tick()
  c.portrait('late', id, 12240)
  assert.deepEqual(
    c.sent.filter((p) => p.event === 'portrait'),
    [24, 12024].map((sample) => ({
      event: 'portrait',
      jpeg: 'live',
      id,
      sample,
    }))
  )
})

test('hands free overlaps only transcription with silence and commits the latest confirmed pause', async (t) => {
  const heard = []
  const c = call(t, {
    renderer: {
      transcribe: async (audio) => {
        heard.push(audio[0])
        return audio[0] === 1 ? 'Half' : 'Whole question'
      },
    },
  })
  await tick()
  assert.equal(c.sent[0].pauseRecognition, true)
  const id = c.sent[1].id
  for (const seq of [1, 2]) {
    c.send({ op: 'preview', id, seq })
    c.send(Buffer.alloc(16000, seq))
    await tick()
    assert.deepEqual(c.events(), ['intro', 'ready'])
    assert.deepEqual(c.chats(), [])
    if (seq === 1) c.send({ op: 'forget', id, seq })
  }
  c.send({ op: 'confirm', id, seq: 2 })
  await tick()
  assert.deepEqual(heard, [1, 2])
  assert.equal(c.sent[2].text, 'Whole question')
  assert.equal(c.chats().length, 1)
  assert.equal(c.chats()[0].at(-1).content, 'Whole question')
})

test('a discarded or stale pause can never start a reply', async (t) => {
  const c = call(t)
  await tick()
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1 })
  c.send(Buffer.alloc(16000, 1))
  c.send({ op: 'forget', id, seq: 1 })
  c.send({ op: 'confirm', id, seq: 1 })
  await tick()
  assert.deepEqual(c.events(), ['intro', 'ready', 'failure'])
  assert.deepEqual(c.chats(), [])
})

test('the full question waits for unfinished pause recognition and supersedes its transcript', async (t) => {
  let finish
  const calls = []
  const c = call(t, {
    renderer: {
      transcribe: async (audio) => {
        calls.push(audio[0])
        if (audio[0] === 1)
          return new Promise((resolve) => {
            finish = resolve
          })
        return 'Complete.'
      },
    },
  })
  await tick()
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1 })
  c.send(Buffer.alloc(16000, 1))
  await tick()
  c.send({ op: 'forget', id, seq: 1 })
  c.send(Buffer.alloc(32000, 2))
  await tick()
  assert.deepEqual(calls, [1])
  finish('Stale.')
  await tick()
  assert.deepEqual(calls, [1, 2])
  assert.equal(c.chats()[0].at(-1).content, 'Complete.')
})

for (const draft of [false, true]) {
  test(`a withdrawn queued preview yields to the confirmed one (draft=${draft})`, async (t) => {
    let finish, active
    const calls = []
    const c = call(t, {
      renderer: {
        prepare: async () => ({ pcm }),
        async transcribe(audio, signal) {
          calls.push(audio[0])
          if (audio[0] !== 1) return audio[0] === 3 ? 'Complete.' : 'Partial.'
          active = signal
          return new Promise((resolve) => {
            finish = resolve
          })
        },
      },
    })
    await tick()
    const id = c.sent[1].id
    for (const seq of [1, 2, 3]) {
      c.send({ op: 'preview', id, seq, draft })
      c.send(Buffer.alloc(16000, seq))
      await tick()
      c.send({ op: seq === 3 ? 'confirm' : 'forget', id, seq })
    }
    await tick()
    assert.deepEqual(calls, [1])
    assert.equal(active.aborted, false)
    assert.deepEqual(c.chats(), [])
    finish('Stale.')
    await tick()
    assert.deepEqual(calls, [1, 3])
    assert.deepEqual(c.chats().map((messages) => messages.at(-1).content), ['Complete.'])
    assert.equal(c.sent[2].text, 'Complete.')
    assert.equal(c.events().at(-1), 'spoken')
  })
}

test('the fast path prepares just one local opening and waits for explicit confirmation before playback', async (t) => {
  const prepared = [],
    spoken = []
  const c = call(t, {
    renderer: {
      async prepare(text, signal) {
        prepared.push({ text, signal })
        return { pcm }
      },
      async speak(text, send, signal, position, clip) {
        spoken.push({ text, clip })
        send(pcm)
      },
    },
  })
  await tick()
  assert.equal(c.sent[0].localDraft, true)
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1, draft: true })
  c.send(Buffer.alloc(16000, 22))
  await tick()
  assert.equal(prepared.length, 1)
  assert.equal(c.chats().length, 1)
  assert.deepEqual(c.events(), ['intro', 'ready'])
  assert.equal(spoken.length, 0)
  c.send({ op: 'confirm', id, seq: 1 })
  await tick()
  assert.equal(c.chats().length, 1)
  assert.deepEqual(spoken, [
    { text: 'Two plus two is four.', clip: { pcm } },
    { text: 'Try another one!', clip: undefined },
  ])
  assert.deepEqual(c.events(), ['intro', 'ready', 'heard', 'speech', 'speech', 'spoken'])
})

test('a resumed question aborts the private draft and cannot leak it into audio, captions or history', async (t) => {
  let discarded, finish
  const c = call(t, {
    renderer: {
      async transcribe(data) {
        return data[0] === 1 ? 'Partial' : 'Full'
      },
      async prepare(_, signal) {
        discarded = signal
        return new Promise((resolve) => {
          finish = resolve
        })
      },
    },
  })
  await tick()
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1, draft: true })
  c.send(Buffer.alloc(16000, 1))
  await tick()
  c.send({ op: 'forget', id, seq: 1 })
  assert.equal(discarded.aborted, true)
  c.send(Buffer.alloc(32000, 2))
  finish({ pcm })
  await tick()
  assert.deepEqual(c.chats().at(-1).slice(1), [{ role: 'user', content: 'Full' }])
  assert.deepEqual(c.events(), ['intro', 'ready', 'heard', 'speech', 'speech', 'spoken'])
  assert.equal(c.sent[2].text, 'Full')
})

test('a short opening before a conjunction keeps its continuation tone out of captions', async (t) => {
  const spoken = []
  const c = call(t, {
    chat: () => new Response(row('Give them space because it ') + row('helps them think.', true)),
    renderer: {
      async speak(text, send) {
        spoken.push(text)
        send(pcm)
      },
    },
  })
  await tick()
  c.send({ op: 'ask', text: 'What helps?' })
  await tick()
  assert.deepEqual(spoken, ['Give them space,', 'because it helps them think.'])
  assert.equal(c.sent[3].text, 'Give them space')
})

test('a phone may negotiate raw JPEGs with the same turn and sample clock', async (t) => {
  const c = call(t, { boot: { binaryPortraits: true } })
  await tick()
  const id = c.sent[1].id
  const image = Buffer.alloc(20000, 254)
  c.portrait(image.toString('base64'))
  c.portrait(image.toString('base64'), id, 640)
  for (const [i, frame] of c.sent.slice(2).entries()) {
    assert(Buffer.isBuffer(frame))
    assert(frame.length < image.length + 100)
    const end = frame.indexOf(10)
    assert.deepEqual(JSON.parse(frame.subarray(0, end)), i ? { id, sample: 640 } : {})
    assert.deepEqual(frame.subarray(end + 1), image)
  }
})

test('drafts verify local weights even before confirmation and reject a remote substitution', async (t) => {
  let details = show
  const c = call(t, {
    show: () => details,
    renderer: { prepare: assert.fail },
  })
  await tick()
  details = { ...show, remote_model: 'remote' }
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1, draft: true })
  c.send(Buffer.alloc(16000, 2))
  await tick()
  assert.equal(c.chats().length, 0)
  assert.deepEqual(c.events(), ['intro', 'ready'])
  c.send({ op: 'confirm', id, seq: 1 })
  await tick()
  assert.equal(c.chats().length, 0)
  assert.deepEqual(c.sent.at(-1), { event: 'failure', code: 'model' })
})

test('expire an abandoned draft, then accept the confirmed recording without reviving stale audio', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  const c = call(t, {
    renderer: {
      async prepare(_text, job) {
        signal = job
        return { pcm: 'expired' }
      },
      async speak(_text, send, _job, _position, clip) {
        assert.equal(clip, undefined)
        send(pcm)
      },
    },
  })
  await tick()
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1, draft: true })
  c.send(Buffer.alloc(16000, 2))
  await tick()
  t.mock.timers.tick(3000)
  assert(signal.aborted)
  assert.deepEqual(c.events(), ['intro', 'ready'])
  c.send({ op: 'confirm', id, seq: 1 })
  await tick()
  assert.deepEqual(c.events(), ['intro', 'ready', 'heard', 'speech', 'speech', 'spoken'])
  assert.equal(c.chats().length, 2)
})

test('user notes stay out of the system role, model selection and later sessions', async (t) => {
  const c = call(t, {
    boot: {
      profile: {
        displayName: 'Fern',
        style: 'warm',
        memory: 'My garden has orchids.',
      },
    },
  })
  await tick()
  c.send({ op: 'ask', text: 'What am I growing?' })
  await tick()
  const messages = c.chats()[0]
  assert.match(messages[0].content, /Fern/)
  assert.doesNotMatch(messages[0].content, /orchids/)
  assert.equal(messages[1].role, 'user')
  assert.match(messages[1].content, /orchids/)
  assert.equal(messages.at(-1).content, 'What am I growing?')
})

test('profile choices cannot launch a model, worker or arbitrary image URL', async (t) => {
  const c = call(t, {
    boot: { profile: { photo: 'https://invalid.example/' } },
  })
  await tick()
  assert.equal(c.requests.length, 0)
  assert.deepEqual(c.events(), ['failure'])
})

test('standby checks local weights before extending the call model lifetime', async (t) => {
  const { warm } = await import('./call-session.mjs')
  const c = call(t)
  await tick()
  await warm(model, new AbortController().signal, true)
  assert(c.requests.at(-2).url.endsWith('/show'))
  assert(c.requests.at(-1).url.endsWith('/generate'))
  assert.deepEqual(c.requests.at(-1).body, {
    model,
    stream: false,
    keep_alive: '1h',
  })
})

test('a dedicated call worker stays on loopback and primes decoding before the first question', async (t) => {
  const previous = process.env.CALL_OLLAMA_PORT
  t.after(() => {
    if (previous === undefined) delete process.env.CALL_OLLAMA_PORT
    else process.env.CALL_OLLAMA_PORT = previous
  })
  const { warm } = await import('./call-session.mjs')
  const c = call(t, { boot: false })
  const signal = new AbortController().signal
  for (const value of ['22', '65536', '1234@elsewhere', '1234/path', '']) {
    process.env.CALL_OLLAMA_PORT = value
    await assert.rejects(warm(model, signal), /port/)
  }
  assert.equal(c.requests.length, 0)
  process.env.CALL_OLLAMA_PORT = '16666'
  await warm(model, signal, true)
  assert.deepEqual(
    c.requests.map(({ url }) => url),
    ['show', 'generate', 'chat'].map((route) => 'http://127.0.0.1:16666/api/' + route)
  )
  assert.equal(c.requests.at(-1).body.options.num_predict, 1)
  assert.equal(c.requests.at(-1).body.messages.length, 1)
  assert.deepEqual(c.sent, [])
  c.send({ op: 'boot', name: 'mara' })
  await tick()
  c.send({ op: 'ask', text: 'What time?' })
  await tick()
  assert.equal(c.requests.filter(({ url }) => url.endsWith('/chat')).length, 2)
  assert.ok(c.requests.every(({ url }) => url.startsWith('http://127.0.0.1:16666/api/')))
})

const visit = 'aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa'

test('only an explicit switch can detach an untouched renderer and retain the private visit', async (t) => {
  const events = []
  const c = call(t, {
    boot: { visit },
    create: (_name, _signal, _renderer, id) => {
      events.push(id)
    },
    clearVisit: () => events.push('clear'),
    renderer: {
      park: () => events.push('park'),
      close: () => events.push('close'),
    },
  })
  await tick()
  c.send({ op: 'park' })
  c.send({ op: 'boot', name: 'mara', visit })
  assert.deepEqual(events, [visit, 'park', 'close'])
  assert.equal(c.ws.readyState, 3)
})

test('disconnect drops a private visit, even if the renderer was never used', async (t) => {
  const cleared = []
  const c = call(t, { boot: { visit }, clearVisit: (id) => cleared.push(id) })
  await tick()
  c.ws.close()
  c.ws.close()
  assert.deepEqual(cleared, [visit])
})

test('an invalid visit cannot retain a camera on disconnect', async (t) => {
  const ids = []
  let parked = false
  const c = call(t, {
    boot: { visit: 'shared' },
    create: (_name, _signal, _renderer, id) => {
      ids.push(id)
    },
    renderer: {
      park: () => {
        parked = true
      },
    },
  })
  await tick()
  c.send({ op: 'park' })
  assert.deepEqual(ids, [undefined])
  assert.equal(parked, false)
  assert.equal(c.closed(), 1)
})

test('a preview makes the renderer ineligible for reuse, even if the draft is withdrawn', async (t) => {
  let parked = false
  const c = call(t, {
    boot: { visit },
    renderer: {
      park: () => {
        parked = true
      },
    },
  })
  await tick()
  const id = c.sent[1].id
  c.send({ op: 'preview', id, seq: 1 })
  c.send(Buffer.alloc(16000, 10))
  await tick()
  c.send({ op: 'forget', id, seq: 1 })
  assert.equal(c.ws.readyState, 1)
  c.send({ op: 'park' })
  assert.equal(parked, false)
  assert.equal(c.closed(), 1)
})

test('offer a shorter pause only to an opted-in draft for a completed local sentence', async (t) => {
  const replies = ['Show me the…', 'Could you help me with.', 'Where should we begin?']
  const c = call(t, {
    boot: { endpointHints: true },
    renderer: { transcribe: async () => replies.shift(), prepare: async () => ({ pcm }) },
  })
  await tick()
  const id = c.sent[1].id
  for (let seq = 1; seq <= 3; seq++) {
    c.send({ op: 'preview', draft: true, id, seq })
    c.send(Buffer.alloc(16000, 3))
    await tick()
    if (seq < 3) c.send({ op: 'forget', id, seq })
  }
  assert.deepEqual(c.sent.slice(2), [{ event: 'endpoint', id, seq: 3, question: true }])
  c.send({ op: 'forget', id, seq: 3 })
  assert.equal(c.ws.readyState, 1)
})

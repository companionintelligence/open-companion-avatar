// One private call per accepted WebSocket. The gateway owns authentication,
// renderer capacity and model selection. Phone preferences cannot select a model.
import { callProfile, character } from './call-profiles.mjs'
import { randomUUID } from 'node:crypto'
import { care, partition, rows } from '../live-stories/reply-stream.mjs'
import { ReplyPlayback } from './interrupt.mjs'

const actors = new Set(['jane', 'jack', 'john', 'sasha', 'mara'])

async function ollama(action, body, signal) {
  const port = process.env.CALL_OLLAMA_PORT ?? '11434'
  if (!/^[1-9]\d{3,4}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw Error('Expected a local call model port')
  const result = await fetch('http://127.0.0.1:' + port + '/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal,
    body: JSON.stringify(body),
  })
  if (!result.ok || !result.body) {
    await result.body?.cancel()
    throw Error('Local inference unavailable')
  }
  return result
}

// A loopback API can also serve cloud models. Check the installed tag at
// startup and again just before sending each question, including follow-ups.
async function checkModel(model, signal) {
  if (typeof model !== 'string' || !/^[\w.-]+:[\w.-]+$/.test(model) || /cloud/i.test(model))
    throw Error('Expected an installed local tag')
  const info = await (await ollama('show', { model }, signal)).json()
  if (info.remote_host || info.remote_model || info.details?.format !== 'gguf')
    throw Error('Expected local weights')
}

export async function warm(model, signal, keepWarm = false) {
  await checkModel(model, signal)
  const info = await (
    await ollama('generate', { model, stream: false, ...(keepWarm && { keep_alive: '1h' }) }, signal)
  ).json()
  if (info.model !== model || !info.done || info.done_reason !== 'load')
    throw Error('Local model unavailable')
  // Loading GGUF weights alone leaves the first decoder kernels cold.
  // Run one disposable token on the dedicated worker only while idle.
  if (keepWarm && process.env.CALL_OLLAMA_PORT) {
    const probe = await ollama(
      'chat',
      {
        model,
        think: false,
        stream: false,
        messages: [{ role: 'user', content: 'Hello.' }],
        options: { num_predict: 1 },
        keep_alive: '1h',
      },
      signal
    )
    await probe.arrayBuffer()
  }
}

async function* reply(model, name, history, question, signal, profile) {
  await checkModel(model, signal)
  const system =
    'You are a conversational AI on a private voice call. Answer the person directly in natural spoken English. ' +
    'Start with a specific answer in three or four words. Add one short sentence if it helps. ' +
    'Use everyday words and contractions. Stay under thirty words. ' +
    'Avoid filler, jargon, markdown, labels and stage directions. Ask if unclear. ' +
    'You cannot see the caller or perform actions outside this conversation.' +
    care +
    character(name, profile)
  const notes = profile.memory
    ? [
        {
          role: 'user',
          content: 'My saved preferences for this conversation: ' + profile.memory,
        },
      ]
    : []
  const result = await ollama(
    'chat',
    {
      model,
      stream: true,
      think: false,
      messages: [
        { role: 'system', content: system },
        ...notes,
        ...history,
        { role: 'user', content: question },
      ],
      options: { temperature: 0.45, num_predict: 96 },
    },
    signal
  )
  let buffer = '',
    count = 0
  for await (const row of rows(result.body)) {
    signal.throwIfAborted()
    if (
      row.model !== model ||
      row.error ||
      typeof row.message?.content !== 'string' ||
      (row.done_reason && row.done_reason !== 'stop')
    )
      throw Error('Bad reply')
    const { phrases, rest } = partition(buffer + row.message.content, row.done, !count, true)
    for (const phrase of phrases) {
      // A split at a conjunction needs a continuing pitch, not a full stop.
      const continued = !count && rest && /[\p{L}\p{N}]$/u.test(phrase)
      yield { line: phrase, voice: continued ? phrase + ',' : phrase }
      if (++count >= 6) return
    }
    if (row.done && count) return
    buffer = rest
  }
  throw Error('Incomplete reply')
}

function release(renderer) {
  // Allow both a synchronous release and a browser context closing asynchronously.
  try {
    Promise.resolve(renderer?.close()).catch(() => {})
  } catch {
    // The browser may already have exited.
  }
}

export function serveCall(ws, { createRenderer, model, capabilities, clearVisit }) {
  const connection = new AbortController()
  const { signal } = connection
  const history = []
  let renderer, actor, profile, current, deadline
  let phase
  let visit
  let switching = false
  let binaryPortraits = false
  let endpointHints = false
  let fault = 'protocol'

  function stop() {
    if (signal.aborted) return
    clearTimeout(deadline)
    connection.abort()
    current?.controller.abort()
    current = undefined
    history.length = 0
    release(renderer)
    if (visit && !switching) clearVisit?.(visit)
  }
  function fail(code) {
    if (signal.aborted) return
    stop()
    if (ws.readyState === 1) ws.send(JSON.stringify({ event: 'failure', code }))
    ws.close()
  }
  function enter(next) {
    clearTimeout(deadline)
    phase = next
    // Only caller activity and speech advance the deadline. A continuous
    // stream of outgoing frames cannot keep an abandoned renderer alive.
    if (next === 'boot') deadline = setTimeout(() => fail('protocol'), 5000)
    else if (next === 'starting' || next === 'answering' || next === 'draining')
      deadline = setTimeout(() => fail(fault), 25000)
    else deadline = setTimeout(() => fail('idle'), 180000)
  }
  function send(packet) {
    if (!signal.aborted && ws.readyState === 1) ws.send(JSON.stringify(packet))
  }
  function portrait(jpeg, id, sample, source) {
    if (id !== undefined && (id !== current?.id || current.controller.signal.aborted)) return
    // Never queue a long tail of video behind the actual voice.
    if (signal.aborted || ws.readyState !== 1 || ws.bufferedAmount >= 128 * 1024) return
    if (!binaryPortraits) return send({ event: 'portrait', jpeg, id, sample })
    // One atomic frame. The phone reads only the short JSON line and can
    // give the remaining bytes directly to its JPEG decoder.
    const header = Buffer.from(JSON.stringify({ id, sample, source }) + '\n')
    ws.send(Buffer.concat([header, Buffer.from(jpeg, 'base64')]))
  }
  function ready() {
    // Audio may still have been playing on the phone when the host finished.
    // Commit only on the next reservation so a late interrupt can trim it.
    if (current?.question && current.answer) {
      history.push(
        { role: 'user', content: current.question },
        { role: 'assistant', content: current.answer }
      )
      if (history.length > 8) history.splice(0, 2)
    }
    const id = randomUUID()
    current = {
      id,
      controller: new AbortController(),
      playback: new ReplyPlayback(id),
      answer: '',
      previews: 0,
      forgottenThrough: 0,
    }
    enter('ready')
    send({ event: 'ready', renderer: 'gaussian', id })
  }
  async function boot(name) {
    enter('starting')
    actor = name
    fault = 'renderer'
    await Promise.all([
      createRenderer(name, portrait, signal, profile, visit).then((value) => {
        if (signal.aborted) release(value)
        else renderer = value
      }),
      warm(model, signal).catch(() => fail('model')),
    ])
    if (signal.aborted) return
    send({
      event: 'intro',
      engine: renderer.engine,
      via: 'dedicated',
      canInterrupt: true,
      pauseRecognition: true,
      localDraft: !!renderer.prepare,
    })
    ready()
  }
  // TinyASR has one decoder per browser. Serialize provisional jobs with
  // the final question even if the caller has already resumed speaking.
  function recognize(turn, pcm, previewSeq) {
    const signal = turn.controller.signal
    const job = (turn.recognizer ?? Promise.resolve()).then(() => {
      signal.throwIfAborted()
      // Skip only withdrawn previews still waiting for the decoder. A
      // confirmed preview also clears turn.preview but still needs its text.
      if (previewSeq !== undefined && previewSeq <= turn.forgottenThrough) return ''
      return pcm.some(Boolean) ? renderer.transcribe(pcm, signal) : ''
    })
    // A discarded provisional rejection must not surface on a later turn.
    turn.recognizer = job.then(
      () => {},
      () => {}
    )
    return job
  }
  // Prepare only the opening, without publishing frames, audio or history.
  // A legacy phone can still request transcription alone. Each draft owns its
  // model stream, so a resumed utterance can cancel even a pending fetch.
  function startDraft(turn, transcript) {
    const controller = new AbortController()
    const signal = AbortSignal.any([turn.controller.signal, controller.signal])
    const expires = setTimeout(() => controller.abort(), 2500)
    let lines
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(expires)
        void lines?.return().catch(() => {})
      },
      { once: true }
    )
    const opening = transcript
      .then(async (text) => {
        const question = text.trim()
        if (signal.aborted || question.length > 500 || !/[\p{L}\p{N}]/u.test(question)) return
        // Never disclose provisional text. The worklet still requires an
        // unbroken pause and owns the final decision to submit the samples.
        if (
          endpointHints &&
          turn === current &&
          turn.preview === transcript &&
          /[\p{L}\p{N}][.!?]$/u.test(question) &&
          !/\b(and|or|then|but|because|to|for|so|with|the|a|an|at|of|my|um|uh|like)[.!?]$/i.test(question)
        ) {
          // Require a full interrogative clause for the shorter window.
          // Keep one-word confirmations and fragments on the longer path.
          const clause = question.split(/[.!]/u).at(-1).trim()
          const direct = /^(?:what|when|where|who|why|how|which|can|could|will|would|should|do|does|did|is|are|have|has)\s+\S+\s+\S+\s+.+\?$/i.test(clause)
          send({ event: 'endpoint', id: turn.id, seq: turn.previews, ...(direct && { question: true }) })
        }
        lines = reply(model, actor, history, question, signal, profile)
        const { value } = await lines.next()
        signal.throwIfAborted()
        const clip = await renderer.prepare(value.voice, signal)
        signal.throwIfAborted()
        return { ...value, clip }
      })
      .catch(() => {
        // The confirmed path can retry from the transcript if preparation fails.
        controller.abort()
      })
    return {
      controller,
      confirm() {
        clearTimeout(expires)
        return opening.then((first) => (first && !signal.aborted ? { first, lines } : undefined))
      },
    }
  }
  async function* phrases(question, signal, draft) {
    const prepared = await draft
    signal.throwIfAborted()
    if (prepared) {
      yield prepared.first
      yield* prepared.lines
    } else yield* reply(model, actor, history, question, signal, profile)
  }
  async function answer(turn, input, draft) {
    const {
      id,
      controller: { signal },
    } = turn
    fault = 'audio'
    enter('answering')
    if (typeof input === 'string') await turn.recognizer
    const text = await (Buffer.isBuffer(input) ? recognize(turn, input) : input)
    if (signal.aborted) return
    const question = text.trim()
    if (!/[\p{L}\p{N}]/u.test(question)) {
      enter('finished')
      send({ event: 'unheard', id })
      return
    }
    if (question.length > 500) throw Error('Question too long')
    turn.question = question
    send({ event: 'heard', id, text: question })
    let seq = 0,
      offset = 0
    fault = 'model'
    for await (const { line, voice, clip } of phrases(question, signal, draft)) {
      if (signal.aborted) return
      fault = 'audio'
      let emitted = false
      await renderer.speak(
        voice,
        (pcm, timings = { visemes: [] }) => {
          if (signal.aborted || emitted) return
          const bytes = Buffer.byteLength(pcm, 'base64')
          if (!bytes || bytes % 2 || offset + bytes / 2 > 24000 * 60 || ws.bufferedAmount > 3000000)
            return fail('audio')
          turn.playback.record(line, offset, bytes / 2)
          send({
            event: 'speech',
            id,
            seq: seq++,
            text: line,
            rate: 24000,
            pcm,
            offset,
            timings,
          })
          offset += bytes / 2
          emitted = true
          enter('answering')
        },
        signal,
        {
          id,
          offset,
          ...(profile.body &&
            !offset &&
            /\b(?:wave|waving|say hi)\b/i.test(question) && {
              gesture: 'wave',
            }),
          ...(profile.style && { style: profile.style }),
          ...(profile.reducedMotion && { reducedMotion: true }),
        },
        clip
      )
      if (signal.aborted) return
      if (!emitted) throw Error('No voice')
      turn.answer = (turn.answer + ' ' + line).trim()
      fault = 'model'
    }
    if (signal.aborted) return
    enter('finished')
    send({ event: 'spoken', id })
  }
  function interrupt(packet) {
    if (!current.playback.interrupt(packet)) return fail('protocol')
    current.controller.abort()
    enter('interrupted')
    const cut = current.playback.finish()
    current.answer = cut.history
    send(cut.ack)
  }

  enter('boot')
  ws.on('close', stop)
  ws.on('error', stop)
  ws.on('message', (data, binary) => {
    if (signal.aborted) return
    try {
      if (binary && (data.length < 8000 || data.length > 640000 || data.length % 2)) return fail('protocol')
      if (!binary && data.length > (phase === 'boot' && capabilities?.photos ? 340000 : 4096))
        return fail('protocol')
      const p = binary ? null : JSON.parse(data.toString())
      if (phase === 'boot' && p?.op === 'boot' && actors.has(p.name)) {
        if (
          typeof p.visit === 'string' &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.visit)
        )
          visit = p.visit
        profile = callProfile(p.name, p.profile, capabilities)
        profile.reducedMotion = p.reducedMotion === true
        endpointHints = p.endpointHints === true
        binaryPortraits = p.binaryPortraits === true
        return void boot(p.name).catch(() => fail('renderer'))
      }
      if (p?.op === 'park' && visit) {
        switching = true
        if (phase === 'ready' && !history.length && !current.previews && !current.question) renderer?.park?.()
        stop()
        ws.close()
        return
      }
      if (phase === 'ready' && current.expecting) {
        if (!binary || data.length > 320000) return fail('protocol')
        const draft = current.expecting === 'draft'
        current.expecting = false
        current.preview = recognize(current, data, current.previews)
        if (draft) current.draft = startDraft(current, current.preview)
        return
      }
      if (phase === 'ready' && p?.op === 'preview') {
        if (current.preview || p.id !== current.id || current.previews >= 3 || p.seq !== current.previews + 1)
          return fail('protocol')
        current.previews++
        current.expecting = p.draft === true && renderer.prepare ? 'draft' : 'recognize'
        return
      }
      const confirming = p?.op === 'confirm'
      if (phase === 'ready' && (confirming || p?.op === 'forget')) {
        if (!current.preview || p.id !== current.id || p.seq !== current.previews) return fail('protocol')
        if (!confirming) {
          current.forgottenThrough = p.seq
          current.draft?.controller.abort()
          current.draft = undefined
          current.preview = undefined
          return
        }
      }
      if (p?.op === 'next' && (phase === 'finished' || phase === 'interrupted')) {
        if (!current.pending) return ready()
        // Acknowledge a barge-in straight away. Reuse the recognizer only
        // once its previous job releases it, even if that job ignored abort.
        enter('draining')
        void current.pending.then(() => {
          if (!signal.aborted) ready()
        })
        return
      }
      if (p?.op === 'interrupt' && (phase === 'answering' || phase === 'finished')) return interrupt(p)
      if (
        phase === 'ready' &&
        (confirming ||
          (binary && !current.preview) ||
          (!current.preview &&
            p?.op === 'ask' &&
            typeof p.text === 'string' &&
            p.text.length <= 500 &&
            p.text.trim()))
      ) {
        const turn = current
        const input = confirming ? turn.preview : binary ? data : p.text
        turn.preview = undefined
        const draft = turn.draft?.confirm()
        turn.draft = undefined
        turn.pending = answer(turn, input, draft)
          .catch(() => {
            if (!turn.controller.signal.aborted) fail(fault)
          })
          .finally(() => {
            turn.pending = undefined
          })
        return
      }
      fail('protocol')
    } catch {
      fail('protocol')
    }
  })
}

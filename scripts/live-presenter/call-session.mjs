// One private call per accepted WebSocket. The gateway owns authentication,
// renderer capacity and model selection. A phone can only choose the actor.
import { randomUUID } from 'node:crypto'
import { care, partition, rows } from '../live-stories/reply-stream.mjs'
import { ReplyPlayback } from './interrupt.mjs'

const actors = new Set(['jane', 'jack', 'john', 'sasha', 'mara'])

async function ollama(action, body, signal) {
  const result = await fetch('http://127.0.0.1:11434/api/' + action, {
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

async function warm(model, signal) {
  await checkModel(model, signal)
  const info = await (await ollama('generate', { model, stream: false }, signal)).json()
  if (info.model !== model || !info.done || info.done_reason !== 'load')
    throw Error('Local model unavailable')
}

async function* reply(model, name, history, question, signal) {
  await checkModel(model, signal)
  const system =
    'You are a conversational AI on a private voice call. Answer the person directly in natural spoken English. ' +
    'Open with a useful sentence of three to six words. Use contractions and spell out numbers. Keep your whole answer under thirty words. ' +
    'No markdown, speaker labels or stage directions. Clarify unclear words. ' +
    'You cannot see the caller or perform actions outside this conversation.' +
    care +
    ' Your name is ' +
    name[0].toUpperCase() +
    name.slice(1) +
    '.'
  const result = await ollama(
    'chat',
    {
      model,
      stream: true,
      think: false,
      messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: question }],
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
    const { phrases, rest } = partition(buffer + row.message.content, row.done)
    for (const phrase of phrases) {
      yield phrase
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

export function serveCall(ws, { createRenderer, model }) {
  const connection = new AbortController()
  const { signal } = connection
  const history = []
  let renderer, actor, current, deadline
  let phase
  let fault = 'protocol'

  function stop() {
    if (signal.aborted) return
    clearTimeout(deadline)
    connection.abort()
    current?.controller.abort()
    current = undefined
    history.length = 0
    release(renderer)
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
  function portrait(jpeg, id, sample) {
    if (id !== undefined && (id !== current?.id || current.controller.signal.aborted)) return
    // Never queue a long tail of video behind the actual voice.
    if (ws.bufferedAmount < 128 * 1024) send({ event: 'portrait', jpeg, id, sample })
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
    current = { id, controller: new AbortController(), playback: new ReplyPlayback(id), answer: '' }
    enter('ready')
    send({ event: 'ready', renderer: 'gaussian', id })
  }
  async function boot(name) {
    enter('starting')
    actor = name
    fault = 'renderer'
    await Promise.all([
      createRenderer(name, portrait, signal).then((value) => {
        if (signal.aborted) release(value)
        else renderer = value
      }),
      warm(model, signal).catch(() => fail('model')),
    ])
    if (signal.aborted) return
    send({ event: 'intro', via: 'dedicated', canInterrupt: true })
    ready()
  }
  async function answer(turn, input) {
    const {
      id,
      controller: { signal },
    } = turn
    fault = 'audio'
    enter('answering')
    const text =
      typeof input === 'string' ? input : input.some(Boolean) ? await renderer.transcribe(input, signal) : ''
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
    for await (const line of reply(model, actor, history, question, signal)) {
      if (signal.aborted) return
      fault = 'audio'
      let emitted = false
      await renderer.speak(
        line,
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
        { id, offset }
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
      if (!binary && data.length > 4096) return fail('protocol')
      const p = binary ? null : JSON.parse(data.toString())
      if (phase === 'boot' && p?.op === 'boot' && actors.has(p.name))
        return void boot(p.name).catch(() => fail('renderer'))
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
        (binary || (p?.op === 'ask' && typeof p.text === 'string' && p.text.length <= 500 && p.text.trim()))
      ) {
        const turn = current
        turn.pending = answer(turn, binary ? data : p.text)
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

import { randomUUID } from 'node:crypto'
import { homeGuide } from '../live-presenter/home-guide.mjs'
import { ReplyPlayback } from '../live-presenter/interrupt.mjs'
import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'

export const persona =
  homeGuide.replace('You are June', 'You are Sasha') +
  ' The visitor is talking to you on an AMD Strix Halo computer. Never claim to see or hear anything beyond the transcript.'
const cancelled = () => Error('Closed presenter turn')

// A turn remains interruptible after its final packet until the visitor opens the next turn.
// Only the portion that played to completion may enter the next prompt.
export function attach(ws, { recognize, answer, synthesize, report = () => {} }) {
  let current,
    closed = false
  const history = []
  function send(packet) {
    if (closed || ws.readyState !== 1 || ws.bufferedAmount > 4000000) throw cancelled()
    ws.send(JSON.stringify(packet))
  }
  function close() {
    closed = true
    current?.controller.abort()
    history.length = 0
  }
  function fail() {
    if (closed) return
    close()
    ws.close(1011, 'Presenter unavailable')
  }
  function remember(turn, text) {
    if (!turn.question || turn.safety) return
    history.push({ role: 'user', content: turn.question }, { role: 'assistant', content: text })
    if (history.length > 8) history.splice(0, 2)
  }
  function reserve() {
    const id = randomUUID()
    current = {
      id,
      state: 'ready',
      playback: new ReplyPlayback(id),
      controller: new AbortController()
    }
    send({ event: 'ready', id, renderer: 'gaussian' })
  }
  async function speak(turn, audio) {
    const { id, controller } = turn
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)])
    const start = performance.now()
    const time = () => Math.round(performance.now() - start)
    const check = () => {
      signal.throwIfAborted()
      if (current !== turn || closed) throw cancelled()
    }
    const transcript = await recognize(audio, signal)
    const silence = transcript === null
    const question = silence ? '' : transcript.trim()
    check()
    if ((!silence && !question) || question.length > 800) throw Error('Invalid transcript')
    turn.question = question
    const asrMs = time()
    if (!silence) send({ event: 'heard', id, text: question })
    const safe = urgentReply(question)
    turn.safety = Boolean(safe)
    const messages = [{ role: 'system', content: persona }, ...history, { role: 'user', content: question }]
    const phrases = silence
      ? ["I didn't catch that. Please try again."]
      : safe
        ? [safe.response]
        : answer(messages, signal)
    let seq = 0,
      offset = 0,
      firstPhraseMs,
      firstAudioMs
    const words = []
    for await (const text of phrases) {
      check()
      firstPhraseMs ??= time()
      const { bytes, timings } = await synthesize(text, signal)
      check()
      const samples = bytes.length / 2
      if (
        !Array.isArray(timings?.visemes) ||
        !timings.visemes.length ||
        !turn.playback.record(text, offset, samples)
      )
        throw Error('Invalid speech')
      send({
        event: 'speech',
        id,
        seq: seq++,
        text,
        offset,
        rate: 24000,
        timings,
        pcm: bytes.toString('base64')
      })
      firstAudioMs ??= time()
      offset += samples
      words.push(text)
    }
    check()
    if (!seq) throw Error('Empty response')
    turn.text = words.join(' ')
    turn.state = 'sent'
    send({ event: 'end', id, frames: 0 })
    send({ event: 'spoken', id })
    report({
      asrMs,
      firstPhraseMs,
      firstAudioMs,
      phrases: seq,
      localSafety: turn.safety
    })
  }
  ws.on('close', close)
  ws.on('error', close)
  ws.on('message', (data, binary) => {
    if (closed) return
    try {
      if (binary) {
        if (current?.state !== 'ready' || data.length < 8000 || data.length > 640000 || data.length % 2)
          throw Error('Expected one 16 kHz utterance')
        const turn = current
        turn.state = 'working'
        void speak(turn, data).catch(() => {
          if (turn === current && !turn.controller.signal.aborted) fail()
        })
        return
      }
      if (data.length > 1024) throw Error('Invalid control')
      const msg = JSON.parse(data.toString())
      if (msg.op === 'boot' && !current && msg.name === 'sasha') {
        send({ event: 'intro', via: 'dedicated', canInterrupt: true })
        reserve()
      } else if (
        msg.op === 'interrupt' &&
        current &&
        current.state !== 'ready' &&
        current.playback.interrupt(msg)
      ) {
        current.controller.abort()
        current.state = 'cut'
        const { ack, history: text } = current.playback.finish()
        remember(current, text)
        send(ack)
      } else if (msg.op === 'next' && ['sent', 'cut'].includes(current?.state)) {
        if (current.state === 'sent') remember(current, current.text)
        reserve()
      } else throw Error('Out of sequence')
    } catch {
      fail()
    }
  })
}

import { randomUUID } from 'node:crypto'
import { homeGuide } from '../live-presenter/home-guide.mjs'
import { ReplyPlayback } from '../live-presenter/interrupt.mjs'
import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'

const hostContext =
  ' The visitor is talking to you on an AMD Strix Halo computer. Never claim to see or hear anything beyond the transcript.'
export const persona = homeGuide.replace('You are June', 'You are Sasha') + hostContext
export const june = homeGuide +
  ' Only the transcript is available. You know nothing about the visitor’s computer. For a trial suggest Docker on supported hardware.' +
  ' This demo has no search tools. When asked about Memory, tell the visitor what they can search in Memory themselves. Use second person. Never say you can search.'
// Only these scene IDs can become prompts. A selection is not a microphone
// transcript. Never send room geometry, arbitrary mesh names or camera input.
const exhibits = new Map([
  ['tape', 'Explain how a magnetic tape reel stores records. Mention the reel.'],
  ['console', 'Explain how an operator used a computer console. Mention the console.']
])
const cancelled = () => Error('Closed presenter turn')

// Keep warmup and the first real turn byte-identical through the system
// prefix. Neither client fields nor operator-provided text enter a guide.
const sasha = { guide: persona }
const portraits = new Map([
  ['mara', { guide: june.replace('You are June', 'You are Mara'), voice: 'af_heart' }],
  ['leo', { guide: june.replace('You are June', 'You are Leo'), voice: 'am_michael' }]
])
function presenter(name, pocket) {
  if (name === 'sasha') return sasha
  if (name === 'june') return { guide: june }
  if (pocket && portraits.has(name)) return portraits.get(name)
  throw Error('Unknown or disabled presenter')
}

export async function warmupPresenter(llm, name, { inference, pocket }, signal) {
  if (inference !== 'pool') throw Error('Presenter warmup requires the Hub pool')
  await llm.warmup(presenter(name, pocket).guide, signal)
}

// A turn remains interruptible after its final packet until the visitor opens the next turn.
// Only the portion that played to completion may enter the next prompt.
export function attach(ws, { pocket = false, inference = 'dedicated', recognize, answer, synthesize, renderer, report = () => {} }) {
  let current,
    unsubscribe,
    closed = false,
    speaker,
    allowVideo = true
  const history = []
  function send(packet) {
    if (closed || ws.readyState !== 1 || ws.bufferedAmount > 4000000) throw cancelled()
    ws.send(JSON.stringify(packet))
  }
  function close() {
    closed = true
    unsubscribe?.()
    current?.video?.cancel()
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
    current?.video?.cancel()
    const id = randomUUID()
    current = {
      id,
      state: 'ready',
      flash: allowVideo && renderer?.ready,
      playback: new ReplyPlayback(id),
      controller: new AbortController()
    }
    send({ event: 'ready', id, renderer: speaker !== sasha ? 'rig' : current.flash ? 'both' : 'gaussian' })
    if (current.flash) sendIdle(id)
  }
  function sendIdle(id) {
    if (renderer.idle && ws.bufferedAmount < 1000000)
      send({ event: 'idle', id, seq: 0, pts_ms: 0, jpeg: renderer.idle })
  }
  function hotJoin() {
    // Upgrade an unused reservation only. Never change renderers after the
    // visitor audio arrives, including during ASR, speech or interruption.
    if (closed || current.state !== 'ready' || current.flash || !renderer.ready) return
    try {
      current.flash = true
      send({ event: 'renderer-ready', id: current.id, renderer: 'both' })
      sendIdle(current.id)
    } catch {
      fail()
    }
  }
  function startVideo(turn) {
    if (!turn.flash || turn.safety || !turn.question) return
    const live = () => !closed && current === turn && !turn.controller.signal.aborted
    return renderer.start(
      turn.id,
      (frame) => {
        // Shed pictures before pressure can displace any speech or control packet.
        if (!live() || ws.bufferedAmount > 1000000) return false
        try {
          send(frame)
          return true
        } catch {
          return false
        }
      },
      (frames) => {
        if (!live()) return
        try {
          send({ event: 'end', id: turn.id, frames })
        } catch {
          fail()
        }
      }
    )
  }
  async function speak(turn, audio, exhibit) {
    const { id, controller } = turn
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)])
    const start = performance.now()
    const time = () => Math.round(performance.now() - start)
    const check = () => {
      signal.throwIfAborted()
      if (current !== turn || closed) throw cancelled()
    }
    const transcript = exhibit ?? await recognize(audio, signal)
    const silence = transcript === null
    const question = silence ? '' : transcript.trim()
    check()
    if ((!silence && !question) || question.length > 800) throw Error('Invalid transcript')
    turn.question = question
    const asrMs = time()
    if (!silence && !exhibit) send({ event: 'heard', id, text: question })
    const safe = urgentReply(question)
    turn.safety = Boolean(safe)
    const messages = [{ role: 'system', content: speaker.guide }, ...history, { role: 'user', content: question }]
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
      const { bytes, timings } = await synthesize(text, signal, speaker.voice)
      check()
      const samples = bytes.length / 2
      if (
        !Array.isArray(timings?.visemes) ||
        !timings.visemes.length ||
        !turn.playback.record(text, offset, samples)
      )
        throw Error('Invalid speech')
      const pcm = bytes.toString('base64')
      if (seq === 0) turn.video = startVideo(turn)
      turn.video?.audio(pcm, samples)
      send({
        event: 'speech',
        ...(turn.video && seq === 0 ? { rendering: true } : {}),
        id,
        seq: seq++,
        text,
        offset,
        rate: 24000,
        timings,
        pcm
      })
      firstAudioMs ??= time()
      offset += samples
      words.push(text)
    }
    check()
    if (!seq) throw Error('Empty response')
    turn.text = words.join(' ')
    turn.state = 'sent'
    if (turn.video) turn.video.end()
    else send({ event: 'end', id, frames: 0 })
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
      if (msg.op === 'boot' && !current) {
        speaker = presenter(msg.name, pocket)
        // The resident video worker is bound to Sasha's portrait.
        allowVideo = speaker === sasha && msg.flash !== false
        send({ event: 'intro', via: inference, canInterrupt: true, exhibits: true })
        reserve()
        if (allowVideo && msg.hotJoin === true && !current.flash) unsubscribe = renderer?.onWarm(hotJoin)
      } else if (
        msg.op === 'exhibit' && current?.state === 'ready' &&
        current.id === msg.id && exhibits.has(msg.target)
      ) {
        const turn = current
        turn.state = 'working'
        void speak(turn, undefined, exhibits.get(msg.target)).catch(() => {
          if (turn === current && !turn.controller.signal.aborted) fail()
        })
      } else if (
        msg.op === 'interrupt' &&
        current &&
        current.state !== 'ready' &&
        current.playback.interrupt(msg)
      ) {
        current.video?.cancel()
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

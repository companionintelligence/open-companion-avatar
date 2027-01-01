// Install the optional model and all styles on the host. Never accept a model
// path, style, URL or other Python options from a phone.
import { timedSpeech } from '../live-stories/timedSpeech.mjs'

const voices = new Map([
  ['jane', 'af_heart'],
  ['jack', 'am_michael'],
  ['john', 'bm_george'],
  ['sasha', 'bf_emma'],
  ['mara', 'af_bella'],
])

export function timedVoice(worker) {
  return async (actor, text, signal, style) => {
    signal.throwIfAborted()
    const voice = voices.get(actor)
    if (!voice) throw Error('Unknown presenter')
    // Release the call immediately on barge-in. serialSpeech still owns
    // and drains the outstanding line before admitting another request.
    let cancel
    const interrupted = new Promise((_, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
    })
    let reply
    try {
      reply = await Promise.race([worker.call({ voice, text, ...(style && { style }) }, signal), interrupted])
      signal.throwIfAborted()
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    const { timings } = timedSpeech(reply)
    return { pcm: reply.pcm, timings }
  }
}

export async function loadCallVoice() {
  if (!process.env.CALL_KOKORO) return
  // Optional dependency of this mode only. One warm serial queue drains
  // cancelled jobs before allowing another call to read a worker result.
  const { startWorker } = await import('../live-stories/speechWorkers.mjs')
  const worker = startWorker(
    'call',
    () => {
      // An operator who enabled the timed model should get a restart from
      // their service supervisor instead of an unexpected voice change.
      console.error('The local call voice worker stopped.')
      process.exit(1)
    },
    process.env,
    true
  )
  await worker.ready
  const speak = timedVoice(worker)
  await speak('jane', 'Welcome.', AbortSignal.timeout(15000))
  return speak
}

// A second guarded process prevents speech synthesis and animation from
// blocking each other. Only the isolated host page can submit this shape.
export async function loadCallMotion() {
  if (!process.env.CALL_MARA_MODELS) return
  const { startWorker } = await import('../live-stories/speechWorkers.mjs')
  const worker = startWorker(
    'motion',
    () => console.error('Local motion worker stopped. Using browser motion.'),
    process.env,
    true
  )
  await worker.ready
  return (request, signal) => worker.call(request, signal)
}

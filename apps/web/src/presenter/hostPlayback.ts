function waitUntil(time: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const remaining = time - performance.now()
    if (remaining <= 0) return resolve()
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, remaining)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

// The phone queues PCM contiguously. Let a follow-up packet cross the network
// during the previous phrase, but keep its first picture on the original clock.
// A new turn or a synthesis underrun has no earlier audio to cover the lead.
export async function cueSpeech(
  start: number,
  contiguous: boolean,
  signal: AbortSignal,
  deliver: (at: number) => void,
  warmOpening = false
) {
  // A native Pocket opening has a known start on the capture grid. Use
  // 18 ms of the phone's 25 ms Web Audio queue for transport and decode.
  // Keep the original timestamp so early captures never become speech.
  const advance = contiguous ? 200 : warmOpening ? 18 : 0
  await waitUntil(start - advance, signal)
  signal.throwIfAborted()
  const at = Math.max(start, performance.now())
  deliver(at)
  if (contiguous) await waitUntil(at, signal)
  signal.throwIfAborted()
  return at
}

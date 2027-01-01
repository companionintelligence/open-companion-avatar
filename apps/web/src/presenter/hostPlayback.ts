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
  deliver: (at: number) => void
) {
  await waitUntil(start - (contiguous ? 200 : 0), signal)
  signal.throwIfAborted()
  const at = Math.max(start, performance.now())
  deliver(at)
  if (contiguous) await waitUntil(at, signal)
  signal.throwIfAborted()
  return at
}

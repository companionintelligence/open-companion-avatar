// One gate per private single-presenter connection. Prepare public context
// before submitting any microphone data. Never replay a rejected utterance.
export function guideGate() {
  let pending
  return {
    start(load) {
      const probe = Promise.resolve().then(load).then(
        proof => Number.isSafeInteger(proof?.publicTokens) && proof.publicTokens > 0,
        () => false
      )
      pending = probe
      return probe
    },
    async ready(signal) {
      const probe = pending
      return !!probe && await probe && pending === probe && !signal?.aborted
    },
    clear() { pending = undefined }
  }
}

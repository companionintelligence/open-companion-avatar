// No conversation opens until all dependencies have succeeded. A private
// broker's catalog is unrelated to the local speech socket. Its round trip
// can overlap Kokoro's fixed, local test phrase. Dedicated installations
// still check local GPU residency before starting speech synthesis.
export async function prepareVoice(
  { llm, asr, tts, synthesize, urgentReply, warmup, overlapCatalog = false, mark = () => {} },
  signal
) {
  signal.throwIfAborted()
  const model = llm.resident(signal)
  const speech = Promise.all([tts.ready, overlapCatalog ? undefined : model]).then(async () => {
    signal.throwIfAborted()
    await synthesize('Welcome to the museum.', signal)
  })
  const safety = Promise.resolve().then(() => urgentReply('Hello.'))
  const measured = async (label, ready) => {
    const value = await ready
    mark(label)
    return value
  }
  const [profile] = await Promise.all([
    measured('modelCheckMs', model),
    measured('asrReadyMs', asr.ready),
    measured('ttsReadyMs', speech),
    measured('safetyReadyMs', safety),
    warmup && measured('hubVerifiedMs', warmup())
  ])
  signal.throwIfAborted()
  return profile
}

// During optional page preloading, ws holds the HTTP upgrade until the whole
// voice chain succeeds. No client can send a boot message or capture audio yet.
// Keep the two arguments so ws recognizes its asynchronous verification form.
export function waitForVoice(ready) {
  return (_connection, accept) => {
    ready.then(
      () => accept(true),
      () => accept(false, 503)
    )
  }
}

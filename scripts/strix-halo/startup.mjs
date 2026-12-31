// Recognition has its own Python process. Keep it loading while the private
// model is checked, Kokoro warms and the first local safety check compiles.
// No conversation opens until every dependency has actually succeeded.
export async function prepareVoice({ llm, asr, tts, synthesize, urgentReply, warmup }, signal) {
  const speech = Promise.all([llm.resident(signal), tts.ready]).then(async ([profile]) => {
    signal.throwIfAborted()
    await synthesize('Welcome to the museum.', signal)
    return profile
  })
  const safety = Promise.resolve().then(() => urgentReply('Hello.'))
  const [profile] = await Promise.all([speech, asr.ready, safety, warmup?.()])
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

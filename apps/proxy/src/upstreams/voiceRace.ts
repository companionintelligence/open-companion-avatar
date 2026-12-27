/** Private, whole-result workers only. Never race model prompts or open streams. */
type VoiceTask<T> = (signal: AbortSignal) => Promise<T>

/**
 * Recognition starts both approved local decoders. Give the preferred voice
 * 75 ms alone so a healthy synthesizer normally does the work just once.
 * A refusal, invalid result or startup error releases the backup immediately.
 */
export function firstVoice<T>(
  signal: AbortSignal,
  primary: VoiceTask<T>,
  backup: VoiceTask<T> | undefined,
  valid: (value: T) => boolean,
  delayMs = 0
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted()
    const group = new AbortController()
    let remaining = backup ? 2 : 1
    let launched = false
    let timer: ReturnType<typeof setTimeout> | undefined
    function close() {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      group.abort()
    }
    function cancel() {
      close()
      reject(signal.reason)
    }
    async function run(task: VoiceTask<T>) {
      try {
        const value = await task(group.signal)
        if (group.signal.aborted) return
        if (!valid(value)) throw Error('Invalid voice result')
        close()
        resolve(value)
      } catch (err) {
        if (group.signal.aborted) return
        if (--remaining) return startBackup()
        close()
        reject(backup ? Error('Local speech unavailable') : err)
      }
    }
    function startBackup() {
      if (!backup || launched || group.signal.aborted) return
      launched = true
      clearTimeout(timer)
      void run(backup)
    }
    signal.addEventListener('abort', cancel, { once: true })
    if (backup && delayMs) timer = setTimeout(startBackup, delayMs)
    void run(primary)
    if (!delayMs) startBackup()
  })
}

export function completeTranscript(result: { text: string }): boolean {
  const row = result as { text?: unknown; partial?: boolean; final?: boolean; is_final?: boolean }
  return (
    !!row &&
    typeof row.text === 'string' &&
    !!row.text.trim() &&
    row.partial !== true &&
    row.final !== false &&
    row.is_final !== false
  )
}

export function audiblePcm(samples: Buffer): boolean {
  if (!samples.length || samples.length % 2) return false
  for (let i = 0; i < samples.length; i += 2) {
    if (Math.abs(samples.readInt16LE(i)) > 4) return true
  }
  return false
}

/**
 * A server operator may configure a second port on the same local speech host.
 * A client never supplies a destination. Don't copy audio to a hosted service,
 * accept URL credentials or allow a redirect to move a paired request elsewhere.
 */
export function localBackup(base: string, allowed: Set<string>, port?: string): string | undefined {
  if (!port || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return
  try {
    const url = new URL(base)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !allowed.has(url.hostname) ||
      url.username ||
      url.password ||
      /[?#]/.test(base)
    )
      return
    const original = url.origin
    url.port = port
    if (url.origin !== original) return url.href.replace(/\/$/, '')
  } catch {
    // An invalid backup setting never broadens the primary destination.
  }
}

// Minimal boundary for the optional, pinned Pocket Avatar ESM distribution.
// Local chat and portrait rendering only. The optional microphone has its own consent path.
// Holds generated voice only. At most one future WAV is synthesized during playback.
export interface SpeechClip {
  wav: Promise<ArrayBuffer | undefined>
  next?: SpeechClip
}

export interface Face {
  speak(text: string, prepared?: ArrayBuffer, following?: SpeechClip): Promise<void>
  readonly usesPhonon?: boolean
  stop(): void
  destroy(): void
}

export type Turn = { q: string; a: string }
type Look = () => Promise<ImageBitmap | undefined>
interface Brain {
  (prompt: string, history: Turn[], signal: AbortSignal): AsyncIterable<string>
  ready(): Promise<{ able: boolean; here: boolean }>
  load(update: (fraction: number) => void, signal: AbortSignal): Promise<void>
  end(): void
}

interface SDK {
  missing(film: false): Promise<string | undefined>
  useAssets(path: string): void
  createAvatar(
    host: HTMLElement,
    options: {
      character?: 'mara'
      photo?: Blob
      voice: 'af_heart'
      thrifty: true
      progress(what: string, fraction: number): void
    }
  ): Promise<Face>
  onDevice(options: { name: string; role?: string; look: Look }): Brain
}

export class CapabilityError extends Error {}

export async function pocketSDK(): Promise<SDK> {
  const path = new URL('/pocket/pocket-avatar.js', location.origin).href
  let sdk: SDK
  try {
    sdk = await import(/* @vite-ignore */ path)
    sdk.useAssets('/pocket/files/')
  } catch {
    throw new CapabilityError(
      'Pocket Avatar is missing from this installation. The four Gaussian portraits work separately.'
    )
  }
  if (await sdk.missing(false))
    throw new CapabilityError('Pocket Avatar needs WebGPU with 16-bit support. Gaussian portraits use WebGL 2.')
  return sdk
}

// The SDK shares one worker and one stream callback per page. Keep camera
// access outside the SDK. The worker can claim a single, already approved
// bitmap during a single turn, never a live video element.
export class LocalChat {
  private readonly brain: Brain
  private history: Turn[] = []
  private active?: { signal: AbortSignal; settled: Promise<void> }
  private frame?: ImageBitmap

  constructor(sdk: SDK, name: string, role?: string) {
    this.brain = sdk.onDevice({
      name,
      role,
      look: async () => {
        const frame = this.frame
        this.frame = undefined
        return frame
      }
    })
  }

  async load(progress: (fraction: number) => void, signal: AbortSignal) {
    const { able } = await this.brain.ready()
    signal.throwIfAborted()
    if (!able) throw new CapabilityError('Local chat needs more GPU memory and browser storage.')
    await this.brain.load(progress, signal)
    signal.throwIfAborted()
  }

  async reply(question: string, signal: AbortSignal, frame?: ImageBitmap, emit?: (text: string) => void) {
    // A stopped worker can still be unwinding its async iterator. Only
    // wait for a cancelled turn. Two live requests must never share the SDK.
    if (!signal.aborted && this.active?.signal.aborted) await this.active.settled
    if (signal.aborted || this.active) {
      frame?.close()
      signal.throwIfAborted()
      throw new Error('A reply is in progress')
    }
    let settle!: () => void
    const settled = new Promise<void>((resolve) => {
      settle = resolve
    })
    this.active = { signal, settled }
    this.frame = frame
    try {
      const prompt = frame ? 'Look at this! ' + question : question
      const lines: string[] = []
      for await (const line of this.brain(prompt, frame ? [] : this.history, signal)) {
        signal.throwIfAborted()
        // A photo is never voiced before the SDK confirms it consumed the frame.
        if (!frame && line) emit?.((lines.length ? ' ' : '') + line)
        lines.push(line)
      }
      signal.throwIfAborted()
      // Pocket's vision heuristic skips some prompts. Never present an
      // answer to a text-only prompt as a description of the submitted image.
      if (this.frame) throw new CapabilityError('The model skipped this photo. Try “What do you see?”')
      const answer = lines.join(' ').trim()
      if (!answer) throw new CapabilityError('I couldn’t answer that. Try a shorter question.')
      if (!frame) this.history = [...this.history, { q: question, a: answer }].slice(-4)
      return answer
    } finally {
      this.active = undefined
      settle()
      this.frame?.close()
      this.frame = undefined
    }
  }

  end() {
    this.frame?.close()
    this.frame = undefined
    this.history = []
    this.brain.end()
  }
}

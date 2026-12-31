import type { LLMParams, LLMResult } from '../llmTypes'
import { linkSignals, readLatestInterrupt } from '../llmInterrupt'
import { nativeSDK, pocketPort } from './pocketNative'
import { pocketGuide } from './pocketGuide'

type Exchange = { q: string; a: string }
type Brain = {
  ready(): Promise<{ able: boolean; here: boolean }>
  load(progress?: (value: number) => void, signal?: AbortSignal): Promise<void>
  (question: string, past: Exchange[], signal: AbortSignal): AsyncIterable<string>
  reset?(): void
  end(): void
}
type SDK = {
  useAssets(base: string, cache: boolean): void
  onDevice(profile?: { name: string; role: string }): Brain
}

const path = '/pocket-sdk/'
const entry = path + 'pocket-avatar.js'
export const pocketAvailable = () =>
  !!pocketPort() ||
  import.meta.env.VITE_POCKET_SELF_HOSTED === 'true' ||
  import.meta.env.VITE_POCKET_PACKED === 'true' ||
  import.meta.env.VITE_POCKET_TEXT_PACKED === 'true'

async function localSDK(): Promise<SDK> {
  const port = pocketPort()
  if (port) return nativeSDK(port)
  if (!pocketAvailable()) throw Error('This build has no local Pocket model.')
  const sdk: SDK = await import(/* @vite-ignore */ entry)
  sdk.useAssets(path, false)
  return sdk
}

export async function pocketCapability() {
  const sdk = await localSDK()
  return sdk.onDevice().ready()
}

// Keep pairs separate from the generic transcript so that a later server
// connection cannot inherit a private question. The SDK reuses one worker.
export class PocketModel {
  private pairs: Exchange[] = []
  private active?: Brain
  private turn?: AbortController
  private prepared?: Promise<SDK>
  private readonly load: () => Promise<SDK>

  constructor(load: () => Promise<SDK> = localSDK) {
    this.load = load
  }

  // Load only after the visitor selects Pocket. An interrupted preparation
  // must never revive an old conversation or close a newer worker.
  prepare(name?: string) {
    if (this.prepared) return
    const pending = this.load().then(async (sdk) => {
      if (this.prepared === pending) {
        const profile = name ? { name, role: pocketGuide(name, '', []) } : undefined
        const brain = (this.active = sdk.onDevice(profile))
        await brain.load()
      }
      return sdk
    })
    this.prepared = pending
    void pending.catch(() => {
      if (this.prepared === pending) this.prepared = undefined
    })
  }

  clear() {
    this.active?.reset?.()
    this.turn?.abort()
    this.turn = undefined
    this.pairs = []
  }

  dispose() {
    this.prepared = undefined
    this.clear()
    this.active?.end()
    this.active = undefined
  }

  async answer(params: LLMParams, name: string): Promise<LLMResult> {
    const { userMessage, interrupt, responseCallback, statusCallback, setThinking } = params
    this.turn?.abort()
    const turn = (this.turn = new AbortController())
    const signal = linkSignals(params.signal, turn.signal)
    const current = () => this.turn === turn && readLatestInterrupt(params.latestInterrupt) <= interrupt
    const stale = () => signal.aborted || !current()
    const cancelled = { success: false }
    if (stale()) return cancelled
    // A GPU worker may stop responding without rejecting load() or next().
    // Keep slow, progressing downloads alive and stop stalled work locally.
    let timer: ReturnType<typeof setTimeout> | undefined
    let timedOut = false
    const stopped = new Promise<LLMResult>((resolve) => {
      signal.addEventListener('abort', () => resolve(cancelled), { once: true })
    })
    const progress = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (stale()) return
        timedOut = true
        turn.abort()
        const worker = this.active
        this.active = undefined
        this.prepared = undefined
        worker?.end()
      }, 90000)
    }
    const generate = async (): Promise<LLMResult> => {
      if (this.prepared) statusCallback?.({ color: 'loading', text: 'Starting Pocket…' })
      const sdk = await (this.prepared ?? this.load())
      if (stale()) return cancelled
      this.prepared = Promise.resolve(sdk)
      const brain = (this.active = sdk.onDevice({ name, role: pocketGuide(name, userMessage, this.pairs) }))
      // The SDK reports each downloaded block. Thousands of redundant React
      // updates and console messages compete with the room's animation loop.
      let lastPercent = -1
      await brain.load((fraction) => {
        if (stale() || !Number.isFinite(fraction)) return
        const percent = Math.max(0, Math.min(100, Math.floor(fraction * 100)))
        if (percent <= lastPercent) return
        lastPercent = percent
        progress()
        statusCallback?.({
          color: 'loading',
          text: percent === 100 ? 'Starting Pocket…' : 'Loading Pocket · ' + percent + '%'
        })
      }, signal)
      if (stale()) return cancelled
      progress()
      statusCallback?.({ color: 'ready', text: 'Pocket ready on this device' })
      let response = ''
      for await (const sentence of brain(userMessage, this.pairs.slice(), signal)) {
        if (stale()) return cancelled
        if (!sentence.trim()) continue
        progress()
        // Restore normal animation as soon as there is something to say.
        if (!response) setThinking?.(false)
        const breath = (response ? ' ' : '') + sentence.trim()
        response += breath
        responseCallback?.({ text: response, breath, ready: true, final: false, interrupt })
      }
      if (stale()) return cancelled
      if (!response) throw Error('Empty Pocket response')
      this.pairs = [...this.pairs, { q: userMessage, a: response }].slice(-4)
      responseCallback?.({ text: response, breath: '', ready: true, final: true, interrupt })
      return { success: true, fullResponse: response }
    }
    setThinking?.(true)
    progress()
    try {
      const result = await Promise.race([stopped, generate()])
      if (timedOut && current())
        return {
          success: false,
          error: Error('Pocket stopped responding on this device. Try again or choose a simpler room.')
        }
      return result
    } catch {
      if (stale()) return cancelled
      return {
        success: false,
        error: Error('Pocket could not run locally. Check this build’s model pack, WebGPU and available storage.')
      }
    } finally {
      clearTimeout(timer)
      if (current()) {
        this.turn = undefined
        setThinking?.(false)
      }
    }
  }
}

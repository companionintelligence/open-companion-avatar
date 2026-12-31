import type { MicVADController } from '../vad/micVadController'
import { usesPocketEars } from './pocketEars'

type VoiceEvent = {
  session: string
  type: 'start' | 'confirmed' | 'end' | 'misfire' | 'error'
  turn: number
  text?: string
}
type Handle = { remove: () => Promise<void> | void }
export interface PocketMic {
  prepare?: (options: Record<string, never>) => Promise<unknown>
  addListener: (name: 'voice', callback: (event: VoiceEvent) => void) => Handle | Promise<Handle>
  start: (options: { session: string }) => Promise<{ ready: boolean }>
  stop: (options: { session: string }) => Promise<unknown>
}

export function pocketMic(): PocketMic | undefined {
  if (!usesPocketEars(true)) return
  return (window as unknown as { Capacitor?: { Plugins?: { PocketMic?: PocketMic } } }).Capacitor?.Plugins?.PocketMic
}

type Hooks = {
  listening: (on: boolean) => void
  start: () => void
  confirmed: () => void
  end: (text: string) => void
  misfire: () => void
  unavailable: (error: unknown) => void
}

type Session = { id: string; pending?: Promise<void>; handle?: Handle; requested?: boolean }

/** Android owns acquisition, endpointing and decoding. Only turn boundaries and final words cross the bridge. */
export function createPocketMicController(plugin: PocketMic, hooks: Hooks): MicVADController {
  let active: Session | undefined
  async function remove(handle?: Handle) {
    try { await handle?.remove() } catch { /* stale callbacks are also gated by session */ }
  }

  async function stop() {
    const session = active
    if (!session) return
    active = undefined
    hooks.listening(false)
    const removed = remove(session.handle)
    try {
      if (session.requested) await plugin.stop({ session: session.id })
    } catch { /* the activity may already be gone */ }
    await removed
  }

  async function open(session: Session) {
    let turn = -1
    let speaking = false
    let confirmed = false
    function fail(error: unknown) {
      if (active !== session) return
      void stop()
      hooks.unavailable(error)
    }
    function receive(event: VoiceEvent) {
      if (active !== session || !session.requested || event.session !== session.id) return
      if (event.type === 'error') return fail(new Error('Offline microphone unavailable'))
      if (!Number.isSafeInteger(event.turn) || event.turn < 0) return
      if (event.type === 'start' && event.turn > turn) {
        turn = event.turn
        speaking = true
        confirmed = false
        hooks.start()
        return
      }
      if (!speaking || event.turn !== turn) return
      if (event.type === 'confirmed' && !confirmed) {
        confirmed = true
        hooks.confirmed()
      } else if (event.type === 'misfire' || event.type === 'end') {
        speaking = false
        const text = event.type === 'end' && typeof event.text === 'string' && event.text.trim()
        if (text) hooks.end(text)
        else hooks.misfire()
      }
    }
    try {
      const handle = await plugin.addListener('voice', receive)
      if (active !== session) return remove(handle)
      session.handle = handle
      session.requested = true
      const result = await plugin.start({ session: session.id })
      if (active !== session) return
      if (!result?.ready) return fail(new Error('Offline microphone did not start'))
      hooks.listening(true)
    } catch (error) {
      fail((error as { code?: string })?.code === 'PERMISSION_DENIED'
        ? new DOMException('Microphone permission denied', 'NotAllowedError') : error)
    }
  }

  return {
    load: async () => {},
    start: () => {
      if (active?.pending) return active.pending
      const session: Session = { id: crypto.getRandomValues(new Uint32Array(4)).join('-') }
      active = session
      session.pending = open(session)
      return session.pending
    },
    stop,
    release: stop,
    isWanted: () => !!active
  }
}

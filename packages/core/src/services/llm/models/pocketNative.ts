import { atSpeed } from '../../tts/tempo'

// Installed only by shells which include the verified GGUF. The app never
// passes a file name, URI, account credential or microphone data to this API.
type Request = {
  op: 'warm' | 'begin' | 'next' | 'reset' | 'close' | 'speech'
  session: string
  turn?: number
  system?: string
  question?: string
  first?: boolean
}
type Result = { data?: string; done?: boolean }
export type Exchange = (req: Request) => Promise<Result>

export function pocketPort(): Exchange | undefined {
  if (typeof window === 'undefined') return
  const host = window as unknown as {
    webkit?: { messageHandlers?: { PocketNative?: { postMessage: Exchange } } }
    Capacitor?: { Plugins?: { PocketNative?: { exchange: Exchange } } }
  }
  const ios = host.webkit?.messageHandlers?.PocketNative
  if (window.location.protocol === 'capacitor:' && window.location.host === 'localhost' && ios)
    return (req) => ios.postMessage(req)
  const android = host.Capacitor?.Plugins?.PocketNative
  if (window.location.origin === 'https://localhost' && android?.exchange) return (req) => android.exchange(req)
}

// Recreate the profile every turn, retaining the native context until the
// avatar, conversation or provider changes. All commands are serialized there.
export function nativeSDK(call: Exchange) {
  // Capacitor custom schemes can provide getRandomValues without randomUUID.
  const session = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join('-')
  let serial = 0
  let warm: Promise<Result> | undefined
  const load = async (system?: string) => {
    warm ??= call({ op: 'warm', session, system }).catch((error) => {
      warm = undefined
      throw error
    })
    await warm
  }
  const reset = () => {
    ++serial
    if (warm) void call({ op: 'reset', session }).catch(() => {})
  }
  return {
    useAssets: () => {},
    onDevice(profile?: { role: string }) {
      async function* chat(question: string, _history: unknown, signal: AbortSignal) {
        if (signal.aborted) return
        const turn = ++serial
        const current = () => !signal.aborted && turn === serial
        const decoder = new TextDecoder('utf-8', { fatal: true })
        let buffer = ''
        // Current Android shells can return the first chunk with begin.
        // Older and Apple bridges still acknowledge with an empty result.
        const start = await call({ op: 'begin', session, turn, question, system: profile?.role ?? '', first: true })
        let first = start.data || start.done ? start : undefined
        while (current()) {
          const result = first ?? await call({ op: 'next', session, turn })
          first = undefined
          if (!current()) return
          const bytes = Uint8Array.from(atob(result.data ?? ''), (s) => s.charCodeAt(0))
          if (!result.done && !bytes.length) throw Error('Empty native fragment')
          buffer += decoder.decode(bytes, { stream: !result.done })
          if (result.done) {
            if (buffer.trim()) yield buffer.trim()
            return
          }
          // Start device speech at a phrase boundary while decoding continues.
          const split = buffer.match(/^(.{12,}?[,:;.!?]|.{35,}?\S)\s+/s)
          if (split) {
            yield split[1].trim()
            buffer = buffer.slice(split[0].length)
          }
        }
      }
      return Object.assign(chat, {
        ready: async () => ({ able: true, here: true }),
        load: () => load(profile?.role),
        reset,
        end() {
          ++serial
          warm = undefined
          void call({ op: 'close', session }).catch(() => {})
        }
      })
    }
  }
}

// The native offline voice pack returns raw mono PCM. Reuse the existing
// Web Audio queue for volume, mouth movement, playback and interruption.
export async function pocketWave(text: string, voice: string, port = pocketPort()) {
  if (!port) return
  const male = /^(male|daniel|aaron|alex|fred|lee|tom|rishi|david|rms)$/i.test(voice)
  const result = await port({ op: 'speech', question: text, turn: male ? 1 : 0, session: 'speech' })
  if (!result.data) return
  const raw = atob(result.data)
  if (!raw.length || raw.length % 2 || raw.length > 1920000) return
  // Trim only trailing silence, retaining 60 ms for unvoiced consonants.
  // Set the base tempo of the bundled voices before the user's speed control.
  const native = new Float32Array(raw.length / 2)
  let stop = native.length
  for (let i = 0; i < native.length; ++i) {
    const lo = raw.charCodeAt(i * 2)
    const hi = raw.charCodeAt(i * 2 + 1)
    native[i] = ((lo | (hi << 8)) << 16 >> 16) / 32768
  }
  while (stop && Math.abs(native[stop - 1]) < 0.002) --stop
  if (!stop) return
  const source = native.subarray(0, Math.min(native.length, stop + 960))
  const samples = source.length >= 8000 ? atSpeed(source, 16000, 1.2) : source
  const wave = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(wave)
  const bytes = new Uint8Array(wave)
  const put = (offset: number, label: string) => bytes.set(new TextEncoder().encode(label), offset)
  put(0, 'RIFF')
  view.setUint32(4, wave.byteLength - 8, true)
  put(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  put(36, 'data')
  view.setUint32(40, wave.byteLength - 44, true)
  for (let i = 0; i < samples.length; ++i) view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), true)
  return wave
}

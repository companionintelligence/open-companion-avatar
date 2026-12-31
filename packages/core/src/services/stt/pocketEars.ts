// The Android shell uses the VAD stream already opened by a microphone tap.
// Neither a missing model nor a failed turn may switch an offline visit to a
// browser speech recognizer or upload it to a previously configured server.
type Packet = { session: string; op: 'warm' | 'begin' | 'feed' | 'finish' | 'cancel' | 'close'; turn: number; data?: string }
type Exchange = (packet: Packet) => Promise<{ text?: string }>
type Shell = { Capacitor?: { getPlatform?: () => string; Plugins?: { PocketEars?: { exchange: Exchange } } } }
const host = () => typeof window !== 'undefined' ? (window as unknown as Shell).Capacitor : undefined

export const usesPocketEars = (pocket: boolean) =>
  pocket && typeof window !== 'undefined' && window.location.origin === 'https://localhost' &&
    host()?.getPlatform?.() === 'android'

const exchange: Exchange = async packet => {
  const plugin = usesPocketEars(true) && host()?.Plugins?.PocketEars
  if (!plugin) throw Error('Offline dictation unavailable')
  return plugin.exchange(packet)
}

function pcm(frames: Float32Array[]) {
  let data = ''
  for (const frame of frames) {
    for (const value of frame) {
      const sample = Math.min(32767, Math.max(-32768, Math.round(value * 32768)))
      data += String.fromCharCode(sample & 255, (sample >> 8) & 255)
    }
  }
  return data
}

/** One controller per opt-in. VAD delivers 32 ms frames, including the trailing silence. */
export function createPocketEars(unavailable: () => void, call: Exchange = exchange) {
  const session = crypto.getRandomValues(new Uint32Array(4)).join('-')
  let sequence = 0
  let turn = 0
  let frames: Float32Array[] = []
  let closed = false
  let delivered = false
  let sentFirstPacket = false
  let release: (() => void) | undefined
  let queue = Promise.resolve()
  // Submit only one packet at a time. A backlogged worker must not cause an
  // unbounded queue or keep delivering audio after the mic has been closed.
  let pending = 0
  let tail: { data: string; packets: number } | undefined
  function close() {
    if (closed) return
    closed = true
    release?.()
    frames = []
    tail = undefined
    void call({ session, turn, op: 'close' }).catch(() => {})
  }
  function fail() {
    if (closed) return
    close()
    unavailable()
  }
  function send(op: Packet['op'], data?: string, coalesce = false) {
    // Charge every logical packet against the safety limit, even when combined.
    if (closed || ++pending > 96) {
      fail()
      return Promise.resolve(undefined)
    }
    // Only combine adjacent PCM still waiting on the bridge. Never wait for
    // more audio. Four 128 ms packets at 16 kHz mono fit in 16 KiB of PCM16.
    if (coalesce && data && tail && tail.packets < 4 && tail.data.length + data.length <= 16384) {
      tail.data += data
      tail.packets++
      return Promise.resolve(undefined)
    }
    const batch = data === undefined ? undefined : { data, packets: 1 }
    tail = coalesce ? batch : undefined
    const packet: Packet = { op, turn, session }
    const request = queue.then(async () => {
      if (closed) return
      if (batch) {
        if (tail === batch) tail = undefined
        packet.data = btoa(batch.data)
      }
      // The WebView can be torn down while a decoder is running. Bound each
      // outstanding call and settle the queue immediately when leaving a visit.
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        return await Promise.race([
          call(packet),
          new Promise<undefined>((resolve, reject) => {
            release = () => resolve(undefined)
            timer = setTimeout(() => reject(Error('Offline dictation stalled')), op === 'warm' ? 20000 : 8000)
          })
        ])
      } finally {
        clearTimeout(timer)
        release = undefined
      }
    })
    queue = request.then(() => { pending -= batch?.packets ?? 1 }, fail)
    return request.catch(() => undefined)
  }
  function feed() {
    if (!turn || !frames.length) return
    delivered = true
    void send('feed', pcm(frames), sentFirstPacket)
    frames = []
  }
  function cancel() {
    if (turn) void send('cancel')
    frames = []
    turn = 0
  }
  void send('warm')
  return {
    frame(samples: Float32Array) {
      if (closed) return
      frames.push(samples.slice())
      if (!turn) {
        // Keep only the same 256 ms pre-roll as the detector plus its onset frame.
        if (frames.length > 9) frames.shift()
      } else if (frames.length >= 4) {
        feed()
        sentFirstPacket = true
      }
    },
    begin() {
      if (closed) return
      if (turn) cancel()
      delivered = false
      sentFirstPacket = false
      turn = ++sequence
      void send('begin')
      feed()
    },
    async finish(signal: AbortSignal, utterance?: ArrayBuffer) {
      if (closed || !turn || signal.aborted) return { ok: false, text: '' }
      feed()
      // Some detector adapters expose only an end-of-speech buffer. Feed it
      // once locally in bounded chunks, never re-send a streamed utterance.
      if (!delivered && utterance?.byteLength) {
        if (utterance.byteLength % 4 || utterance.byteLength > 60 * 16000 * 4) {
          cancel()
          return { ok: false, text: '' }
        }
        const samples = new Float32Array(utterance)
        for (let i = 0; i < samples.length; i += 16000)
          void send('feed', pcm([samples.subarray(i, i + 16000)]))
      }
      const reply = send('finish')
      turn = 0
      const result = await reply
      if (closed || signal.aborted || !result) return { ok: false, text: '' }
      return { ok: true, text: result.text?.trim() ?? '' }
    },
    cancel,
    close
  }
}

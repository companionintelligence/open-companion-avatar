import { CapabilityError } from './pocket'

// Wire contract in Pocket Avatar 1.5.1 src/speech/ears.ts. Keep one recognizer
// per window, but never leave a recorder or audio track open between turns.
type Reply = { ready: true } | { share: number } | { words: string; job: number } | { failed: string }
type Session = { end: () => void; result: Promise<string> }

export class Dictation {
  private worker?: Worker
  private turn = 0
  private cancel?: () => void

  get ready() {
    return !!this.worker
  }

  close() {
    this.cancel?.()
    this.worker?.terminate()
    this.worker = undefined
  }

  async load(progress: (part: number) => void) {
    if (this.worker) return
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder ||
      !window.OfflineAudioContext
    )
      throw new CapabilityError('Dictation needs HTTPS or localhost and a browser with audio recording.')
    return this.loadRecognizer(progress)
  }

  // A private render process can use the same worker without opening, or
  // even requesting access to, the host microphone.
  async loadRecognizer(progress: (part: number) => void) {
    if (this.worker) return
    const worker = new Worker('/pocket/assets/ears-BtlQSu0E.js', { type: 'module' })
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        this.cancel = undefined
        worker.terminate()
        reject(new CapabilityError('Local dictation could not load. You can still type.'))
      }
      this.cancel = fail
      worker.onerror = fail
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if ('share' in data) progress(data.share)
        if ('failed' in data) fail()
        if ('ready' in data) {
          worker.onmessage = worker.onerror = null
          this.cancel = undefined
          this.worker = worker
          resolve()
        }
      }
      worker.postMessage({ assets: new URL('/pocket/files/', location.origin).href, storing: true })
      worker.postMessage({ load: true })
    })
  }

  // PCM is transferred to the worker. The owner must not reuse the buffer.
  transcribe(sound: Float32Array<ArrayBuffer>) {
    const worker = this.worker
    if (!worker || this.cancel) throw new Error('Recognizer unavailable')
    const job = ++this.turn
    return new Promise<string>((resolve, reject) => {
      const clear = () => {
        worker.onmessage = worker.onerror = null
        this.cancel = undefined
      }
      const fail = () => {
        clear()
        reject(new Error('Dictation stopped'))
      }
      this.cancel = fail
      worker.onerror = fail
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if ('failed' in data) fail()
        else if ('words' in data && data.job === job) {
          clear()
          resolve(data.words.trim())
        }
      }
      try {
        worker.postMessage({ job, sound }, [sound.buffer])
      } catch {
        fail()
      }
    })
  }

  async record(): Promise<Session> {
    const worker = this.worker
    if (!worker || this.cancel || document.hidden) throw new Error('Unavailable')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false })
    const release = () => stream.getTracks().forEach((track) => track.stop())
    if (worker !== this.worker || document.hidden) {
      release()
      throw new Error('Closed')
    }
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream)
    } catch (error) {
      release()
      throw error
    }
    const end = () => {
      if (recorder.state !== 'inactive') recorder.stop()
      release()
    }
    const result = new Promise<string>((resolve, reject) => {
      const chunks: Blob[] = []
      // A warmed worker outlives the utterance. Drop closures carrying the
      // stream and recorded bytes as soon as the draft or error arrives.
      const clear = () => {
        worker.onmessage = worker.onerror = null
        recorder.ondataavailable = recorder.onerror = null
        recorder.onstop = null
        chunks.length = 0
        this.cancel = undefined
      }
      const fail = () => {
        clear()
        end()
        reject(new Error('Dictation stopped'))
      }
      this.cancel = fail
      recorder.ondataavailable = ({ data }) => chunks.push(data)
      recorder.onerror = fail
      recorder.onstop = async () => {
        release()
        try {
          const bytes = await new Blob(chunks).arrayBuffer()
          chunks.length = 0
          if (worker !== this.worker) return
          const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes)
          if (worker !== this.worker) return
          const sound = audio.getChannelData(0).slice(0, 16000 * 15)
          clear()
          this.transcribe(sound).then(resolve, reject)
        } catch {
          if (worker === this.worker) fail()
        }
      }
      try {
        recorder.start()
      } catch {
        fail()
      }
    })
    return { end, result }
  }
}

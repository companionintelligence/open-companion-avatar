import { afterEach, describe, expect, it, vi } from 'vitest'
import { capturePhrase, speechGate } from './capturePhrase'
import { loadOfflineSpeech, supportsOfflineSpeech } from './offlineSpeech'
import { listenLocally } from './localQuestion'

const quiet = new Float32Array(800)
const voiced = new Float32Array(800).fill(0.08)
const stop = vi.fn()
const getUserMedia = vi.fn()
const stream = { getTracks: () => [{ stop, addEventListener: vi.fn() }] }
const port = { onmessage: (_e: { data: Float32Array }) => {}, close: vi.fn() }
class Audio {
  state = 'running'
  sampleRate = 16000
  audioWorklet = { addModule: async () => {} }
  createMediaStreamSource() {
    return { connect: vi.fn(), disconnect: vi.fn() }
  }
  close = async () => {}
}
const terminate = vi.fn()
const posted = vi.fn()
function device() {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('AudioContext', Audio)
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = port
      connect = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.stubGlobal(
    'Worker',
    class {
      terminate = terminate
      onmessage?: (e: { data: { id: number; text: string } }) => void
      postMessage({ id, samples }: { id: number; samples?: Float32Array }) {
        posted(id, samples)
        queueMicrotask(() => this.onmessage?.({ data: { id, text: samples ? 'What moved?' : 'ready' } }))
      }
    }
  )
  getUserMedia.mockResolvedValue(stream)
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('private speech input', () => {
  it('ignores silence and isolated noise, then waits out a pause', () => {
    const gate = speechGate()
    for (let i = 0; i < 80; i++) expect(gate(i % 8 ? quiet : voiced)).toBe('waiting')
    for (let i = 0; i < 4; i++) gate(voiced)
    for (let i = 0; i < 14; i++) expect(gate(quiet)).toBe('speaking')
    expect(gate(quiet)).toBe('done')
  })
  it('never offers the optional model for an insecure origin or a mobile store build', () => {
    device()
    expect(supportsOfflineSpeech()).toBe(true)
    vi.stubGlobal('isSecureContext', false)
    expect(supportsOfflineSpeech()).toBe(false)
    vi.stubGlobal('isSecureContext', true)
    vi.stubEnv('VITE_MOBILE_STORE_BUILD', 'true')
    expect(supportsOfflineSpeech()).toBe(false)
  })
  it('stops a device granted after cancellation', async () => {
    device()
    let grant!: (value: typeof stream) => void
    const permission = new Promise<typeof stream>((resolve) => { grant = resolve })
    getUserMedia.mockReturnValueOnce(permission)
    const control = new AbortController()
    const result = capturePhrase(new Audio() as unknown as AudioContext, control.signal)
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce())
    control.abort()
    await expect(result).rejects.toThrow()
    grant(stream)
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce())
  })
  it('does not open the mic during a download and releases it before transferring PCM', async () => {
    device()
    const job = new AbortController()
    const model = await loadOfflineSpeech(job.signal, vi.fn())
    expect(getUserMedia).not.toHaveBeenCalled()
    const turn = new AbortController()
    const answer = model.listen(turn.signal)
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce())
    await expect(model.listen(turn.signal)).rejects.toThrow()
    for (let i = 0; i < 30; i++) port.onmessage({ data: quiet })
    for (let i = 0; i < 7; i++) port.onmessage({ data: voiced })
    for (let i = 0; i < 15; i++) port.onmessage({ data: quiet })
    await expect(answer).resolves.toBe('What moved?')
    expect(stop).toHaveBeenCalledOnce()
    expect(port.close).toHaveBeenCalledOnce()
    expect(posted.mock.invocationCallOrder[1]).toBeGreaterThan(stop.mock.invocationCallOrder[0])
    expect(posted.mock.calls[1][1]).toBeInstanceOf(Float32Array)
    expect(posted.mock.calls[1][1].length).toBeLessThan(16000 * 2)
    job.abort()
    expect(terminate).toHaveBeenCalledOnce()
    await expect(model.listen(turn.signal)).rejects.toThrow()
  })
  it('aborts a pending download without microphone access', async () => {
    device()
    const job = new AbortController()
    const loading = loadOfflineSpeech(job.signal, vi.fn())
    job.abort()
    await expect(loading).rejects.toThrow()
    expect(terminate).toHaveBeenCalledOnce()
    expect(getUserMedia).not.toHaveBeenCalled()
  })
  it('keeps interim native transcripts separate from final words', async () => {
    const interim = vi.fn()
    class Recognition {
      static available = async () => 'available'
      get processLocally() {
        return true
      }
      set processLocally(v: boolean) {
        expect(v).toBe(true)
      }
      onresult!: (e: unknown) => void
      abort = vi.fn()
      start() {
        this.onresult({ results: [{ 0: { transcript: 'What' }, isFinal: false }] })
        this.onresult({ results: [{ 0: { transcript: 'What moved?' }, isFinal: true }] })
      }
    }
    vi.stubGlobal('SpeechRecognition', Recognition)
    await expect(listenLocally(new AbortController().signal, { onInterim: interim })).resolves.toBe('What moved?')
    expect(interim).toHaveBeenCalledWith('What')
  })
})

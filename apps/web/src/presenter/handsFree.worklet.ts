import { VoiceGate } from './voiceGate'

declare const AudioWorkletProcessor: { new (): { port: MessagePort } }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void

class HandsFreeMic extends AudioWorkletProcessor {
  private gate = this.makeGate()
  private makeGate(preview = false, draft = false) {
    return new VoiceGate(
      (value) => {
        if (value instanceof Int16Array) this.port.postMessage(value, [value.buffer])
        else this.port.postMessage(value)
      },
      (clip) => {
        if (preview) this.port.postMessage({ preview: clip }, [clip.buffer])
      },
      draft ? () => this.port.postMessage('resume') : undefined
    )
  }
  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      if (data === 'preview' || data === 'draft') this.gate = this.makeGate(true, data === 'draft')
      else if (typeof data?.completed === 'number') this.gate.completed(data.completed, data.question === true)
      else this.gate.mode(data)
    }
  }
  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0]
    if (channel) this.gate.process(channel)
    return true
  }
}
registerProcessor('presenter-hands-free', HandsFreeMic)

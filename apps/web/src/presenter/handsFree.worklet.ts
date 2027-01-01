import { VoiceGate } from './voiceGate'

declare const AudioWorkletProcessor: { new (): { port: MessagePort } }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void

class HandsFreeMic extends AudioWorkletProcessor {
  private preview = false
  private gate = new VoiceGate(
    (value) => {
      if (value instanceof Int16Array) this.port.postMessage(value, [value.buffer])
      else this.port.postMessage(value)
    },
    (clip) => {
      if (this.preview) this.port.postMessage({ preview: clip }, [clip.buffer])
    }
  )
  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      if (data === 'preview') this.preview = true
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

import { VoiceGate } from './voiceGate'

declare const AudioWorkletProcessor: { new (): { port: MessagePort } }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void

class HandsFreeMic extends AudioWorkletProcessor {
  private gate: VoiceGate
  constructor(options?: AudioWorkletNodeOptions) {
    super()
    this.gate = new VoiceGate((value) => {
      if (value instanceof Int16Array) this.port.postMessage(value, [value.buffer])
      else this.port.postMessage(value)
    }, options?.processorOptions?.halo === true)
    this.port.onmessage = ({ data }) => this.gate.mode(data)
  }
  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0]
    if (channel) this.gate.process(channel)
    return true
  }
}
registerProcessor('presenter-hands-free', HandsFreeMic)

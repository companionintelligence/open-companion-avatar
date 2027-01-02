import { loadGenerator, type Generation } from './motionInference'

async function read(file: string) {
  const response = await fetch('/assets/studio-v1/' + file, { mode: 'same-origin' })
  if (!response.ok) throw new Error('Missing local motion model.')
  return response.arrayBuffer()
}

async function open(model?: ArrayBuffer[]) {
  const [simd, [first, last]] = await Promise.all([
    read('sprongmotion.wasm'),
    model ?? Promise.all([read('motion-0.bin'), read('motion-1.bin')])
  ])
  return loadGenerator(WebAssembly.validate(simd) ? simd : await read('sprongmotion-plain.wasm'), [
    new Uint8Array(first),
    new Uint8Array(last)
  ])
}

let generator: ReturnType<typeof open> | undefined
self.onmessage = async ({ data }: MessageEvent<Generation & { model?: ArrayBuffer[] }>) => {
  try {
    const run = await (generator ??= open(data.model))
    const motion = run(data, (current, total) => self.postMessage({ current, total }))
    self.postMessage(motion, { transfer: [motion.joints.buffer, motion.rotations.buffer, motion.contacts.buffer] })
  } catch {
    generator = undefined
    self.postMessage(null)
  }
}

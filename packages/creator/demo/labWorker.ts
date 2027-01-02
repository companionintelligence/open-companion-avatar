import { localGenerator } from '../src/performanceModel'
let run: ReturnType<typeof localGenerator> | undefined
function bytes(data: string) {
  const raw = atob(data),
    out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
self.onmessage = async ({ data }) => {
  try {
    if (!run) {
      const simd = bytes(data.simd)
      run = localGenerator(
        WebAssembly.validate(simd) ? simd.buffer : bytes(data.plain).buffer,
        typeof data.model === 'string' ? bytes(data.model) : data.model,
      )
    }
    const generate = await run
    const take = generate(data.prompt, data.seconds, data.seed, (i) =>
      self.postMessage({ pass: i }),
    )
    self.postMessage({ take })
  } catch (e) {
    run = undefined
    self.postMessage({ error: e instanceof Error ? e.message : 'Motion generation failed.' })
  }
}

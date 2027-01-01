import type { BrowserHardware } from './types.ts'

interface Adapter {
  features: { has(name: string): boolean }
  info?: { vendor?: string; architecture?: string }
}

/** Some browsers never answer when a chip is not to their liking. */
const ANSWER_MS = 2000

/** Asks the browser what it can draw with. Opens no model, camera or connection. */
export async function detectBrowser(): Promise<BrowserHardware> {
  const own = navigator as Navigator & {
    deviceMemory?: number
    gpu?: { requestAdapter(options: object): Promise<Adapter | null> }
  }
  const gl = document.createElement('canvas').getContext('webgl2')
  const named = gl?.getExtension('WEBGL_debug_renderer_info')
  const chip = gl ? String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : undefined
  // Phones allow only a few live contexts, and the portrait needs one.
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  let timer: ReturnType<typeof setTimeout> | undefined
  const adapter = await Promise.race([
    Promise.resolve(own.gpu?.requestAdapter({ powerPreference: 'high-performance' }) ?? null).catch(() => null),
    new Promise<null>((resolve) => {
      timer = setTimeout(resolve, ANSWER_MS, null)
    })
  ])
  clearTimeout(timer)
  return {
    webgl2: !!gl,
    webgpu: !!adapter,
    shaderF16: !!adapter?.features.has('shader-f16'),
    memoryGB: own.deviceMemory,
    chip
  }
}

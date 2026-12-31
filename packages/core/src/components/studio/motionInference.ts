import { direct, type PerformanceCue } from '@ci-avatar/creator/acting'
import { caption, planMotion, type Goal } from './motionPlan'
import { matchMotion, waveHand } from './motionMatch'

/** ABI of the pinned standalone SprongMotion 1.1 wasm32 build. See studio-assets/NOTICE-runtime.txt. */
interface Runtime extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  _initialize(): void
  malloc(n: number): number
  free(p: number): void
  sm_load_model_from_memory(out: number, p: number, n: number): void
  sm_is_model_valid(model: number): number
  sm_is_motion_valid(motion: number): number
  sm_default_options(out: number, model: number): void
  sm_generate_motion_ex(out: number, model: number, text: number, options: number): void
  sm_generate_timeline(out: number, model: number, blocks: number, count: number, options: number): void
  sm_unload_motion(motion: number): void
}

export interface Generation {
  prompt: string
  seconds: number
  seed: number
  precise?: boolean
}

export interface Performance {
  // External sources describe the input layout. A generated take has no source flag.
  acting?: PerformanceCue[]
  source?: 'HumanML3D' | 'MDM' | 'Sample' | 'Video'
  video?: { tracked: number; repaired: number }
  fingers?: Partial<Record<'Left' | 'Right', import('./handcraft').HandClip>>
  frames: number
  fps: number
  joints: Float32Array
  rotations: Float32Array
  contacts: Uint8Array
  confidence: number
  starts: number[]
  waves: ReturnType<typeof waveHand>[]
  goals: Goal[]
}

export async function loadGenerator(wasm: ArrayBuffer, weights: Uint8Array[]) {
  const noop = () => 0
  const { instance } = await WebAssembly.instantiate(wasm, {
    env: { emscripten_notify_memory_growth: noop },
    wasi_snapshot_preview1: { fd_write: noop, fd_close: noop, fd_read: noop, fd_seek: noop }
  })
  const api = instance.exports as Runtime
  api._initialize()
  const allocate = (n: number) => {
    const p = api.malloc(n)
    if (!p) throw new Error('Insufficient memory for motion generation.')
    return p
  }
  const model = allocate(52)
  const motion = allocate(68)
  const options = allocate(68)
  const size = weights.reduce((n, w) => n + w.byteLength, 0)
  const ptr = allocate(size)
  let offset = ptr
  for (const part of weights) {
    new Uint8Array(api.memory.buffer, offset, part.length).set(part)
    offset += part.length
  }
  api.sm_load_model_from_memory(model, ptr, size)
  api.free(ptr)
  if (!api.sm_is_model_valid(model)) throw new Error('The local motion model could not be opened.')

  return (
    { prompt, seconds, seed, precise = false }: Generation,
    progress?: (current: number, total: number) => void
  ): Performance => {
    if (
      !prompt.trim() ||
      prompt.length > 240 ||
      prompt.includes('\0') ||
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > 10 ||
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 2147483647
    )
      throw new Error('Invalid motion request.')
    const { parts, goals, ticks, total: duration } = planMotion(prompt, seconds)
    const blockSize = 20 // wasm32 sm_block, five 4-byte fields
    const blocks = allocate(parts.length * blockSize)
    const strings: number[] = []
    try {
      for (const [index, part] of parts.entries()) {
        const line = new TextEncoder().encode(caption(part, goals[index]) + '\0')
        const input = allocate(line.length)
        strings.push(input)
        new Uint8Array(api.memory.buffer, input, line.length).set(line)
      }
      const generate = (attempt: number): Performance => {
        const currentSeed = (seed + attempt * 104729) & 0x7fffffff
        api.sm_default_options(options, model)
        const ints = new Uint32Array(api.memory.buffer, options, 17)
        const floats = new Float32Array(api.memory.buffer, options, 17)
        floats[0] = duration / 10
        ints[1] = currentSeed
        if (precise && attempt > 0) {
          // Retain the model defaults as one candidate. Refine two alternatives
          // with additional decoding steps, stronger guidance and lower variance.
          ints[2] = attempt === 1 ? 16 : 20
          floats[4] = attempt === 1 ? 3.6 : 4.2
          floats[5] = 3.4
          floats[6] = attempt === 1 ? 0.92 : 0.84
          ints[7] = 40
        }
        if (parts.length === 1) api.sm_generate_motion_ex(motion, model, strings[0], options)
        else {
          for (let i = 0; i < parts.length; i++) {
            const ptr = blocks + i * blockSize
            const fields = new Uint32Array(api.memory.buffer, ptr, 5)
            fields.set([strings[i], 0, 0, (currentSeed + i) & 0x7fffffff, 0])
            new Float32Array(api.memory.buffer, ptr + 8, 1)[0] = ticks[i] / 10
          }
          api.sm_generate_timeline(motion, model, blocks, parts.length, options)
        }
        if (!api.sm_is_motion_valid(motion)) throw new Error('Try a different description.')
        try {
          const data = new Uint32Array(api.memory.buffer, motion, 17)
          const [frames, fps, , positions, poses] = data
          if (frames !== duration * 2 || fps !== 20 || !data[8]) throw new Error('Invalid motion length.')
          const joints = new Float32Array(api.memory.buffer, positions, frames * 22 * 3).slice()
          const rotations = new Float32Array(api.memory.buffer, poses, frames * 22 * 4).slice()
          const contacts = new Uint8Array(api.memory.buffer, data[8], frames * 4).slice()
          const probabilities = new Float32Array(api.memory.buffer, data[11], data[12])
          const confidence = probabilities.reduce((sum, x) => sum + x, 0) / Math.max(1, probabilities.length)
          const starts =
            parts.length === 1 ? [0, frames] : Array.from(new Uint32Array(api.memory.buffer, data[14], data[15] + 1))
          if (
            !joints.every(Number.isFinite) ||
            !rotations.every(Number.isFinite) ||
            !Number.isFinite(confidence) ||
            starts.length !== parts.length + 1 ||
            starts[0] !== 0 ||
            starts.at(-1) !== frames ||
            starts.some((f, i) => i > 0 && f <= starts[i - 1])
          )
            throw new Error('Invalid joint positions.')
          const waves: Performance['waves'] = parts.map((part, i) => {
            const arms = goals[i].arms
            if (!arms) return waveHand(part, joints, starts[i], starts[i + 1])
            const hands = new Set(arms.filter((c) => c.action === 'wave').map((c) => c.side))
            return hands.size === 2 ? 'both' : hands.has('left') ? 'left' : hands.has('right') ? 'right' : 'none'
          })
          return { frames, fps, joints, rotations, contacts, confidence, starts, waves, goals, acting: parts.map((part,i)=>direct(part,starts[i]/fps,starts[i+1]/fps)) }
        } finally {
          api.sm_unload_motion(motion)
        }
      }
      const total = precise ? 3 : 1
      let best: Performance | undefined
      let bestScore = -Infinity
      for (let i = 0; i < total; i++) {
        progress?.(i + 1, total)
        const candidate = generate(i)
        const score = matchMotion(parts, candidate)
        if (!best || score > bestScore) {
          best = candidate
          bestScore = score
        }
      }
      return best!
    } finally {
      for (const input of strings) api.free(input)
      api.free(blocks)
    }
  }
}

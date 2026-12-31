import { bodyCue, gestureSide, motionQuality } from './acting'

export type Take = {
  words: string[]
  starts: number[]
  frames: number
  joints: Float32Array
  rotation: Float32Array
  contacts: Uint8Array
  seed: number
}

// SprongMotion 1.1 standalone wasm32 interface. The runtime and weights
// are loaded from the local distribution, never from a prompt or a card.
interface Engine extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  _initialize(): void
  malloc(size: number): number
  free(p: number): void
  sm_load_model_from_memory(model: number, p: number, n: number): void
  sm_is_model_valid(model: number): number
  sm_is_motion_valid(out: number): number
  sm_default_options(options: number, model: number): void
  sm_generate_motion_ex(out: number, model: number, prompt: number, controls: number): void
  sm_generate_timeline(
    out: number,
    model: number,
    blocks: number,
    count: number,
    controls: number,
  ): void
  sm_unload_motion(out: number): void
}

export function splitPrompt(prompt: string, seconds: number) {
  if (
    !prompt.trim() ||
    prompt.length > 240 ||
    prompt.includes('\0') ||
    !Number.isInteger(seconds) ||
    seconds < 2 ||
    seconds > 10
  )
    throw Error('Use 2–10 seconds and a short motion prompt.')
  const lines = prompt
    .trim()
    .split(/\s*(?:[,.;]?\s*\b(?:and then|then|after that|followed by|finally)\b,?|;)\s*/i)
    .filter(Boolean)
  if (!lines.length || lines.length > 4 || lines.length > seconds)
    throw Error('Use up to four actions and allow at least a second for each.')
  const words: string[] = [],
    lengths: number[] = []
  for (const line of lines) {
    const [duration, duplicate] = line.matchAll(
      /\b(?:for|over|in)\s+([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:seconds?|secs?|s)\b/gi,
    )
    const ticks = duration ? Number(duration[1]) * 10 : -1
    if (duplicate || (duration && (!Number.isInteger(ticks) || ticks < 10 || ticks > 100)))
      throw Error('Give each action one duration in tenths of a second, from 1 to 10 seconds.')
    const text = line
      .replace(duration?.[0] ?? '', '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[,;.]$/, '')
      .trim()
    if (!text) throw Error('Describe each action.')
    words.push(text)
    lengths.push(ticks)
  }
  const remaining = lengths.filter((x) => x < 0).length
  const ticks = seconds * 10 - lengths.reduce((a, b) => a + Math.max(b, 0), 0)
  let n = 0
  const durations = lengths.map((x) =>
    x >= 0 ? x : Math.round(((n + 1) * ticks) / remaining) - Math.round((n++ * ticks) / remaining),
  )
  if (durations.some((x) => x < 10) || durations.reduce((a, b) => a + b, 0) > 100)
    throw Error('Allow 1–10 seconds per action and up to 10 seconds in total.')
  return { words, durations }
}

// Reward evidence of the requested action independently of smoothness.
export function resemblance(take: Take) {
  const { words, starts, joints } = take
  let total = 0
  for (const [index, word] of words.entries()) {
    let h = 0,
      l = 0,
      r = 0,
      low = 1.2,
      high = 0
    const begin = starts[index],
      end = starts[index + 1]
    for (let i = begin; i < end; i++) {
      const b = i * 66
      const y = joints[b + 1]
      low = Math.min(y, low)
      high = Math.max(y, high)
      l = Math.max(l, joints[b + 61] - y)
      r = Math.max(r, joints[b + 64] - y)
      h = Math.max(h, Math.min(joints[b + 22], joints[b + 25]))
    }
    const dx = joints[(end - 1) * 66] - joints[begin * 66],
      dz = joints[(end - 1) * 66 + 2] - joints[begin * 66 + 2]
    const d = Math.hypot(dx, dz)
    const t = word.toLowerCase()
    if (/walk|step|run|jog/.test(t) && !/in place/.test(t)) {
      let alignment = 1
      const travel = t.match(
        /\b(?:walk\w*|step\w*|run\w*|jog\w*)\s+(?:(?:to|the|your|his|her|their|slowly|quickly|straight)\s+)*(forward\w*|ahead|back\w*|left|right)\b/,
      )?.[1]
      if (travel && d > 0) {
        // The next action can start after a turn. Recover its own forward
        // direction from the root quaternion rather than assuming world +Z.
        const q = take.rotation.subarray(begin * 88, begin * 88 + 4)
        const x = 2 * (q[0] * q[2] + q[1] * q[3]),
          z = 1 - 2 * (q[0] * q[0] + q[1] * q[1])
        const dot = travel === 'left' || travel === 'right' ? dx * z - dz * x : dx * x + dz * z
        const signed = travel === 'right' || travel.startsWith('back') ? -dot : dot
        // Allow normal pelvic yaw through a stride (about 18 degrees).
        alignment = Math.max(
          0,
          Math.min(1, signed / (0.95 * d * Math.max(0.001, Math.hypot(x, z)))),
        )
      }
      total += Math.min(1, d / ((end - begin) * 0.032)) * alignment
    }
    if (/stand still|in place|stationary/.test(t)) total += Math.max(0, 1 - d * 3)
    if (/jump|hop/.test(t)) total += Math.min(1, h * 3)
    if (/squat|crouch|kneel|sit/.test(t)) total += Math.min(1, (high - low) * 2.25)
    if (/waving|wave|reach|rais/.test(t)) {
      const side = gestureSide(t)
      const height =
        side === 'both'
          ? Math.min(l, r)
          : side === 'left'
            ? l
            : side === 'right'
              ? r
              : Math.max(l, r)
      total += Math.min(1, 1.54 * height)
    }
  }
  return total / words.length + 0.37 * motionQuality(joints, take.contacts)
}

export async function localGenerator(runtime: ArrayBuffer, model: Uint8Array) {
  const stub = () => 0
  const { instance } = await WebAssembly.instantiate(runtime, {
    env: { emscripten_notify_memory_growth: stub },
    wasi_snapshot_preview1: { fd_write: stub, fd_seek: stub, fd_read: stub, fd_close: stub },
  })
  const vm = instance.exports as Engine
  vm._initialize()
  function alloc(length: number) {
    const p = vm.malloc(length)
    if (!p) throw Error('Insufficient memory to start motion generation.')
    return p
  }
  const data = alloc(model.byteLength),
    net = alloc(52)
  new Uint8Array(vm.memory.buffer, data, model.length).set(model)
  vm.sm_load_model_from_memory(net, data, model.length)
  vm.free(data)
  if (!vm.sm_is_model_valid(net)) throw Error('Motion pack could not be loaded.')
  const options = alloc(68),
    out = alloc(68),
    text = alloc(4096),
    segments = alloc(80)
  return (prompt: string, seconds: number, seed: number, progress?: (i: number) => void) => {
    if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)
      throw Error('Use an integer seed between 0 and 2147483647.')
    const { words, durations } = splitPrompt(prompt, seconds)
    const ticks = durations.reduce((a, b) => a + b, 0)
    let winner: Take | undefined,
      max = -Infinity
    for (let pass = 0; pass < 3; pass++) {
      progress?.(pass + 1)
      const current = (seed + 7919 * pass) & 0x7fffffff
      vm.sm_default_options(options, net)
      const memory = vm.memory.buffer,
        params = new DataView(memory, options, 68)
      params.setFloat32(0, ticks / 10, true)
      params.setInt32(4, current, true)
      if (pass > 0) {
        params.setInt32(8, 16 + pass * 2, true)
        params.setFloat32(16, pass === 1 ? 3.6 : 4.1, true)
        params.setFloat32(24, pass === 1 ? 0.92 : 0.84, true)
      }
      words.forEach((word, i) => {
        const ptr = text + 1024 * i
        const sentence = bodyCue(word).replace(/^a (person|man|woman) /i, '')
        const encoded = new TextEncoder().encode(
          (pass === 1 ? 'A person is moving naturally, ' : '') + sentence + '\0',
        )
        new Uint8Array(memory, ptr, 1024).set(encoded)
        const block = new DataView(memory, segments + i * 20, 20)
        block.setInt32(0, ptr, true)
        block.setInt32(4, 0, true)
        block.setFloat32(8, durations[i] / 10, true)
        block.setUint32(12, current + i, true)
        block.setInt32(16, 0, true)
      })
      if (words.length === 1) vm.sm_generate_motion_ex(out, net, text, options)
      else vm.sm_generate_timeline(out, net, segments, words.length, options)
      if (!vm.sm_is_motion_valid(out)) continue
      try {
        const buffer = vm.memory.buffer
        const fields = new Uint32Array(buffer, out, 17)
        const frames = fields[0]
        if (frames !== 2 * ticks || fields[1] !== 20 || !fields[8]) continue
        const starts =
          words.length === 1
            ? [0, frames]
            : Array.from(new Uint32Array(buffer, fields[14], words.length + 1))
        if (
          starts[0] !== 0 ||
          starts.at(-1) !== frames ||
          starts.some((f, i) => i > 0 && f <= starts[i - 1])
        )
          continue
        const take: Take = {
          frames,
          words,
          starts,
          seed: current,
          joints: new Float32Array(buffer, fields[3], 66 * frames).slice(),
          rotation: new Float32Array(buffer, fields[4], 88 * frames).slice(),
          contacts: new Uint8Array(buffer, fields[8], 4 * frames).slice(),
        }
        if (!take.joints.every(Number.isFinite) || !take.rotation.every(Number.isFinite)) continue
        const score = resemblance(take)
        if (score > max) {
          max = score
          winner = take
        }
      } finally {
        vm.sm_unload_motion(out)
      }
    }
    if (!winner) throw Error('Could not generate this movement.')
    return winner
  }
}

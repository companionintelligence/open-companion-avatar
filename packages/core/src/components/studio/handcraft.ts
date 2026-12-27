import { Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3, type Object3D } from 'three'

// Handcraft reference hands, https://github.com/kevintngo/handcraft/blob/main/library/bindings.json.
// The user supplies a finger-layer GLB or hands.glb. Only inspect its local
// rotation curves. Nothing in the file is loaded as a scene or fetched by URI.
export const maxHandBytes = 16 * 1024 * 1024
const digits = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']
type Curve = { bind: Quaternion; values: Float32Array }
export type HandClip = {
  name: string
  side: 'Left' | 'Right'
  duration: number
  times: Float32Array
  curves: Curve[]
}
type Bank = {
  asset: { version: string }
  buffers: { byteLength: number; uri?: string }[]
  images?: { uri?: string }[]
  nodes: { name: string; rotation?: number[]; matrix?: number[] }[]
  bufferViews: { buffer: number; byteLength: number; byteOffset?: number; byteStride?: number }[]
  accessors: {
    bufferView: number
    componentType: number
    type: string
    byteOffset?: number
    count: number
    sparse?: unknown
  }[]
  animations: {
    name: string
    samplers: { input: number; output: number; interpolation?: string }[]
    channels: { sampler: number; target: { path: string; node: number } }[]
  }[]
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('Invalid Handcraft finger data.')
}

const index = (n: number) => Number.isSafeInteger(n) && n >= 0
function readBank(buffer: ArrayBuffer): HandClip[] {
  const bytes = new DataView(buffer)
  const word = (offset: number) => bytes.getUint32(offset, true)
  check(buffer.byteLength >= 28 && word(0) === 0x46546c67 && word(4) === 2 && word(8) === buffer.byteLength)
  const length = word(12)
  const base = 28 + length
  check(length <= 2 * 1024 * 1024 && length % 4 === 0 && base <= buffer.byteLength && word(16) === 0x4e4f534a)
  check(word(base - 4) === 0x004e4942 && word(base - 8) === buffer.byteLength - base)
  const json = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 20, length))
  const bank: Bank = JSON.parse(json)
  check(bank.asset.version === '2.0' && Array.isArray(bank.buffers) && bank.buffers.length === 1)
  const bin = bank.buffers[0]
  check(bin.uri === undefined && !bank.images?.some((image) => image.uri !== undefined))
  check(index(bin.byteLength) && bin.byteLength <= buffer.byteLength - base)
  check(Array.isArray(bank.nodes) && Array.isArray(bank.accessors) && Array.isArray(bank.bufferViews))
  check(Array.isArray(bank.animations) && bank.animations.length <= 256)

  // A clip shares one tightly packed clock across its fifteen joints.
  function floats(id: number, width: 1 | 4) {
    check(index(id))
    const a = bank.accessors[id]
    check(index(a.bufferView) && !a.sparse && a.componentType === 5126 && a.type === (width === 1 ? 'SCALAR' : 'VEC4'))
    check(index(a.count) && a.count >= 2 && a.count <= 3600)
    const v = bank.bufferViews[a.bufferView]
    const start = v.byteOffset ?? 0
    const offset = a.byteOffset ?? 0
    check(v.buffer === 0 && (v.byteStride === undefined || v.byteStride === width * 4))
    check(index(start) && index(v.byteLength) && start + v.byteLength <= bin.byteLength)
    check(index(offset) && offset + a.count * width * 4 <= v.byteLength)
    return new Float32Array(buffer, base + start + offset, a.count * width)
  }

  const clips: HandClip[] = []
  const names = new Set<string>()
  let frames = 0
  for (const animation of bank.animations) {
    const { name, channels, samplers } = animation
    check(typeof name === 'string' && name.length <= 80 && !names.has(name))
    names.add(name)
    if (name.endsWith('_wrist') && !name.endsWith('_with_wrist')) continue
    const match = /^\w+_([lr])(?:_with_wrist)?$/.exec(name)
    check(match && Array.isArray(channels) && Array.isArray(samplers))
    check(channels.length === 15 || channels.length === 16)
    const side = match[1]
    const mapped = new Map<string, Curve>()
    let clock: number | undefined
    let times: Float32Array | undefined
    for (const { sampler, target } of channels) {
      check(index(sampler) && index(target.node) && target.path === 'rotation')
      const node = bank.nodes[target.node]
      if (node.name === 'hand_' + side && channels.length === 16) continue
      const s = samplers[sampler]
      check(s.interpolation === undefined || s.interpolation === 'LINEAR')
      if (!times) {
        clock = s.input
        times = floats(clock, 1)
        frames += times.length
        check(frames <= 65536 && times[0] === 0 && times[times.length - 1] <= 60)
        check(times.every((t, i, keys) => !i || t > keys[i - 1]))
      }
      check(s.input === clock && !node.matrix && !mapped.has(node.name))
      const rotation = node.rotation ?? [0, 0, 0, 1]
      check(Array.isArray(rotation) && rotation.length === 4 && rotation.every(Number.isFinite))
      const bind = new Quaternion().fromArray(rotation)
      check(Math.abs(bind.lengthSq() - 1) < 0.001)
      const values = floats(s.output, 4)
      check(values.length === times.length * 4)
      const q = new Quaternion()
      for (let i = 0; i < values.length; i += 4) check(Math.abs(q.fromArray(values, i).lengthSq() - 1) < 0.001)
      mapped.set(node.name, { bind: bind.normalize(), values })
    }
    check(times && mapped.size === 15)
    const curves = digits.flatMap((digit) =>
      [1, 2, 3].map((n) => {
        const curve = mapped.get(digit.toLowerCase() + '_0' + n + '_' + side)
        check(curve)
        return curve
      })
    )
    clips.push({ name, side: side === 'l' ? 'Left' : 'Right', times, duration: times[times.length - 1], curves })
  }
  check(clips.length)
  return clips
}

export function handcraftClips(buffer: ArrayBuffer): HandClip[] {
  if (buffer.byteLength > maxHandBytes) throw new Error('Choose a Handcraft GLB up to 16 MB.')
  try {
    return readBank(buffer)
  } catch {
    throw new Error('Choose hands.glb or export a Finger layer GLB from Handcraft with Reference hands.')
  }
}

// The canonical +X axis points along a digit and +Y points towards the
// thumb. Build a proper rotation for each palm. Right-hand flexion is
// already mirrored in the source, so no negative scale or swapped fingers.
export function handcraftTracks(clip: HandClip, hand: Object3D, duration: number): QuaternionKeyframeTrack[] {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Choose a positive motion duration.')
  if (hand.name !== clip.side + 'Hand') throw new Error('Select the matching hand for this clip.')
  const joints = digits.map((digit) => {
    let parent = hand
    return [1, 2, 3].map((n) => {
      const joint = parent.children.find((bone) => bone.name === hand.name + digit + n)
      if (!joint) throw new Error('The avatar needs three articulated joints on every finger.')
      parent = joint
      return joint
    })
  })
  const forward = joints[1][0].position.clone().add(joints[2][0].position).normalize()
  const across = joints[0][0].position.clone().sub(joints[3][0].position).normalize()
  const normal = new Vector3().crossVectors(forward, across)
  if (!(normal.lengthSq() > 0.01)) throw new Error('Cannot determine the avatar’s palm orientation.')
  normal.normalize()
  across.crossVectors(normal, forward)
  const palm = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(forward, across, normal))
  const times = Float32Array.from(clip.times, (time) => (time / clip.duration) * duration)
  const along = new Vector3(1, 0, 0)
  const tracks: QuaternionKeyframeTrack[] = []
  for (const [finger, chain] of joints.entries()) {
    let parent = palm
    for (const [n, joint] of chain.entries()) {
      const curve = clip.curves[finger * 3 + n]
      // Express this bone's frame in the reference frame. Preserve bind roll
      // but remove pre-existing curl so it isn't added to the recorded curl.
      const basis = parent.clone().multiply(curve.bind).invert().multiply(joint.quaternion)
      const child = joint.children.find((bone) => bone.name === hand.name + digits[finger] + (n + 2))
      const axis = child ? child.position.clone().normalize() : new Vector3(0, 1, 0)
      if (!(axis.lengthSq() > 0.99)) throw new Error('A finger joint has zero length.')
      basis.premultiply(new Quaternion().setFromUnitVectors(axis.applyQuaternion(basis), along)).normalize()
      const values = new Float32Array(curve.values.length)
      const q = new Quaternion()
      const previous = new Quaternion()
      for (let i = 0; i < values.length; i += 4) {
        q.fromArray(curve.values, i).premultiply(parent).multiply(basis).normalize()
        if (i && previous.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
        q.toArray(values, i)
        previous.copy(q)
      }
      tracks.push(new QuaternionKeyframeTrack(joint.name + '.quaternion', times, values))
      parent = basis.invert()
    }
  }
  return tracks
}

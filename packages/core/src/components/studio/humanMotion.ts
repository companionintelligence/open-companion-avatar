import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Performance } from './motionInference'

const maxFrames = 600
const maxHeader = 4096
const points = 22
const stride = points * 3
const vectorWidth = 263
export const maxMotionBytes = 12 + maxHeader + maxFrames * vectorWidth * 8

// Read only NumPy's three primitive header fields, in any order. In particular,
// MDM's full results.npy is a Python object container, not a numeric take.
function layout(view: DataView) {
  const invalid = 'Choose a numeric .npy motion file with 22 joints.'
  if (view.byteLength < 12 || view.getUint32(0) !== 0x934e554d || view.getUint16(4) !== 0x5059)
    throw new Error(invalid)
  const major = view.getUint8(6)
  if (major < 1 || major > 3 || view.getUint8(7) !== 0)
    throw new Error('Unsupported NumPy format version.')
  const prefix = major === 1 ? 10 : 12
  const length = major === 1 ? view.getUint16(8, true) : view.getUint32(8, true)
  const start = prefix + length
  if (
    length < 1 ||
    length > maxHeader ||
    start > view.byteLength ||
    view.getUint8(start - 1) !== 10
  )
    throw new Error(invalid)
  const header = new TextDecoder().decode(new Uint8Array(view.buffer, prefix, length)).trim()
  if (!header.startsWith('{') || !header.endsWith('}')) throw new Error(invalid)
  const fields = new Map<string, string>()
  let rest = header.slice(1, -1).trim()
  while (rest) {
    const next =
      /^(['"])(descr|shape|fortran_order)\1\s*:\s*('[^']*'|"[^"]*"|\([^)]*\)|True|False)\s*(?:,|$)/.exec(
        rest,
      )
    if (!next || fields.has(next[2])) throw new Error(invalid)
    fields.set(next[2], next[3])
    rest = rest.slice(next[0].length).trim()
  }
  const type = /^['"]([<>])f([48])['"]$/.exec(fields.get('descr') ?? '')
  if (!type)
    throw new Error(
      'Export one numeric float32 or float64 take. Object arrays and pickles are unsupported.',
    )
  if (fields.get('fortran_order') !== 'False')
    throw new Error('Save the take as a C-order NumPy array.')
  const dims = /^\(\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d+)\s*)?,?\s*\)$/.exec(fields.get('shape') ?? '')
  const shapeError =
    'Use (frames, 22, 3) or (22, 3, frames) positions, or (frames, 263) HumanML3D vectors.'
  if (!dims) throw new Error(shapeError)
  const [a, b, c] = dims.slice(1).map(Number)
  const vectors = dims[3] === undefined && b === vectorWidth
  const mdm = dims[3] !== undefined && a === points && b === 3
  if (!vectors && !mdm && (b !== points || c !== 3)) throw new Error(shapeError)
  const frames = mdm ? c : a
  if (frames < 2 || frames > maxFrames) throw new Error('Use 2–600 frames sampled at 20 Hz.')
  const size = Number(type[2])
  if (start + frames * (vectors ? vectorWidth : stride) * size !== view.byteLength)
    throw new Error('The motion length does not match its header.')
  return { start, frames, size, little: type[1] === '<', mdm, vectors }
}

const parents = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19]
const feet = [7, 10, 8, 11] // left ankle and toe, right ankle and toe
const spine = [0, 3, 6, 9]

// HumanML3D's unnormalized new_joint_vecs rotation-invariant coordinates.
// Reference format: EricGuo5513/HumanML3D, motion_representation.ipynb.
function recoverPositions(frames: number, read: (i: number) => number) {
  const xyz = new Float32Array(frames * stride)
  let x = 0,
    z = 0,
    heading = 0
  for (let f = 0; f < frames; f++) {
    const start = f * vectorWidth
    // Reject corrupt numbers even in the auxiliary rotation, velocity and
    // contact channels. Studio derives its own support intervals from XYZ.
    for (let k = 0; k < vectorWidth; k++) {
      const value = read(start + k)
      if (!Number.isFinite(value) || Math.abs(value) > 500)
        throw new Error('Check the HumanML3D values. Use unnormalized new_joint_vecs.')
    }
    if (Math.abs(read(start)) > Math.PI / 2 + 1e-6)
      throw new Error('Check the turn angles. Use unnormalized HumanML3D new_joint_vecs.')
    // The first three columns describe travel to the NEXT pose in its
    // local frame. The yaw is a quaternion half-angle in world-to-local
    // convention, so invert it before placing the new pose in the scene.
    const prev = start - vectorWidth
    if (f) heading -= 2 * read(prev)
    const cos = Math.cos(heading),
      sin = Math.sin(heading)
    if (f) {
      const dx = read(prev + 1),
        dz = read(prev + 2)
      x += cos * dx + sin * dz
      z += cos * dz - sin * dx
    }
    const offset = f * stride
    xyz[offset] = x
    xyz[offset + 1] = read(start + 3)
    xyz[offset + 2] = z
    for (let j = 3; j < stride; j += 3) {
      const i = start + 1 + j
      const u = read(i),
        v = read(i + 2)
      xyz[offset + j] = x + cos * u + sin * v
      xyz[offset + j + 1] = read(i + 1) // already measured from the floor
      xyz[offset + j + 2] = z + cos * v - sin * u
    }
  }
  return xyz
}

/** Convert one HumanML3D or trimmed MDM sample to the Studio pose timeline. */
export function humanMotion(buffer: ArrayBuffer): Performance {
  if (buffer.byteLength > maxMotionBytes)
    throw new Error('Choose one 20 Hz take lasting up to 30 seconds.')
  const view = new DataView(buffer)
  const { start, frames, size, little, mdm, vectors } = layout(view)
  const read = (i: number) =>
    size === 4
      ? view.getFloat32(start + i * size, little)
      : view.getFloat64(start + i * size, little)
  if (vectors) return jointMotion(recoverPositions(frames, read), 'HumanML3D')
  const joints = new Float32Array(frames * stride)
  for (let f = 0; f < frames; f++)
    for (let i = 0; i < stride; i++)
      joints[f * stride + i] = read(mdm ? i * frames + f : f * stride + i)
  return jointMotion(joints, mdm ? 'MDM' : 'HumanML3D')
}

// Video tracking and numeric takes share one validated Y-up timeline.
export function jointMotion(
  joints: Float32Array,
  source: 'Video' | 'HumanML3D' | 'MDM',
): Performance {
  const frames = joints.length / stride
  if (!Number.isInteger(frames) || frames < 2 || frames > maxFrames)
    throw new Error('Choose a complete 20 Hz take.')
  const rotations = new Float32Array(frames * points * 4)
  const contacts = new Uint8Array(frames * 4)
  const pose = Array.from({ length: points }, () => new Vector3())
  const previous = new Vector3()
  const pelvis = new Vector3(),
    shoulders = new Vector3()
  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3()
  const basis = new Matrix4()
  const parent = new Quaternion(),
    world = new Quaternion(),
    local = new Quaternion(),
    last = new Quaternion()
  const invalid = 'Check the joint order and scale. Use unpadded, Y-up positions in metres.'
  for (let f = 0; f < frames; f++) {
    const offset = f * stride
    for (let i = 0; i < stride; i++) {
      const value = joints[offset + i]
      if (!Number.isFinite(value) || Math.abs(value) > 500) throw new Error(invalid)
    }
    for (let i = 0; i < points; i++) {
      const joint = pose[i].fromArray(joints, offset + i * 3)
      const length = i ? joint.distanceTo(pose[parents[i]]) : 0
      if (i && (length < 0.005 || length > 1)) throw new Error(invalid)
      if (
        f &&
        joint.distanceTo(previous.fromArray(joints, offset - stride + i * 3)) > (i ? 1.5 : 0.9)
      )
        throw new Error(
          'The take contains a jump between frames. Check the sampling rate and remove padding.',
        )
      rotations[(f * points + i) * 4 + 3] = 1
    }
    if (pose[0].y < -0.3 || pose[0].y > 4) throw new Error(invalid)
    for (const side of [0, 1]) {
      const knee = pose[4 + side]
      const leg = knee.distanceTo(pose[1 + side]) + knee.distanceTo(pose[7 + side])
      if (leg < 0.4 || leg > 1.5) throw new Error(invalid)
    }

    // Limb directions and feet come directly from XYZ in retarget(). For the
    // torso use the measured spine segments and share the waist-to-shoulder
    // twist across them. Convert each world basis to its parent's local frame.
    pelvis.subVectors(pose[1], pose[2])
    shoulders.subVectors(pose[16], pose[17])
    if (pelvis.length() < 0.04 || shoulders.length() < 0.1) throw new Error(invalid)
    pelvis.normalize()
    shoulders.normalize()
    parent.identity()
    for (const i of spine) {
      x.lerpVectors(pelvis, shoulders, i / 9)
      y.subVectors(pose[i + 3], pose[i]).normalize()
      z.crossVectors(x, y)
      if (z.lengthSq() < 1e-4) throw new Error(invalid)
      z.normalize()
      x.crossVectors(y, z)
      world.setFromRotationMatrix(basis.makeBasis(x, y, z))
      local.copy(parent).invert().multiply(world).normalize()
      const at = (f * points + i) * 4
      if (f && local.dot(last.fromArray(rotations, at - points * 4)) < 0)
        local.set(-local.x, -local.y, -local.z, -local.w)
      local.toArray(rotations, at)
      parent.copy(world)
    }

    // Mark both ends of a slow, near-floor interval. A low foot in a swing
    // and a stationary foot above the ground must remain free to move.
    if (f)
      feet.forEach((i, k) => {
        previous.fromArray(joints, offset - stride + 3 * i)
        const limit = k % 2 ? 0.06 : 0.125
        if (Math.max(pose[i].y, previous.y) <= limit && previous.distanceTo(pose[i]) < 0.012) {
          contacts[4 * f + k] = 1
          contacts[4 * (f - 1) + k] = 1
        }
      })
  }
  // No generated gestures, timing constraints or model confidence apply.
  return {
    source,
    frames,
    fps: 20,
    joints,
    rotations,
    contacts,
    confidence: 0,
    starts: [0, frames],
    waves: ['none'],
    goals: [{}],
  }
}

import { Vector3 } from 'three'

// Synthetic, asymmetric pose in metres. The left hand lifts through the take.
export function pose(t = 0) {
  const xyz = [
    [0, 0.94, 0],
    [0.09, 0.91, 0],
    [-0.09, 0.91, 0],
    [0, 1.03, 0],
    [0.12, 0.5, 0.025],
    [-0.12, 0.5, 0.025],
    [0, 1.17, 0],
    [0.13, 0.08, 0],
    [-0.13, 0.08, 0],
    [0, 1.31, 0],
    [0.14, 0.02, 0.15],
    [-0.14, 0.02, 0.15],
    [0, 1.49, 0],
    [0.07, 1.4, 0],
    [-0.07, 1.4, 0],
    [0, 1.61, 0.06],
    [0.18, 1.43, 0],
    [-0.18, 1.43, 0],
    [0.24, 1.17, 0.06],
    [-0.24, 1.17, 0.06],
    [0.25, 1.17 - 0.25 * Math.cos(t * Math.PI), 0.06 + 0.25 * Math.sin(t * Math.PI)],
    [-0.25, 0.92, 0.06]
  ]
  return xyz.map((v) => new Vector3().fromArray(v))
}

export function npy(poses: Vector3[][], mdm = false, dtype = '<f4', version = 1, override?: string) {
  const n = poses.length
  const dims = mdm ? [22, 3, n] : [n, 22, 3]
  const header = override ?? "{'descr': '" + dtype + "', 'fortran_order': False, 'shape': (" + dims.join(', ') + '), }'
  const prefix = version === 1 ? 10 : 12
  const bytes = dtype.endsWith('8') ? 8 : 4
  const data = new ArrayBuffer(128 + 66 * n * bytes)
  const view = new DataView(data)
  new Uint8Array(data).set([147, 78, 85, 77, 80, 89, version, 0, 128 - prefix])
  new Uint8Array(data).set(new TextEncoder().encode(header.padEnd(127 - prefix) + '\n'), prefix)
  for (const [f, pose] of poses.entries()) {
    pose
      .flatMap((joint) => joint.toArray())
      .forEach((x, i) => {
        const offset = 128 + (mdm ? i * n + f : f * 66 + i) * bytes
        if (bytes === 4) view.setFloat32(offset, x, dtype.startsWith('<'))
        else view.setFloat64(offset, x, dtype.startsWith('<'))
      })
  }
  return data
}

// Independent, local-space HumanML3D samples with an identity 6D rotation
// per joint. These do not use any motion recordings or learned weights.
export function features(t: number, yaw = 0, x = 0, z = 0) {
  const joints = pose(t)
  const values = [yaw, x, z, joints[0].y, ...joints.slice(1).flatMap((j) => j.toArray())]
  for (let i = 1; i < joints.length; i++) values.push(1, 0, 0, 0, 1, 0)
  values.push(...Array(66).fill(0), 1, 1, 1, 1)
  return values
}

export function packed(rows: number[][], dtype = '<f4', shape = rows.length + ', 263') {
  const header = "{'descr': '" + dtype + "', 'fortran_order': False, 'shape': (" + shape + '), }'
  const prefix = npy([], false, dtype, 1, header)
  const values = rows.flat()
  const step = dtype.endsWith('4') ? 4 : 8
  const buffer = new ArrayBuffer(prefix.byteLength + step * values.length)
  new Uint8Array(buffer).set(new Uint8Array(prefix))
  const view = new DataView(buffer)
  values.forEach((v, i) => {
    if (step === 4) view.setFloat32(prefix.byteLength + i * step, v, dtype[0] === '<')
    else view.setFloat64(prefix.byteLength + i * step, v, dtype[0] === '<')
  })
  return buffer
}

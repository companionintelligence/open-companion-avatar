import { Bone, Matrix4, Object3D, Vector3 } from 'three'

/** Project in metres. Never normalize in place if already clear. */
export function clearSurface(p: Vector3, center: Vector3, radius: Vector3) {
  const dx = (p.x - center.x) / radius.x
  const dy = (p.y - center.y) / radius.y
  const dz = (p.z - center.z) / radius.z
  const r = Math.hypot(dx, dy, dz)
  if (r >= 1) return
  if (r < 1e-7) p.copy(center).y += radius.y
  else
    p.sub(center)
      .multiplyScalar(1 / r)
      .add(center)
}

export function swingHair(hair: Object3D, anchor: Object3D, body: Object3D) {
  const locks: { joint: Bone; rest: Vector3; bend: number; velocity: Vector3 }[] = []
  hair.traverse((joint) => {
    if (!(joint instanceof Bone)) return
    const part = /^(swing|bang)_\d+_(\d+)$/.exec(joint.name)
    if (!part || part[2] === '0') return
    const rest = joint.position.clone()
    joint.userData.portraitRest = rest
    locks.push({
      joint,
      rest,
      bend: part[1] === 'bang' ? 0.06 : Math.min(1, Number(part[2]) / 5),
      velocity: new Vector3()
    })
  })
  const shoulders = ['L', 'R']
    .map(
      (side) =>
        body.getObjectByName('Bip01_' + side + '_UpperArm') ??
        body.getObjectByName(side === 'L' ? 'LeftArm' : 'RightArm')
    )
    .filter((b): b is Object3D => !!b)
    .map((b) => ({ b, p: new Vector3() }))
  const head = new Vector3(0, 0.025, -0.022),
    scalp = new Vector3(0.08, 0.107, 0.091)
  const neck = new Vector3(0, -0.088, -0.04),
    collar = new Vector3(0.057, 0.094, 0.058)
  const jacket = new Vector3(0.084, 0.072, 0.108)
  const previous = new Matrix4(),
    inverse = new Matrix4(),
    travel = new Matrix4()
  const temp = new Vector3(),
    accel = new Vector3()
  let ready = false,
    time = 0
  anchor.add(hair)
  return {
    frame(dt: number, reduced: boolean, breeze: boolean) {
      anchor.updateWorldMatrix(true, false)
      inverse.copy(anchor.matrixWorld).invert()
      travel.multiplyMatrices(inverse, previous)
      previous.copy(anchor.matrixWorld)
      const reset = !ready || reduced || dt > 0.18 || !Number.isFinite(dt)
      ready = true
      const seconds = reset ? 0 : Math.max(0, Math.min(dt, 0.08))
      const steps = Math.ceil(seconds * 120)
      time += seconds
      for (const { b, p } of shoulders) {
        b.getWorldPosition(p).applyMatrix4(inverse)
        p.x *= 0.85
      }
      for (const { joint, rest, bend, velocity } of locks) {
        const p = joint.position
        if (reset) {
          p.copy(rest)
          velocity.setScalar(0)
        } else {
          temp.copy(p).applyMatrix4(travel).sub(p).clampLength(0, 0.025)
          p.addScaledVector(temp, bend * 0.56)
        }
        const k = 295 - 190 * bend
        const drag = 1.36 * Math.sqrt(k)
        for (let i = 0; i < steps; i++) {
          const step = seconds / steps
          accel.subVectors(rest, p).multiplyScalar(k).addScaledVector(velocity, -drag)
          if (breeze) accel.x += Math.sin(time * 2.7 + rest.y * 6) * bend * 1.2
          velocity.addScaledVector(accel, step)
          p.addScaledVector(velocity, step)
        }
        p.sub(rest)
          .clampLength(0, 0.043 * bend)
          .add(rest)
        // Keep the source fringe in place. The longer chains must clear both
        // the moving skull and the jacket, even with motion disabled.
        if (bend >= 0.2) {
          clearSurface(p, head, scalp)
          clearSurface(p, neck, collar)
          for (const { p: center } of shoulders) clearSurface(p, center, jacket)
        }
      }
    },
    dispose() {
      hair.removeFromParent()
      for (const { joint, rest } of locks) {
        joint.position.copy(rest)
        delete joint.userData.portraitRest
      }
    }
  }
}

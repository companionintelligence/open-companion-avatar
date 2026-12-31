import { BodyMotion, Shape, readRig, type BodyClips } from '@ci-avatar/engine'
import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three'
import { freeModel } from '../scene/avatar/modelMemory'

/** The stage's reach solver, with two fixed targets. Only actual palm contact lights a pad. */
export function touchPads(root: Object3D, clips: BodyClips) {
  const rig = readRig(root)
  if (!rig) throw new Error('Missing preview skeleton.')
  const motion = new BodyMotion(rig, clips, new Shape(rig, root))
  const props = new Group()
  const pads = [-1, 1].map((sign) => {
    const goal = new Vector3(sign * 0.28, 0.98, 0.4)
    const pad = new Mesh(
      new CylinderGeometry(0.105, 0.11, 0.055, 32),
      new MeshStandardMaterial({
        color: sign > 0 ? 0xffb974 : 0x72ddcd,
        emissive: 0x000000
      })
    )
    pad.position.copy(goal)
    pad.position.y -= 0.0275
    const stand = new Mesh(new CylinderGeometry(0.026, 0.048, 0.94, 24), new MeshStandardMaterial({ color: 0x284654 }))
    stand.position.set(goal.x, 0.47, goal.z)
    props.add(pad, stand)
    return { goal, pad }
  })
  let time = 0
  return {
    props,
    restore: () => motion.restore(),
    update(dt: number) {
      time = (time + dt) % 4.8
      const target = pads[time < 2.4 ? 0 : 1]
      motion.update(dt, {
        place: { x: 0, z: 0, yaw: 0 },
        posture: 'stand',
        progress: 0,
        seat: 0.48,
        size: 1,
        gesture: 0,
        touch: time % 2.4 < 1.4 ? target.goal : undefined
      })
      const palm = motion.palm(motion.graspingHand)
      const hit = palm.distanceTo(target.goal) < 0.075
      for (const item of pads) item.pad.material.emissive.setHex(item === target && hit ? 0xc0fff3 : 0)
      return hit ? motion.graspingHand : undefined
    },
    dispose() {
      motion.restore()
      props.removeFromParent()
      freeModel(props)
    }
  }
}

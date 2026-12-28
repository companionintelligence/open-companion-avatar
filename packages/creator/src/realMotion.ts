import {
  type Bone,
  type BufferGeometry,
  type Skeleton,
  Mesh,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three'
import type { Pose, Expression } from './motion'

const { sin, cos, PI } = Math
const tau = 2 * PI
const x = new Vector3(1, 0, 0)
const z = new Vector3(0, 0, 1)
const around = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle)
const ease = (value: number) => {
  const t = Math.max(0, Math.min(1, value))
  return t ** 3 * (10 + t * (-15 + 6 * t))
}
const pulse = (p: number, a: number, b: number, c: number, d: number) =>
  ease((p - a) / (b - a)) * ease((d - p) / (d - c))
const blend = (a: number, b: number, t: number) => a + (b - a) * t
const unit = (v: Vector3) => v.clone().normalize()
const align = (a: Vector3, b: Vector3) => new Quaternion().setFromUnitVectors(unit(a), unit(b))

// A silent audition for the mouth rig. A user's recorded voice supplies its
// own timing. Interpolate adjacent mouth shapes so their jaw motion never
// stacks beyond the range of a single target.
const syllables: [number, string, number][] = [
  [0, '', 0],
  [0.13, 'E', 0.42],
  [0.32, 'aa', 0.65],
  [0.49, 'nn', 0.67],
  [0.64, 'O', 0.8],
  [0.86, 'U', 0.58],
  [1, '', 0],
  [1.24, '', 0],
  [1.32, 'PP', 0.9],
  [1.5, 'I', 0.62],
  [1.63, 'kk', 0.57],
  [1.81, 'aa', 0.78],
  [2, 'DD', 0.56],
  [2.19, 'E', 0.68],
  [2.34, 'SS', 0.62],
  [2.47, '', 0],
  [2.66, 'FF', 0.68],
  [2.83, 'O', 0.72],
  [3, 'RR', 0.53],
  [3.12, 'TH', 0.58],
  [3.26, 'I', 0.62],
  [3.41, 'SS', 0.62],
  [3.62, '', 0],
  [4, '', 0],
]
function audition(t: number) {
  const i = syllables.findIndex(([at]) => at > t)
  const [a, first, v] = syllables[i - 1],
    [b, second, w] = syllables[i]
  const mix = ease((t - a) / (b - a))
  const accent = pulse(t, 0.18, 0.38, 0.49, 0.95) + 0.85 * pulse(t, 1.35, 1.61, 1.84, 2.32)
  return {
    jawOpen: 0,
    mouthPucker: 0,
    browInnerUp: accent * 0.19,
    browOuterUpRight: accent * 0.16,
    browOuterUpLeft: accent * 0.11,
    cheekSquintLeft: accent * 0.12,
    cheekSquintRight: accent * 0.097,
    ...(first && { ['viseme_' + first]: v * (1 - mix) }),
    ...(second && { ['viseme_' + second]: w * mix }),
  }
}

// The clothing transfer includes lower leg influence at both the heel
// and forefoot. Keep toe flexion, fade the shin influence into the cuff,
// and transfer the remainder to the rigid foot below the ankle.
export function bindPortraitShoes(geometry: BufferGeometry, skeleton: Skeleton) {
  const { position, skinIndex, skinWeight } = geometry.attributes
  for (const side of ['Left', 'Right']) {
    const foot = skeleton.getBoneByName(side + 'Foot')!
    const shin = skeleton.bones.indexOf(skeleton.getBoneByName(side + 'Leg')!)
    const ankle = skeleton.bones.indexOf(foot)
    const toe = skeleton.bones.indexOf(skeleton.getBoneByName(side + 'ToeBase')!)
    const y = foot.getWorldPosition(new Vector3()).y
    for (let i = 0; i < position.count; i++) {
      if (position.getX(i) > 0 !== (side === 'Left')) continue
      let leg = 0,
        flex = 0
      for (let j = 0; j < 4; j++) {
        const id = skinIndex.getComponent(i, j)
        if (id === shin) leg += skinWeight.getComponent(i, j)
        if (id === toe) flex += skinWeight.getComponent(i, j)
      }
      leg *= ease((position.getY(i) - y + 0.008) / 0.049)
      skinIndex.setXYZW(i, leg + flex < 1 ? ankle : 0, leg ? shin : 0, flex ? toe : 0, 0)
      skinWeight.setXYZW(i, Math.max(0, 1 - leg - flex), leg, flex, 0)
    }
  }
}

// Portrait joints have a common orthogonal bind basis. Work in armature
// coordinates so height, gallery placement and stage rotation stay external.
export function portraitMotion(scene: Object3D, channels: Map<string, { bone: Bone }>) {
  const bone = (name: string) => channels.get(name)!.bone
  const hips = bone('Hips')
  const origin = hips.position.clone()
  const shoe = scene.getObjectByName('Footwear') ?? scene.getObjectByName('Wolf3D_Outfit_Footwear')
  const limbs = ['Left', 'Right'].map((side) => {
    const sign = side === 'Left' ? 1 : -1
    const joint = (name: string) => bone(side + name)
    const thigh = joint('UpLeg'),
      shin = joint('Leg'),
      ankle = joint('Foot')
    const rest = origin.clone().add(thigh.position).add(shin.position).add(ankle.position)
    const upper = shin.position.length(),
      lower = ankle.position.length()
    // The lowest heel and toe move with both foot pitch and the actual
    // fitted shoe. Cache its lower profile instead of assuming ankle height.
    const profile: number[] = []
    if (shoe instanceof Mesh) {
      const p = shoe.geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        if (sign * p.getX(i) > 0 && p.getY(i) < rest.y)
          profile.push(p.getY(i) - rest.y, p.getZ(i) - rest.z)
      }
    }
    if (!profile.length) profile.push(-rest.y, 0)
    function heelHeight(angle: number) {
      let height = -Infinity
      const s = sin(angle),
        c = cos(angle)
      for (let i = 0; i < profile.length; i += 2)
        height = Math.max(height, profile[i + 1] * s - profile[i] * c)
      return height
    }
    return {
      sign,
      joint,
      thigh,
      shin,
      ankle,
      rest,
      upper,
      lower,
      heelHeight,
      baseHeight: heelHeight(0),
    }
  })
  const ground = Math.max(...limbs.map((leg) => leg.rest.y - leg.baseHeight))
  const length = limbs[0].upper + limbs[0].lower
  const stride = 1.14 * length
  const set = (name: string, a: number, b: number, c: number) => bone(name).rotation.set(a, b, c)
  return (phase: number, action: Pose, expression: Expression) => {
    const p = phase - Math.floor(phase)
    const t = tau * p
    const walk = action === 'walk',
      wave = action === 'wave'
    const breathe = sin(t) * 0.75 - 0.125 * sin(2 * t)
    const lift = wave ? pulse(p, 0.025, 0.346, 0.644, 0.996) : 0
    const flutter = wave ? pulse(p, 0.276, 0.37, 0.626, 0.716) * sin((p - 0.35) * tau * 5.6) : 0
    const weight = walk ? sin(t - 0.25) : 0.44 * sin(t) + 0.42 * lift
    const gait = walk ? cos(t) : 0
    const yaw = -0.102 * gait + 0.016 * weight
    const roll = (walk ? 0.027 : 0.011) * weight
    set('Hips', 0, yaw, roll)
    hips.position.set(0.027 * weight, origin.y - ground, origin.z + (walk ? 0 : 0.003 * breathe))
    let height =
      hips.position.y -
      (walk ? length * (0.032 + 0.014 * cos(2 * t - 0.56)) : 0.004 + 0.0015 * breathe)
    const targets = limbs.map((leg) => {
      const f = (p + (leg.sign === 1 ? 0 : 0.5)) % 1
      // Contact occupies 59% of the loop. Under a constant forward root
      // translation, a flat shoe is stationary through the support phase.
      const swing = walk ? Math.max(0, (f - 0.59) / 0.41) : 0
      const pitch = walk
        ? 0.32 * pulse(f, 0.41, 0.635, 0.655, 0.855) -
          0.145 * (1 - ease(f / 0.114) + ease((f - 0.817) / 0.16))
        : 0
      const transfer = walk ? (0.295 - f + ease(swing)) * stride : 0
      const clearance = 0.091 * length * sin(PI * swing) ** 2
      const ankle = leg.rest.clone()
      // Integrate the rolling radius across heel strike and toe-off.
      const support = leg.heelHeight(pitch)
      ankle.z += transfer + pitch * (leg.baseHeight + support) * 0.5
      ankle.y = support + clearance
      if (walk) ankle.x -= leg.sign * 0.025
      const offset = leg.thigh.position.clone().applyQuaternion(hips.quaternion)
      const dx = ankle.x - hips.position.x - offset.x,
        dz = ankle.z - hips.position.z - offset.z
      // Bound pelvis height by both legs' reach, with a smooth transition
      // between support legs instead of locking a knee straight.
      const limit =
        ankle.y -
        offset.y +
        Math.sqrt(Math.max(0, (leg.upper + leg.lower - 0.001) ** 2 - dx * dx - dz * dz))
      height = (height + limit - Math.hypot(height - limit, 0.004)) * 0.5
      return { leg, ankle, offset, pitch }
    })
    hips.position.y = height
    for (const { leg, ankle, offset, pitch } of targets) {
      const d = ankle.sub(hips.position).sub(offset)
      const reach = d.length()
      d.normalize()
      const along = (leg.upper ** 2 - leg.lower ** 2 + reach ** 2) / (2 * reach)
      const pole = new Vector3(0.09 * leg.sign, 0, 1)
      pole.addScaledVector(d, -d.dot(pole)).normalize()
      const knee = pole
        .multiplyScalar(Math.sqrt(Math.max(0, leg.upper ** 2 - along ** 2)))
        .addScaledVector(d, along)
      const upper = align(leg.shin.position, knee)
      const lower = align(leg.ankle.position, d.multiplyScalar(reach).sub(knee))
      leg.thigh.quaternion.copy(hips.quaternion).invert().multiply(upper)
      leg.shin.quaternion.copy(upper).invert().multiply(lower)
      leg.ankle.quaternion.copy(lower).invert().multiply(around(x, pitch))
    }
    // Eyes lead turns, the head settles after the glance and the rib cage
    // counterbalances the pelvis. Quiet motion returns to the same stance.
    const glance = walk
      ? 0.035 * sin(t)
      : 0.22 * pulse(p, 0.156, 0.192, 0.278, 0.334) - 0.17 * pulse(p, 0.652, 0.701, 0.77, 0.826)
    const attention = walk
      ? 0
      : 0.066 * pulse(p, 0.189, 0.265, 0.341, 0.444) - 0.052 * pulse(p, 0.692, 0.769, 0.825, 0.947)
    set('Spine', -0.012 * breathe + 0.026 * Number(walk), -0.48 * yaw, -0.45 * roll)
    set('Spine1', -0.013 * breathe, -0.54 * yaw + 0.035 * lift, -0.49 * roll)
    set('Spine2', 0.006 * breathe, -0.66 * yaw + 0.028 * lift, -0.52 * roll + 0.021 * lift)
    set('Neck', 0.004 * breathe, 0.34 * attention, -0.02 * lift)
    set(
      'Head',
      0.019 * breathe +
        0.034 * lift +
        0.009 * gait +
        (expression === 'talk'
          ? 0.051 * pulse(p, 0.1, 0.16, 0.172, 0.23) -
            0.035 * pulse(p, 0.39, 0.43, 0.45, 0.54) +
            0.045 * pulse(p, 0.7, 0.78, 0.81, 0.93)
          : 0),
      0.66 * attention + 0.6 * yaw - 0.06 * lift,
      -0.047 * lift + 0.016 * weight,
    )
    for (const { sign, joint } of limbs) {
      const h = sign === -1 ? lift : 0
      const beat = sign === -1 ? flutter : 0
      const swing = walk ? -sign * cos(t - 0.18) : 0
      const shoulder = joint('Shoulder')
      shoulder.rotation.set(
        0,
        -sign * (0.018 * breathe + 0.082 * h),
        sign * (0.015 * breathe + 0.13 * h),
      )
      // Independent forearm pitch bends the elbow forward. Distribute palm
      // rotation over forearm and wrist instead of twisting a single joint.
      function direction(pitch: number, spread: number) {
        return around(x, -pitch).multiply(around(z, -sign * (PI / 2 - spread)))
      }
      const upper = direction(
        blend(-0.112 + 0.21 * swing + 0.012 * breathe, 0.81, h),
        blend(0.204 + 0.008 * breathe, 1.055, h),
      )
      const lower = direction(
        blend(0.187 + 0.27 * swing + 0.017 * breathe, 2.845, h),
        blend(0.093, 0.028, h) + 0.139 * beat,
      )
      lower.multiply(around(x, 0.99 * h))
      joint('Arm').quaternion.copy(upper)
      joint('ForeArm').quaternion.copy(upper).invert().multiply(lower)
      joint('Hand').rotation.set(
        0.5 * h,
        -sign * (0.069 * swing - 0.196 * beat),
        sign * (0.078 - 0.107 * h),
      )
      for (const [i, name] of ['Index', 'Middle', 'Ring', 'Pinky'].entries()) {
        const curl = 0.084 + i * 0.033 + 0.018 * breathe
        for (let j = 1; j <= 3; j++) {
          const bend = blend(curl * (j === 2 ? 1.28 : 0.86), j === 3 ? 0.09 : -0.16, h)
          const fan = j === 1 ? (1.35 - i) * blend(-0.091, 0.048, h) : 0
          joint('Hand' + name + j).rotation.set(0, -sign * fan, -sign * bend)
        }
      }
      joint('HandThumb1').rotation.set(0, -sign * h * 0.24, sign * h * 0.2)
    }
    // Fast closure, a short seal, and slower recovery. One eyelid leads by
    // a few milliseconds. Suppress competing eye shapes during a full blink.
    const blink = (delay: number) =>
      expression === 'blink' ? 1 : walk ? 0 : pulse(p - delay, 0.608, 0.627, 0.638, 0.676)
    const left = blink(0),
      right = blink(0.0022)
    const open = 1 - Math.max(left, right)
    const vertical = walk
      ? 0.016 * sin(2 * t)
      : 0.082 * pulse(p, 0.15, 0.183, 0.272, 0.315) - 0.14 * pulse(p, 0.65, 0.69, 0.755, 0.827)
    const responding = wave && (expression === 'smile' || expression === 'neutral')
    const smile = responding
      ? pulse(p, 0.014, 0.328, 0.735, 0.982) * (expression === 'smile' ? 0.89 : 0.48)
      : expression === 'smile'
        ? 0.86
        : 0
    const cheeks = responding
      ? pulse(p, 0.082, 0.336, 0.793, 0.997) * (expression === 'smile' ? 0.72 : 0.47)
      : expression === 'smile'
        ? 0.71
        : 0
    const brow = wave ? 0.33 * pulse(p, 0.052, 0.235, 0.35, 0.537) : 0
    const rest = expression === 'neutral' && !walk ? 0.045 * (1 - cos(t)) : 0
    const alert = expression === 'surprise' ? Math.max(0.76, 1 - 0.1 * (1 - cos(t))) : 0
    return {
      ...(alert > 0 && {
        browInnerUp: 0.88 * alert,
        browOuterUpLeft: 0.72 * alert,
        browOuterUpRight: 0.61 * alert,
        eyeWideLeft: 0.77 * open * alert,
        eyeWideRight: 0.72 * open * alert,
        mouthFunnel: 0.17 * alert,
        jawOpen: 0.41 * alert,
      }),
      ...((responding || expression === 'smile') && {
        mouthSmileLeft: smile,
        mouthSmileRight: smile * 0.93,
        mouthDimpleLeft: smile * 0.26,
        mouthDimpleRight: smile * 0.18,
        mouthUpperUpLeft: smile * 0.31,
        mouthUpperUpRight: smile * 0.29,
        jawOpen: 0.13 * smile,
        cheekSquintLeft: cheeks * open,
        cheekSquintRight: cheeks * 0.94 * open,
        eyeSquintLeft: 0.28 * cheeks * open,
        eyeSquintRight: 0.27 * cheeks * open,
      }),
      ...(expression !== 'surprise' && {
        browInnerUp: rest + 0.21 * smile + 0.45 * brow,
        browOuterUpLeft: brow + 0.15 * smile,
        browOuterUpRight: 0.81 * brow + 0.2 * smile,
      }),
      ...(expression === 'talk' && audition(p * 4)),
      eyeBlinkLeft: left,
      eyeBlinkRight: right,
      eyeLookOutLeft: Math.max(0, glance) * open,
      eyeLookInRight: Math.max(0, glance) * open,
      eyeLookOutRight: Math.max(0, -glance) * open,
      eyeLookInLeft: Math.max(0, -glance) * open,
      eyeLookDownLeft: Math.max(0, -vertical) * open,
      eyeLookDownRight: Math.max(0, -vertical) * open,
      eyeLookUpLeft: Math.max(0, vertical) * open,
      eyeLookUpRight: Math.max(0, vertical) * open,
    }
  }
}

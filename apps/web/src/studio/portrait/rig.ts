import { Euler, Group, MathUtils, Matrix4, Object3D, Quaternion, SkinnedMesh } from 'three'
import { fitPortrait, seatCollar, portraitBody, portraitHead, type Joint } from './body'
import { seatWorkshopNeck } from './workshop'
import { mouthMixer, mouthShapes, type PortraitViseme } from './phonemes'
import { balanceWorkshopSkin, portraitMaterials, type PortraitOptions } from './materials'

export { portraitVisemes, type PortraitViseme } from './phonemes'
export type { PortraitOptions } from './materials'
export interface PortraitPose {
  blink?: number
  smile?: number
  jaw?: number
  viseme?: PortraitViseme
  /** Radians. Positive X toward the portrait's local +X, positive Y toward the ceiling. */
  gazeX?: number
  gazeY?: number
}
export interface PortraitRig {
  surface: SkinnedMesh
  anchor: Group
  scale: number
  height: number
  update: (overrides?: PortraitPose) => void
  dispose: () => void
}

const clamp = (x: number, min = 0, max = 1) => (Number.isFinite(x) ? MathUtils.clamp(x, min, max) : 0)

/** Read the final compositor weights. Keep closures quiet and do not smooth a second time. */
function faceInputs(face: SkinnedMesh) {
  const dictionary = new Map<string, number>()
  for (const [key, index] of Object.entries(face.morphTargetDictionary ?? {})) {
    dictionary.set(key.replace(/^(?:(?:AK_|AA_VI_)\d+_|viseme_)/i, '').toLowerCase(), index)
  }
  const read = (key: string) => clamp(face.morphTargetInfluences?.[dictionary.get(key) ?? -1] ?? 0)
  return {
    blink: () => Math.max(read('eyeblinkleft'), read('eyeblinkright')),
    smile: () => (read('mouthsmileleft') + read('mouthsmileright')) / 2,
    mouth: mouthMixer(read),
    x: () =>
      (read('eyelookoutleft') + read('eyelookinright') - read('eyelookinleft') - read('eyelookoutright')) *
      0.15,
    y: () =>
      (read('eyelookupleft') + read('eyelookupright') - read('eyelookdownleft') - read('eyelookdownright')) *
      0.11
  }
}

/** The portrait is carried by the body's head joint. Express each joint's
 * bind-to-pose change in that moving frame. Eyes rotate about their own
 * centres, while the neck and upper chest also follow their parent positions. */
function follow(driver: Joint, target: Joint, fit: Matrix4, eye: boolean) {
  const joint = target.bone
  const initial = joint.matrix.clone()
  const local = new Matrix4()
  const relative = new Quaternion()
  const angles = new Euler(0, 0, 0, 'YXZ')
  const rest = joint.quaternion.clone()
  return {
    update(inverse: Matrix4, pose?: PortraitPose, offsetX = 0, offsetY = 0) {
      driver.bone.updateWorldMatrix(true, false)
      local.copy(inverse).multiply(driver.bone.matrixWorld).multiply(driver.inverse).multiply(fit)
      if (eye) {
        relative.setFromRotationMatrix(local).normalize()
        angles.setFromQuaternion(relative)
        angles.set(
          -clamp(pose?.gazeY ?? -angles.x + offsetY, -0.22, 0.22),
          clamp(pose?.gazeX ?? angles.y + offsetX, -0.38, 0.38),
          0
        )
        joint.quaternion.setFromEuler(angles).multiply(rest)
      } else {
        local.multiply(target.rest).decompose(joint.position, joint.quaternion, joint.scale)
      }
    },
    restore() {
      initial.decompose(joint.position, joint.quaternion, joint.scale)
    }
  }
}

export function attachPortrait(body: Object3D, head: Object3D, options: PortraitOptions = {}): PortraitRig {
  if (head.parent || head === body) throw Error('Use a separate, unmounted portrait.')
  const host = portraitBody(body)
  const portrait = portraitHead(head)
  const fit = fitPortrait(host, portrait)
  const anchor = new Group()
  anchor.name = 'Portrait mount'
  new Matrix4()
    .multiplyMatrices(host.head.inverse, fit.transform)
    .decompose(anchor.position, anchor.quaternion, anchor.scale)
  const inputs = faceInputs(host.face)
  const restoreCollar = host.workshop
    ? seatWorkshopNeck(host.face, host.neck, portrait.skin, portrait.neck, fit)
    : seatCollar(portrait.skin)
  const shapes = mouthShapes(portrait.skin, portrait.surfaces, portrait.left, portrait.right)
  const target = portrait.surfaces.flatMap((mesh) => {
    const values = mesh.morphTargetInfluences,
      names = mesh.morphTargetDictionary
    if (!values || !names) return []
    return [{ values, original: values.slice(), blink: names.blink, smile: names.smile, jaw: names.jaw }]
  })
  const neck = follow(host.neck, portrait.neck, fit.transform, false)
  const trunk = follow(host.trunk, portrait.trunk, fit.transform, false)
  const left = follow(host.left, portrait.left, fit.transform, true)
  const right = follow(host.right, portrait.right, fit.transform, true)
  const materials = portraitMaterials(portrait.surfaces, options)
  const restoreTone = host.workshop
    ? balanceWorkshopSkin(host.face, host.neck.bone, portrait.skin, portrait.neck.bone)
    : undefined
  const inverse = new Matrix4()
  let disposed = false
  const update = (pose?: PortraitPose) => {
    if (disposed) return
    const blink = clamp(pose?.blink ?? inputs.blink())
    const mouth = inputs.mouth(pose?.viseme, pose?.jaw)
    const smile =
      clamp(pose?.smile ?? inputs.smile()) *
      (1 - Math.max(mouth.lipSeal, 0.85 * mouth.lipRound, 0.85 * mouth.lipBite))
    const jaw = clamp(pose?.viseme ? mouth.jaw : (pose?.jaw ?? mouth.jaw))
    shapes.apply(mouth)
    for (const part of target) {
      if (part.blink !== undefined) part.values[part.blink] = blink
      if (part.smile !== undefined) part.values[part.smile] = smile
      if (part.jaw !== undefined) part.values[part.jaw] = jaw
    }
    materials.setSmile(smile)
    anchor.updateWorldMatrix(true, false)
    inverse.copy(anchor.matrixWorld).invert()
    neck.update(inverse)
    trunk.update(inverse)
    const x = inputs.x(),
      y = inputs.y()
    left.update(inverse, pose, x, y)
    right.update(inverse, pose, x, y)
  }
  host.hide()
  host.head.bone.add(anchor)
  anchor.add(head)
  update()
  return {
    surface: portrait.skin,
    anchor,
    scale: fit.scale,
    height: fit.height,
    update,
    dispose() {
      if (disposed) return
      disposed = true
      anchor.remove(head)
      anchor.removeFromParent()
      host.restore()
      shapes.dispose()
      restoreCollar()
      restoreTone?.()
      materials.dispose()
      for (const part of target) {
        for (let i = 0; i < part.values.length; i++) part.values[i] = part.original[i]
      }
      for (const binding of [neck, trunk, left, right]) binding.restore()
    }
  }
}

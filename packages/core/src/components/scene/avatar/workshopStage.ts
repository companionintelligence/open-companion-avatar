import { locateStageHead } from './stageHead'
import { poseAvatar } from '@ci-avatar/creator/motion'
import { hasWings, isCreature, isRecipe } from '@ci-avatar/creator/recipes'
import { Bone, MathUtils, Mesh, PerspectiveCamera, SkinnedMesh, Vector3, type Camera, type Object3D } from 'three'
import { locateAvatarHead } from './headLocate'
import type { AudioLipSyncState } from '../../../services/visemes/audioLipSync'

/** Frame the paws, ears and space above a rising griffin. Keep room camera marks intact. */
export function frameWorkshop(scene: Object3D, camera: Camera, cameraDistance: number, cameraTargetDrop: number) {
  const head = scene.getObjectByName('Head')!
  if (scene.userData.avatarWorkshop.seated) {
    poseAvatar(scene, 0, 'idle')
    return locateStageHead(scene, head, { camera, isVRM: false, cameraDistance, cameraTargetDrop })
  }
  const view = locateAvatarHead(scene, head, { isVRM: false, cameraDistance, cameraTargetDrop })
  if (cameraDistance > 1.5 || cameraTargetDrop || !(camera instanceof PerspectiveCamera)) return view
  const scale = head.getWorldScale(new Vector3()).y
  const wings = !!scene.getObjectByName('LeftWing')
  const target = scene.getWorldPosition(new Vector3())
  target.y += (wings ? 0.99 : 0.85) * scale
  const forward = scene.getWorldDirection(new Vector3())
  target.addScaledVector(forward, 0.39 * scale)
  const lens = camera.projectionMatrix.elements
  const clearance = Math.max((wings ? 1.18 : 1.02) * lens[5], (wings ? 1.36 : 0.54) * lens[0])
  const distance = Math.max(cameraDistance, scale * (0.36 + clearance / 0.91))
  const side = new Vector3(forward.z, 0, -forward.x)
  const eye = target
    .clone()
    .addScaledVector(forward, distance)
    .addScaledVector(side, 0.24 * distance)
  eye.y += 0.12 * scale
  return { ...view, cameraTarget: target.toArray(), cameraPosition: eye.toArray() }
}

type WorkshopFrame = {
  enabled: boolean
  reduced: boolean
  voice: boolean
  speaking: boolean
  listening?: boolean
  audio: AudioLipSyncState | null
}

/** Only locally generated Workshop rigs enter here. Sample their native leg,
 * tail and wing poses without creating a humanoid mixer or a body service. */
export function workshopStage(scene: Object3D) {
  const recipe = scene.userData.avatarWorkshop
  if (!isRecipe(recipe) || (!isCreature(recipe.family) && !recipe.seated))
    throw new TypeError('Expected a seated or four-legged Workshop character')
  const wings = hasWings(recipe.family)
  const duration = wings ? 2 : 3
  const joints: { bone: Bone; rotation: Bone['quaternion'] }[] = []
  const mouths: { weights: number[]; jaw: number; pucker?: number }[] = []
  const hips = scene.getObjectByName('Hips')!
  const head = scene.getObjectByName('Head')!
  const base = new Vector3()
  scene.traverse((node) => {
    if (node instanceof Bone) joints.push({ bone: node, rotation: node.quaternion.clone() })
    if (node instanceof SkinnedMesh) node.frustumCulled = false
    if (node instanceof Mesh && node.morphTargetDictionary?.jawOpen !== undefined && node.morphTargetInfluences) {
      mouths.push({
        weights: node.morphTargetInfluences,
        jaw: node.morphTargetDictionary.jawOpen,
        pucker: node.morphTargetDictionary.mouthPucker
      })
    }
  })
  let attention = 0,
    time = 0,
    gesture = Infinity
  function tick(delta: number, { enabled, reduced, voice, speaking, listening, audio }: WorkshopFrame) {
    const dt = MathUtils.clamp(delta, 0, 0.1)
    time += dt
    const still = !enabled || reduced
    if (still) gesture = Infinity
    if (still && recipe.seated) poseAvatar(scene, 0, 'idle')
    else poseAvatar(scene, time, still ? 'rest' : 'idle')
    if (gesture < duration) {
      gesture += dt
      const envelope = MathUtils.smoothstep(Math.min(gesture, duration - gesture), 0, 0.38)
      base.copy(hips.position)
      for (const j of joints) j.rotation.copy(j.bone.quaternion)
      poseAvatar(scene, gesture, wings ? 'fly' : 'wave')
      hips.position.lerp(base, 1 - envelope)
      for (const j of joints) j.bone.quaternion.slerp(j.rotation, 1 - envelope)
      scene.updateMatrixWorld(true)
    }
    attention = still ? 0 : MathUtils.damp(attention, listening ? 1 : 0, 7, dt)
    if (attention > 0.001) {
      head.rotation.z += 0.11 * attention
      head.rotation.x += 0.04 * attention
      head.updateMatrixWorld(true)
    }
    // Keep lip motion independent of large body movements. A silent audio
    // graph wins over the fallback for text-only browser speech.
    if (!voice) return
    const energy = audio
      ? audio.isSpeaking
        ? Math.min(1, audio.energy * 3.4)
        : 0
      : speaking
        ? 0.17 + 0.51 * Math.sin(8 * time) ** 2
        : 0
    for (const { weights, jaw, pucker } of mouths) {
      weights[jaw] = energy
      if (pucker !== undefined)
        weights[pucker] = energy * (audio ? Math.min(0.65, audio.lowBand * 4) : 0.45 * Math.cos(5 * time) ** 2)
    }
  }
  return {
    tick,
    rest() {
      gesture = Infinity
    },
    tap() {
      if (gesture >= duration) gesture = 0
    }
  }
}

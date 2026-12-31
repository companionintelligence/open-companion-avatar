import { Vector3, type Object3D, type AnimationClip } from 'three'
import { isRecipe } from '@ci-avatar/creator/recipes'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { bindAnimationClipToModel, normalizeAnimationNodeName } from '../scene/avatar/animationTrackBinding'
import { freeModel } from '../scene/avatar/modelMemory'
import { openRig } from './importRig'
import { activateCloth } from './liveCloth'

function playable(clip: AnimationClip) {
  return (
    Number.isFinite(clip.duration) &&
    clip.duration > 0 &&
    clip.tracks.length > 0 &&
    clip.tracks.every((track) => track.times.every(Number.isFinite) && track.values.every(Number.isFinite))
  )
}

// Take ownership of the scene before the face shapes are packed or a mixer
// sees it. Keep the authored rotations and path. Only the recorded cloth
// weights are removed by activateCloth.
export async function openPreviewRig(file: File) {
  const gltf = await openRig(file)
  try {
    const live = activateCloth(gltf)
    const hips = gltf.scene.getObjectByName('Hips')!
    const scale = hips.parent!.getWorldScale(new Vector3()).y
    if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid armature scale.')
    return { gltf, live, scale, embedded: gltf.animations.find(playable) }
  } catch (error) {
    freeModel(gltf.scene)
    throw error
  }
}

export const hipHeight = (root: Object3D) => {
  let y = 0
  root.traverse((o) => {
    if (normalizeAnimationNodeName(o.name) === 'hips') y = o.getWorldPosition(new Vector3()).y
  })
  return y
}

// Bind a different GLB only in rest pose. Preserve the target's skin, face,
// scale and solver, regardless of what was recorded on the other rig.
export function bindRigTakes(source: Pick<GLTF, 'scene' | 'animations'>, root: Object3D) {
  const workshop = isRecipe(source.scene.userData.avatarWorkshop)
  const height = hipHeight(root),
    sourceHeight = hipHeight(source.scene)
  const grown = height > 0 && sourceHeight > 0.01 ? height / sourceHeight : 1
  const result: AnimationClip[] = []
  for (const clip of source.animations) {
    const motion = bindAnimationClipToModel(clip, root, clip.name, { sourceRoot: source.scene, grown })
    motion.tracks = motion.tracks.filter((track) => {
      const name = track.name.split('.')[0]
      // The target's guides follow its own haircut and movement settings.
      if (workshop && /^(Hair(Left|Right|Crest|Fringe|Bob\d+|Guide\d+)|Hem_\d+)_\d+$/.test(name)) return false
      return (
        !name.startsWith('HairGuide_') &&
        ((track.name.endsWith('.quaternion') && track.getValueSize() === 4) ||
          (track.name === 'Hips.position' && track.getValueSize() === 3)) &&
        root.getObjectByName(name)?.type === 'Bone'
      )
    })
    if (playable(motion)) result.push(motion)
  }
  if (!result.length) throw new Error('No compatible skeletal animation found. Try an animated Studio GLB.')
  return result
}

export async function openRigTake(file: File, root: Object3D, current = () => true) {
  const source = await openRig(file)
  try {
    if (!current()) throw new Error('This motion has been replaced.')
    return bindRigTakes(source, root)[0]
  } finally {
    freeModel(source.scene)
  }
}

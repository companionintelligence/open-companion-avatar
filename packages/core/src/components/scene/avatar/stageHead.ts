import { combinedPack, isRecipe } from '@ci-avatar/creator/recipes'
import { PerspectiveCamera, SkinnedMesh, Vector3, type Camera, type Object3D } from 'three'
import { locateAvatarHead, type HeadLocateOptions } from './headLocate'

/** Frame the Workshop bust on the plain backdrop. Room shots have their own camera marks. */
export function locateStageHead(avatar: Object3D, head: Object3D, options: HeadLocateOptions & { camera: Camera }) {
  const view = locateAvatarHead(avatar, head, options)
  const recipe = avatar.userData.avatarWorkshop
  const { camera, cameraDistance, cameraTargetDrop } = options
  if (
    options.isVRM ||
    cameraTargetDrop ||
    cameraDistance > 1.5 ||
    !(camera instanceof PerspectiveCamera) ||
    !isRecipe(recipe)
  )
    return view

  // The pivot is down at the jaw. Aim between the eyes and the chin, leaving more room above long ears.
  const scale = head.getWorldScale(new Vector3()).y
  const lift = scale * (recipe.family === 'rabbit' ? 0.24 + recipe.earSize * 0.0005 : 0.12)
  const target = view.headWorldPosition.clone()
  target.y += lift
  const forward = new Vector3(...view.cameraPosition).sub(view.headWorldPosition).normalize()
  const across = new Vector3(forward.z, 0, -forward.x)
  const point = new Vector3()
  const lens = camera.projectionMatrix.elements
  let distance = cameraDistance
  // Solve the perspective projection for distance. Leave room for idle movement and the
  // sideways swing of tall ears when the head tilts by up to about seven degrees.
  // Measure only on framing, never in the render loop. The pivot used for spatial audio stays put.
  avatar.updateWorldMatrix(true, true)
  const headParts = ['Face', 'Hairstyle', 'Eyewear']
  combinedPack(recipe)?.parts.forEach((part, i) => {
    if (part.slot === 'head') headParts.push('Pack_' + i)
  })
  for (const name of headParts) {
    const mesh = avatar.getObjectByName(name)
    if (!(mesh instanceof SkinnedMesh)) continue
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).sub(target)
      const halfWidth = Math.abs(point.dot(across)) + 0.12 * Math.abs(point.y)
      const extent = Math.max(halfWidth * lens[0], Math.abs(point.y) * lens[5])
      distance = Math.max(distance, point.dot(forward) + extent / 0.78)
    }
  }
  view.cameraTarget = target.toArray()
  view.cameraPosition = forward.multiplyScalar(distance).add(target).toArray()
  return view
}

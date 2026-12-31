import { BufferAttribute, DynamicDrawUsage, Matrix4, SkinnedMesh, type Object3D } from 'three'
import { strandChain } from './strandChain'

// The same solver runs on raw GLB arrays in the portable WebGL example.
export function strandFlex(mesh: Object3D | undefined) {
  if (!(mesh instanceof SkinnedMesh) || !mesh.userData.fibres) return
  const {
    attributes: { position, skinWeight, skinIndex },
    index,
  } = mesh.geometry
  if (
    !(position instanceof BufferAttribute) ||
    !(position.array instanceof Float32Array) ||
    !skinWeight ||
    !skinIndex ||
    !index ||
    !mesh.skeleton.bones[0]
  )
    return
  const simulate = strandChain(
    position.array,
    index.array,
    mesh.userData.fibres,
    mesh.name === 'HairWisps',
    (i) => skinWeight.getX(i),
    (i) => !!mesh.skeleton.bones[skinIndex.getZ(i)]?.name.startsWith('HairGuide'),
  )
  if (!simulate) return
  position.setUsage(DynamicDrawUsage)
  const pose = new Matrix4()
  return (dt: number, time: number, wind: number, reset: boolean, motion = 1) => {
    pose.multiplyMatrices(mesh.skeleton.bones[0].matrixWorld, mesh.skeleton.boneInverses[0])
    if (simulate(dt, time, wind, reset, motion, pose.elements)) position.needsUpdate = true
  }
}

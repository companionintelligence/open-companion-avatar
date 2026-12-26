import type * as THREE from 'three'

import { startShaders } from '../rendering/startShaders'
import { texturesOf } from './avatarTextures'

/** Milliseconds of work at a time. In between the page can draw the room and answer to a touch. */
const AT_A_TIME_MS = 12

const letThePageDraw = () => new Promise<void>((go) => setTimeout(go, 4))

interface View {
  renderer: THREE.WebGLRenderer
  camera: THREE.Camera
  /** Its lamps and reflections decide which programs the avatar needs. */
  scene: THREE.Scene
  /** Whether effects have the scene drawn into a buffer of theirs, see startShaders. */
  intoBuffer: boolean
  /** Pictures that its shaders read besides those of its materials. */
  pictures?: readonly THREE.Texture[]
  /** Ends it early, for an avatar that is taken away again. */
  signal: AbortSignal
}

/** Whether the card has built every program of a material. Asking does not wait for it, unlike drawing with it. */
const isBuilt = (renderer: THREE.WebGLRenderer, material: THREE.Material): boolean => {
  const { programs } = renderer.properties.get(material) as { programs?: Map<string, { isReady: () => boolean }> }
  return [...(programs?.values() ?? [])].every((program) => program.isReady())
}

/**
 * Has the graphics card build an avatar's programs and take its pictures while the avatar cannot be seen yet. Left to the
 * first frame that shows it, the page would stand still until both are done. A room comes the same way (Ready.tsx).
 */
export const sendToGraphicsCard = async (
  avatar: THREE.Object3D,
  { renderer, camera, scene, intoBuffer, pictures: more = [], signal }: View
): Promise<void> => {
  const materials = new Set<THREE.Material>()
  avatar.traverse((child) => {
    // Points and lines have one too
    const { material } = child as THREE.Mesh
    if (material) [material].flat().forEach((one) => materials.add(one))
  })
  const pictures = [...new Set([...more, ...[...materials].flatMap(texturesOf)])]

  // After the effects of the frame that brought the avatar in, which may still set the renderer up
  await letThePageDraw()
  if (signal.aborted) return
  startShaders(renderer, avatar, camera, scene, intoBuffer)
  while (!signal.aborted) {
    const from = performance.now()
    while (pictures.length > 0 && performance.now() - from < AT_A_TIME_MS) renderer.initTexture(pictures.shift()!)
    if (pictures.length === 0 && [...materials].every((material) => isBuilt(renderer, material))) return
    await letThePageDraw()
  }
}

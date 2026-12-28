import { readFileSync } from 'node:fs'
import { createAvatar, disposeAvatar, bipeds as families, starter, withPack, examplePacks } from '@ci-avatar/creator'
import { AnimationMixer, PerspectiveCamera, SkinnedMesh, Vector3, type Scene } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import { getAvatarCatalog, getIdleClip } from '../../../services/animation/config/animationClips'
import { studio } from '../environment/scenes/studio'
import { locateAvatarHead } from './headLocate'
import { locateStageHead } from './stageHead'
import { bindClip } from './motionLibrary'

async function idleClip() {
  const idle = getIdleClip(getAvatarCatalog(false, true))
  const bytes = readFileSync(new URL('../../../../../../' + idle.path.slice(1), import.meta.url))
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const { scene, animations } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  return (avatar: Scene) => bindClip(animations[0], scene, avatar, idle.name)
}

function portrait(avatar: Scene, aspect: number) {
  const camera = new PerspectiveCamera(50, aspect)
  const { look } = studio
  const options = {
    camera,
    isVRM: false,
    cameraDistance: aspect < 1 ? look.portraitCameraDistance : look.cameraDistance,
    cameraTargetDrop: 0
  }
  const head = avatar.getObjectByName('Head')!
  const { cameraTarget, cameraPosition, headWorldPosition } = locateStageHead(avatar, head, options)
  expect(headWorldPosition).toEqual(head.getWorldPosition(new Vector3()))
  const aim = new Vector3(...cameraTarget)
  // Match the lower distance limit applied by useCameraFraming on the plain backdrop.
  camera.position
    .set(...cameraPosition)
    .sub(aim)
    .clampLength(look.closest ?? 1, Infinity)
    .add(aim)
  camera.lookAt(aim)
  camera.updateMatrixWorld()
  return camera
}

describe('Workshop characters on the live stage', () => {
  const idle = idleClip()
  it.each(families)('keeps %s ears, hair and accessories in frame during idle', async (family) => {
    const avatar = createAvatar({ ...starter(family), headSize: 100, height: 100, earSize: 100 })
    try {
      const cameras = [portrait(avatar, 16 / 9), portrait(avatar, 9 / 20)]
      const mixer = new AnimationMixer(avatar)
      const clip = (await idle)(avatar)
      mixer.clipAction(clip).play()
      const point = new Vector3()
      let extent = 0
      for (const time of [0.05, 0.5]) {
        mixer.setTime(time * clip.duration)
        avatar.updateMatrixWorld(true)
        for (const camera of cameras) {
          avatar.traverse((part) => {
            if (!(part instanceof SkinnedMesh) || !/^(Face|Eyewear|Hairstyle)$/.test(part.name)) return
            for (let i = 0; i < part.geometry.attributes.position.count; i++) {
              part.getVertexPosition(i, point).applyMatrix4(part.matrixWorld).project(camera)
              extent = Math.max(extent, Math.abs(point.x), Math.abs(point.y))
            }
          })
        }
      }
      expect(extent).toBeGreaterThan(0.5)
      expect(extent).toBeLessThan(1)
    } finally {
      disposeAvatar(avatar)
    }
  })

  it('frames a tall headpiece supplied by a local pack across displays', () => {
    const recipe = withPack(starter('person'), {
      ...examplePacks[1],
      parts: [
        {
          slot: 'head',
          shape: 'cone',
          offset: [0, 0.38, 0],
          size: [0.45, 0.46, 0.45],
          rotate: [0, 0, -16],
          color: 'accent'
        }
      ]
    })
    const avatar = createAvatar(recipe)
    try {
      const cameras = [portrait(avatar, 9 / 20), portrait(avatar, 16 / 9)]
      const part = avatar.getObjectByName('Pack_0') as SkinnedMesh
      const point = new Vector3()
      for (const camera of cameras)
        for (let i = 0; i < part.geometry.attributes.position.count; i++) {
          part.getVertexPosition(i, point).applyMatrix4(part.matrixWorld).project(camera)
          expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(1)
        }
    } finally {
      disposeAvatar(avatar)
    }
  })

  it('preserves room views and the normal close view for unrelated avatars', () => {
    const avatar = createAvatar(starter('rabbit'))
    try {
      const head = avatar.getObjectByName('Head')!
      const options = { isVRM: false, camera: new PerspectiveCamera(), cameraDistance: 2.4, cameraTargetDrop: 0.22 }
      expect(locateStageHead(avatar, head, options)).toEqual(locateAvatarHead(avatar, head, options))
      delete avatar.userData.avatarWorkshop
      const close = { ...options, cameraDistance: 0.5, cameraTargetDrop: 0 }
      expect(locateStageHead(avatar, head, close)).toEqual(locateAvatarHead(avatar, head, close))
    } finally {
      disposeAvatar(avatar)
    }
  })
})

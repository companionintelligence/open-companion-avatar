import { readChecks } from './scanChecks'
import { isRecipe, usesOwnMotion } from '@ci-avatar/creator/recipes'
import { studioRig } from './workshopRig'
import { LoadingManager, Mesh } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { freeModel, forgetFile } from '../scene/avatar/modelMemory'
import { attachCloth } from './liveCloth'
import { rememberRig } from './sessionRig'

// Only embedded GLB resources. CSP also restricts the player when opened on
// disk. Never resolve a URI relative to the file or a remote server.
export async function openRig(file: File): Promise<GLTF> {
  if (file.size < 24 || file.size > 96 * 1024 * 1024) throw new Error('Choose a self-contained GLB up to 96 MB.')
  const bytes = await file.arrayBuffer(),
    view = new DataView(bytes)
  if (
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== bytes.byteLength ||
    view.getUint32(16, true) !== 0x4e4f534a ||
    view.getUint32(12, true) > bytes.byteLength - 20
  )
    throw new Error('Choose a binary glTF 2.0 file.')
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, view.getUint32(12, true))))
  if ([...(json.images ?? []), ...(json.buffers ?? [])].some((item) => item.uri !== undefined))
    throw new Error('Use a GLB with embedded images and buffers.')
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw new Error('External resources are disabled.')
    return url
  })
  const gltf = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '')
  studioRig(gltf.scene, gltf.animations)
  forgetFile(gltf)
  return gltf
}

// Validate the whole file before switching away from the current avatar. Keep
// only the File handle. A later mount loads its own disposable copy of the rig.
export async function inspectRig(file: File) {
  const { scene, animations } = await openRig(file)
  try {
    const recipe = scene.userData.avatarWorkshop
    if (isRecipe(recipe) && usesOwnMotion(recipe)) {
      return {
        file,
        workshop: recipe,
        scan: undefined,
        face: 'Cara' as const,
        hasTake: animations.length > 0,
        live: false
      }
    }
    const settings = attachCloth(scene).settings
    const data = scene.userData.companionScan
    let faceControls = false
    scene.traverse((node) => {
      if (
        node instanceof Mesh &&
        node.morphTargetDictionary?.eyeBlinkLeft !== undefined &&
        node.morphTargetDictionary.jawOpen !== undefined
      )
        faceControls = true
    })
    const scan =
      data?.version === 1 && Number.isInteger(data.views) && data.views >= 8 && data.views <= 24
        ? {
            views: Number(data.views),
            faceControls,
            guides:
              scene.userData.companionHair?.version === 1 &&
              Number.isInteger(scene.userData.companionHair.guides) &&
              scene.userData.companionHair.guides > 0 &&
              scene.userData.companionHair.guides <= 56
                ? Number(scene.userData.companionHair.guides)
                : 0,
            coverage: scene.userData.companionSplats?.support === 'blue-high-byte',
            splats: scene.userData.companionSplats?.version === 1,
            viewChecks: readChecks(data.viewChecks, data.views),
            facialDepth: data.facialDepth === true,
            faceViews:
              Number.isInteger(data.faceViews) && data.faceViews > 0 && data.faceViews <= data.views
                ? Number(data.faceViews)
                : 0,
            closeup: data.closeup === true,
            closeups:
              data.closeup === true && [2, 3].includes(data.closeups)
                ? Number(data.closeups)
                : data.closeup === true
                  ? 1
                  : 0,
            hands: data.hands === 2 ? 2 : data.hands === 1 ? 1 : 0,
            detailViews:
              Number.isInteger(data.detailViews) && data.detailViews > 0 && data.detailViews <= data.views
                ? Number(data.detailViews)
                : 0,
            strands:
              Number.isSafeInteger(data.strands) && data.strands > 0 && scene.getObjectByName('Studio_Strands')
                ? Number(data.strands)
                : 0,
            hair: Number.isInteger(data.locks) && data.locks > 0
          }
        : undefined
    return {
      file,
      workshop: isRecipe(scene.userData.avatarWorkshop) ? scene.userData.avatarWorkshop : undefined,
      scan,
      face: settings.face,
      hasTake: animations.length > 0,
      live: settings.fabric !== 'Off'
    }
  } finally {
    freeModel(scene)
  }
}

export async function importRig(file: File): Promise<string> {
  const rig = await inspectRig(file)
  if (usesOwnMotion(rig.workshop)) throw new Error('Open this character in Studio and choose Save & use.')
  return rememberRig(file, rig.face)
}

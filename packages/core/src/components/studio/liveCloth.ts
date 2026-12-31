import { isRecipe } from '@ci-avatar/creator/recipes'
import { createFabric } from '@ci-avatar/creator/fabric'
import { AnimationClip, Vector3, type Object3D, type SkinnedMesh } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { buildClothData, readClothData } from './clothData'
import { cloth, isGarment, type ClothSettings } from './cloth'
import { frameOf, fabrics } from './design'
import { hairRig, installHairGuides } from './hairRig'
import { guideTrack } from './hairDynamics'

// Preserve the v1 settings read by earlier Companion exports. Other runtimes
// can read the constraints and materials independently of wardrobe presets.
export function writeCloth(root: Object3D, design: ClothSettings) {
  installHairGuides(root)
  root.userData.companionCloth = {
    version: 1,
    face: design.face,
    fabric: design.fabric ?? 'Cotton',
    breeze: design.breeze ?? 0
  }
  root.userData.companionClothSolver = buildClothData(root, design.face)
}

function settings(root: Object3D): Required<ClothSettings> {
  const data = root.userData.companionCloth
  if (data !== undefined) {
    if (
      !data ||
      data.version !== 1 ||
      !frameOf(data.face) ||
      !fabrics.includes(data.fabric) ||
      !Number.isFinite(data.breeze) ||
      data.breeze < 0 ||
      data.breeze > 100
    )
      throw new Error('Unsupported cloth settings. Export the avatar again in Studio.')
    return { face: data.face, fabric: data.fabric, breeze: data.breeze }
  }
  // Older Studio exports only have the bind pose. Infer the frame and let
  // the viewer choose the fabric and wind.
  const hips = root.getObjectByName('Hips'),
    eye = root.getObjectByName('LeftEye')
  if (!hips?.parent || !eye) throw new Error('Choose a rigged Studio avatar.')
  const y = hips.parent.worldToLocal(eye.getWorldPosition(new Vector3())).y
  return { face: y > 1.68 ? 'Greg' : 'Cara', fabric: 'Cotton', breeze: 0 }
}

// Attach before first render in bind pose. Strip only the Studio cloth morphs,
// leaving the head, visemes and skin intact. A live instance owns its geometry.
export function attachCloth(root: Object3D) {
  const config = settings(root)
  const recipe = root.userData.avatarWorkshop
  // Older portrait exports have only a bound skin. Newer ones identify
  // independent sleeve, torso and leg surfaces on the combined garment.
  const portrait = isRecipe(recipe) && !!recipe.portrait
  const garments: SkinnedMesh[] = []
  root.traverse((obj) => {
    if (isGarment(obj)) garments.push(obj)
  })
  if (portrait && !garments.some((m) => m.userData.workshopFabric?.cut === 'portrait')) config.fabric = 'Off'
  if (
    !garments.length ||
    garments.length > 3 ||
    new Set(garments.map((mesh) => mesh.name)).size !== garments.length ||
    !root.getObjectByName('Hips') ||
    garments.some((mesh) => {
      const { geometry: g, skeleton } = mesh
      return (
        !skeleton?.bones.length ||
        !g.index ||
        g.index.count > 600000 ||
        g.index.count % 3 !== 0 ||
        !(g.attributes.position?.array instanceof Float32Array) ||
        !g.attributes.position.count ||
        g.attributes.position.count > 60000 ||
        g.attributes.position.itemSize !== 3 ||
        g.attributes.position.array.length !== g.attributes.position.count * 3 ||
        g.attributes.normal?.count !== g.attributes.position.count ||
        g.attributes.normal.itemSize !== 3 ||
        g.attributes.skinIndex?.count !== g.attributes.position.count ||
        g.attributes.skinIndex.itemSize !== 4 ||
        g.attributes.skinWeight?.count !== g.attributes.position.count ||
        g.attributes.skinWeight.itemSize !== 4 ||
        !g.attributes.position.array.every(Number.isFinite) ||
        !g.attributes.normal.array.every(Number.isFinite) ||
        !g.attributes.skinWeight.array.every(Number.isFinite) ||
        g.index.array.some((i) => i >= g.attributes.position.count) ||
        g.attributes.skinIndex.array.some((i) => i >= skeleton.bones.length)
      )
    })
  )
    throw new Error('Choose a Studio avatar with skinned clothing.')
  const profile = readClothData(root, garments) ?? buildClothData(root, config.face)
  if (root.userData.companionScan?.strands) installHairGuides(root)
  // Validate dynamic guides before removing the recorded fallback.
  if (root.userData.companionHair !== undefined) hairRig(root)
  const recorded = new Set<string>()
  for (const mesh of garments) {
    mesh.frustumCulled = false
    const names = Object.keys(mesh.morphTargetDictionary ?? {})
    if (!names.length || !names.every((name) => /^Cloth_\d+$/.test(name))) continue
    recorded.add(mesh.name + '.morphTargetInfluences')
    // The Workshop mesh was renamed when the Studio rig was bound. Its
    // serialized fallback track may still carry the standalone name.
    if (portrait) recorded.add('Wardrobe.morphTargetInfluences')
    const g = mesh.geometry
    delete g.morphAttributes.position
    delete g.morphAttributes.normal
    mesh.morphTargetInfluences = undefined
    mesh.morphTargetDictionary = undefined
  }
  // Keep Studio's lower garments and hair active. Only the tagged surfaces
  // are delegated to the Workshop runtime, so the top never deforms twice.
  const fitted = new Set(garments.filter((mesh) => mesh.userData.workshopFabric?.mode === 'fitted'))
  const setup = () => cloth(root, config, profile, fitted)
  let solver = setup()
  // A Workshop drape is a separate indexed panel. Its live render copy is
  // transient, so inspection and re-export see just the original skinned mesh.
  let panel: ReturnType<typeof createFabric> | undefined
  const draped = fitted.size > 0 || !!root.getObjectByName('WorkshopCape') || !!root.getObjectByName('WorkshopApron')
  function detachPanel() {
    panel?.dispose()
    panel = undefined
  }
  return {
    get settings() {
      return { ...config }
    },
    get fabric() {
      return config.fabric
    },
    get breeze() {
      return config.breeze
    },
    // Filter each embedded clip before passing it to the animation mixer.
    liveClip(clip: AnimationClip) {
      return new AnimationClip(
        clip.name,
        clip.duration,
        clip.tracks.filter(
          (track) =>
            !recorded.has(track.name) &&
            !(root.userData.companionHair && guideTrack(track.name)) &&
            !(portrait && /^HairGuide\d+_\d+\.quaternion$/.test(track.name))
        ),
        clip.blendMode
      )
    },
    setFabric(value: Required<ClothSettings>['fabric']) {
      if (!fabrics.includes(value)) throw new Error('Unknown fabric.')
      solver?.restore()
      detachPanel()
      config.fabric = value
      solver = setup()
    },
    setBreeze(value: number) {
      if (!Number.isFinite(value)) return
      config.breeze = Math.max(0, Math.min(100, value))
      solver?.setBreeze(config.breeze)
    },
    update(seconds: number) {
      if (!Number.isFinite(seconds)) return
      solver?.update(seconds)
      if (draped && config.fabric !== 'Off') {
        panel ??= createFabric(root, config.fabric)
        if (seconds > 0) panel.update(seconds, config.breeze / 5)
        else if (portrait) panel.reset()
      }
    },
    reset() {
      detachPanel()
      solver?.restore()
    }
  }
}

// Run before any animation mixer or face-shape packing sees the imported rig.
// The Companion solver owns cloth, so no VRM springs are applied on top of it.
export function activateCloth(gltf: Pick<GLTF, 'scene' | 'animations'>) {
  const live = attachCloth(gltf.scene)
  gltf.animations = gltf.animations.map((clip) => live.liveClip(clip))
  return live
}

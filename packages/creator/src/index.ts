import { compactClothPlayback } from './clothPlayback'
import { prepareFittedExport } from './portableFabric'
import { sparseExpressions } from './realSparse'
import { buildPortrait, readyAvatar } from './real'
export { sparseExpressions }
export { readyAvatar } from './real'
import { Mesh, Scene, SkinnedMesh, type Skeleton, type AnimationClip } from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { rigCloth } from './cloth'
import { markStylizedTop, markPortraitOutfit, bakePortraitCloth } from './fabric'
import { addChair } from './chair'
import { buildBody } from './body'
import { buildHead } from './head'
import { buildCreature } from './creature'
import { wardrobe, finishMaterials } from './materials'
import { isRecipe, isCreature, combinedPack, creditForPacks, type Recipe } from './recipes'
import { bindVoiceClip, type VoiceTiming } from './humanVoice'
import { animationClips } from './motion'
export * from './recipes'
export * from './human'
export { bindVoiceClip, analyzeVoice, applyVoiceFrame, type VoiceTiming } from './humanVoice'
export * from './fabric'
export * from './motion'
import { registerHairSprings, bakeHairMotion } from './hairExport'
export { registerHairSprings, bakeHairMotion } from './hairExport'

export function createAvatar(recipe: Recipe) {
  if (!isRecipe(recipe)) throw new TypeError('Invalid Avatar Workshop recipe.')
  const scene = new Scene()
  scene.name = 'Workshop'
  scene.userData.avatarWorkshop = structuredClone(recipe)
  if (recipe.portrait) {
    buildPortrait(scene, recipe)
    markPortraitOutfit(scene, recipe.portrait.look)
  } else if (isCreature(recipe.family)) buildCreature(scene, recipe)
  else {
    const skeleton = buildBody(scene, recipe)
    buildHead(scene, recipe, skeleton)
    rigCloth(scene, recipe, skeleton)
    if (recipe.clothMotion) markStylizedTop(scene, recipe.clothMotion)
    const pack = combinedPack(recipe)
    if (pack) wardrobe(scene, recipe, skeleton, pack)
    if (recipe.seated) addChair(scene, recipe)
  }
  if (!recipe.portrait) finishMaterials(scene, recipe)
  scene.getObjectByName('Armature')!.scale.setScalar(1 + recipe.height * 0.0015)
  scene.updateMatrixWorld(true)
  return scene
}

export function disposeAvatar(scene: Scene) {
  const skeletons = new Set<Skeleton>()
  const maps = new Set<import('three').Texture>()
  scene.traverse((child) => {
    if (child instanceof Mesh) {
      child.geometry.dispose()
      for (const material of [child.material].flat()) {
        if (material.map) maps.add(material.map)
        if (material.normalMap) maps.add(material.normalMap)
        if (material.roughnessMap) maps.add(material.roughnessMap)
        material.dispose()
      }
    }
    if (child instanceof SkinnedMesh) skeletons.add(child.skeleton)
  })
  for (const map of maps) map.dispose()
  for (const s of skeletons) s.dispose()
  scene.removeFromParent()
}

export async function exportGlb(
  recipe: Recipe,
  animated: boolean | 'live' | 'portable' = false,
  voice?: VoiceTiming,
  customClip?: (scene: Scene) => AnimationClip,
  wind = 4,
): Promise<ArrayBuffer> {
  if (!Number.isFinite(wind) || wind < 0 || wind > 20) throw Error('Choose wind between 0 and 20.')
  const scene = createAvatar(recipe)
  try {
    await readyAvatar(scene)
    const exporter = new GLTFExporter()
    if (recipe.portrait) sparseExpressions(exporter)
    if (animated !== true && !isCreature(recipe.family)) registerHairSprings(exporter, recipe)
    if (recipe.pack) {
      const credit = creditForPacks(recipe)
      exporter.register((writer) => ({
        afterParse() {
          ;(writer as unknown as { json: { asset: { copyright: string } } }).json.asset.copyright =
            credit
        },
      }))
    }
    if (recipe.portrait) prepareFittedExport(scene, wind)
    const clips = animated ? animationClips(scene, recipe.portrait ? wind : 0) : []
    const builtIn = clips.length
    if (voice && animated) clips.push(bindVoiceClip(scene, voice, clips[0]))
    if (customClip && animated) clips.push(customClip(scene))
    // A runtime spring must own its guide rotation. Keep the underlying body and face clips.
    if (animated === 'live' || animated === 'portable') {
      for (const clip of clips)
        clip.tracks = clip.tracks.filter(
          (track) =>
            !/^(Hair(?:Bob\d+|Guide\d+|Left|Right|Crest|Fringe)|Hem_\d+)_\d+\.quaternion$/.test(
              track.name,
            ),
        )
    }
    if (recipe.portrait && (animated === true || animated === 'portable')) {
      if (animated === true)
        for (let i = builtIn; i < clips.length; i++) clips[i] = bakeHairMotion(scene, clips[i], wind)
      await bakePortraitCloth(scene, clips, wind)
      if (animated === 'portable') compactClothPlayback(scene, clips)
    }
    const result = await exporter.parseAsync(scene, {
      binary: true,
      trs: true,
      animations: clips,
    })
    if (!(result instanceof ArrayBuffer)) throw new Error('Binary export failed.')
    return result
  } finally {
    disposeAvatar(scene)
  }
}

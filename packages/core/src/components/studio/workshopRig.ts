import { isRecipe, usesOwnMotion } from '@ci-avatar/creator/recipes'
import { Bone, SkinnedMesh, type AnimationClip, type Group, type Skeleton } from 'three'

// Keep the standalone generator independent of the host's clothing and
// ground-contact conventions. The renamed meshes have no
// animation tracks in Workshop GLBs. Eye and mouth names stay intact.
const names: Record<string, string> = {
  Body: 'Wolf3D_Body',
  Footwear: 'Wolf3D_Outfit_Footwear',
  Top: 'Wolf3D_Outfit_Top',
  Wardrobe: 'Wolf3D_Outfit_Top',
  Bottom: 'Wolf3D_Outfit_Bottom'
}
// Standalone Workshop files transfer some of the pelvis influence to the
// hem. Studio uses a surface solver instead. Undo that transfer on the
// decoded copy before computing garment constraints or binding a take.
function restoreWaist(scene: Group, animations: AnimationClip[]) {
  const hips = scene.getObjectByName('Hips')
  if (!(hips instanceof Bone)) return
  const hem = new Set<Bone>()
  for (let i = 0; i < 12; i++) {
    let parent = hips
    for (let row = 0; row < 3; row++) {
      const joint = parent.children.find((node) => node.name === 'Hem_' + i + '_' + row)
      if (!(joint instanceof Bone) || joint.children.length !== (row === 2 ? 0 : 1)) return
      hem.add(joint)
      parent = joint
    }
  }
  const palettes = new Map<Skeleton, SkinnedMesh[]>()
  scene.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return
    const meshes = palettes.get(node.skeleton) ?? []
    meshes.push(node)
    palettes.set(node.skeleton, meshes)
  })
  for (const [skin, meshes] of palettes) {
    if (!skin.bones.some((b) => hem.has(b))) continue
    const keep = skin.bones.map((b) => !hem.has(b))
    const pelvis = skin.bones.indexOf(hips)
    if (pelvis < 0) throw new Error('Missing Workshop waist joint.')
    let slot = 0
    const remap = keep.map((retain) => (retain ? slot++ : -1))
    const geometries = new Set(meshes.map((mesh) => mesh.geometry))
    for (const geometry of geometries) {
      const { skinIndex, skinWeight } = geometry.attributes
      for (let i = 0; i < skinIndex.count; i++) {
        let waist = -1
        for (let j = 0; j < 4; j++) {
          const old = skinIndex.getComponent(i, j)
          const target = keep[old] ? old : pelvis
          if (old >= keep.length) throw new Error('Invalid Workshop skin joint.')
          if (target === pelvis && waist >= 0) {
            skinWeight.setComponent(i, waist, skinWeight.getComponent(i, waist) + skinWeight.getComponent(i, j))
            skinWeight.setComponent(i, j, 0)
            skinIndex.setComponent(i, j, 0)
          } else {
            if (target === pelvis) waist = j
            skinIndex.setComponent(i, j, remap[target])
          }
        }
      }
    }
    skin.bones = skin.bones.filter((_, i) => keep[i])
    skin.boneInverses = skin.boneInverses.filter((_, i) => keep[i])
    skin.init()
  }
  for (const bone of hem) bone.removeFromParent()
  const retired = new Set(Array.from(hem, (bone) => bone.name))
  for (const clip of animations) clip.tracks = clip.tracks.filter((track) => !retired.has(track.name.split('.')[0]))
}

export function studioRig(scene: Group, animations: AnimationClip[] = []) {
  const recipe = scene.userData.avatarWorkshop
  if (!isRecipe(recipe)) return
  if (recipe.clothMotion && !usesOwnMotion(recipe)) restoreWaist(scene, animations)
  for (const [from, to] of Object.entries(names)) {
    const node = scene.getObjectByName(from)
    if (node?.type === 'SkinnedMesh' && !scene.getObjectByName(to)) node.name = to
  }
}

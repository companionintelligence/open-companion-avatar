import { isRecipe, usesOwnMotion, creditForPacks } from '@ci-avatar/creator/recipes'
import {
  Bone,
  Color,
  Scene,
  Vector3,
  SkinnedMesh,
  type AnimationClip,
  type Object3D,
  type MeshStandardMaterial,
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { forgetFile, freeModel } from '../scene/avatar/modelMemory'
import { bakeCloth, clothTest } from './bakeCloth'
import { attachCloth, writeCloth } from './liveCloth'
import type { ClothSettings } from './cloth'
import type { Chain } from './springRig'
import { openRig } from './importRig'
import { bindRigTakes } from './previewRig'
import { compactFaceTargets } from './scanMorphBuffer'
import { bakeHair } from './hairDynamics'
import { animateFace, type FaceTake } from './faceTake'
import { assemble } from './assemble'
import { retarget } from './retarget'
import type { Performance } from './motionInference'
import type { Design } from './design'

// glTF baseColorFactor cannot exceed 1. Bake gains that lighten a painted complexion into the texture.
function bakeTint({ color, map }: MeshStandardMaterial) {
  if (!map || Math.max(color.r, color.g, color.b) <= 1) return
  const image = map.image as ImageBitmap
  const canvas = document.createElement('canvas')
  const width = (canvas.width = image.width)
  const height = (canvas.height = image.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  const rgba = ctx.getImageData(0, 0, width, height)
  const pixels = rgba.data
  const pixel = new Color()
  for (let i = 0; i < pixels.length; i += 4) {
    pixel
      .setRGB(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255)
      .convertSRGBToLinear()
      .multiply(color)
      .convertLinearToSRGB()
    pixels[i] = pixel.r * 255
    pixels[i + 1] = pixel.g * 255
    pixels[i + 2] = pixel.b * 255
  }
  ctx.putImageData(rgba, 0, 0)
  color.set(0xffffff)
  map.image = canvas
  image.close?.()
}

// Keep scale on the skeleton. A glTF skinned node gets its transform exclusively
// from the joints. Nesting it below the scaled armature confuses some importers.
export function prepareExport(scene: Scene, design?: Design) {
  const parts: SkinnedMesh[] = []
  const empty: Object3D[] = []
  scene.traverse((node) => {
    if (node instanceof SkinnedMesh) parts.push(node)
    else if (node.type === 'Object3D' && !node.name && !node.children.length) empty.push(node)
  })
  empty.forEach((node) => node.removeFromParent())
  for (const part of parts) {
    scene.add(part)
    const g = part.geometry
    const { skinIndex, skinWeight, normal } = g.attributes
    for (let i = 0; i < skinIndex.count; i++)
      for (let j = 0; j < 4; j++) {
        if (skinWeight.getComponent(i, j) === 0) skinIndex.setComponent(i, j, 0)
      }
    const material = part.material as MeshStandardMaterial
    if (part.name === 'Studio_Cape') g.deleteAttribute('uv')
    // glTF stores either BLEND or MASK. A cutout keeps the hairline from
    // casting an opaque dome-shaped shadow across the eyes in other viewers.
    if (part.name === 'Studio_Hair') {
      material.transparent = false
      material.alphaTest = 0.38
    }
    if (material.normalMap && !g.hasAttribute('tangent') && g.index && g.attributes.uv) {
      g.computeTangents()
      const tangent = g.attributes.tangent
      const n = new Vector3(),
        t = new Vector3()
      // Collapsed UVs have no unique tangent. Complete an orthogonal basis.
      for (let i = 0; i < tangent.count; i++) {
        if (t.fromBufferAttribute(tangent, i).lengthSq() > 0.99) continue
        n.fromBufferAttribute(normal, i)
        if (Math.abs(n.y) < 0.9) t.set(0, 1, 0)
        else t.set(1, 0, 0)
        t.cross(n).normalize()
        tangent.setXYZW(i, t.x, t.y, t.z, 1)
      }
    }
    bakeTint(material)
  }
  if (design) writeCloth(scene, design)
}

// Imported portable GLBs already skin their garments to these secondary
// joints. Reuse the actual bones so the writer can map their new node indices.
// Recorded exports retain the same rig but omit the spring extension.
function existingChains(root: Scene) {
  if (root.userData.companionSpringRig?.version !== 1)
    throw new Error('Unsupported Studio spring rig.')
  const chains: Chain[] = []
  root.traverse((node) => {
    if (!(node instanceof Bone) || !/^(Cape|Shirt|Trouser)_.+_0$/.test(node.name)) return
    const name = node.name.slice(0, -2)
    const cape = name.startsWith('Cape_')
    const joints = [node]
    while (joints.length < (cape ? 5 : 2)) {
      const child = joints[joints.length - 1].children.find(
        (c) => c.name === name + '_' + joints.length,
      )
      if (!(child instanceof Bone)) throw new Error('Missing joint in Studio spring rig.')
      joints.push(child)
    }
    chains.push({ name, cape, joints })
  })
  if (!chains.length) throw new Error('Missing Studio spring rig.')
  return chains
}

// The finger motion travels with both the offline player and the GLB.
// Keep the model's own credit separate from the optional animation credit.
// https://github.com/kevintngo/handcraft/blob/main/LICENSE
const fingerCredit = `Handcraft finger animation · https://github.com/kevintngo/handcraft
MIT License

Copyright (c) 2026 Kevin Ngo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.`

function creditFor(copyright: string | undefined, motion?: Performance | 'cloth') {
  if (!motion || motion === 'cloth' || (!motion.fingers?.Left && !motion.fingers?.Right))
    return copyright
  if (copyright?.includes(fingerCredit)) return copyright
  return copyright ? copyright + '\n\n' + fingerCredit : fingerCredit
}

async function encodeModel(
  root: Scene,
  settings: ClothSettings,
  animations: AnimationClip[],
  portable: boolean,
  maxTextureSize: number,
  attribution: { copyright?: string; extras?: unknown },
  extras?: unknown,
) {
  // glTF adds a leading underscore to application-specific attributes.
  // Strip it on this disposable copy so re-export keeps the same semantic.
  root.traverse((part) => {
    if (!(part instanceof SkinnedMesh)) return
    const g = part.geometry
    if (!g.attributes._splat) return
    g.setAttribute('splat', g.attributes._splat)
    g.deleteAttribute('_splat')
    root.userData.companionSplats = {
      version: 1,
      attribute: '_SPLAT',
      binding: 'triangle-centroid',
      appearance: 'azimuth-rgb',
      support: 'blue-high-byte',
    }
  })
  const exporter = new GLTFExporter()
  if (portable && settings.fabric !== 'Off' && !root.userData.avatarWorkshop?.portrait) {
    const { addSpringRig, registerSpringRig } = await import('./springRig')
    if (root.userData.companionSpringRig)
      registerSpringRig(root, settings, exporter, existingChains(root))
    else addSpringRig(root, settings, exporter)
  }
  if (isRecipe(root.userData.avatarWorkshop)) {
    const { registerHairSprings, bakeHairMotion, sparseExpressions } =
      await import('@ci-avatar/creator')
    if (root.userData.avatarWorkshop.portrait) sparseExpressions(exporter)
    if (animations.length)
      animations = animations.map((clip) => bakeHairMotion(root, clip, (settings.breeze ?? 0) / 5))
    else registerHairSprings(exporter, root.userData.avatarWorkshop)
  }
  exporter.register((writer) => ({
    beforeParse() {
      // GLTFWriter does not expose its JSON in the type declarations.
      const { json } = writer as unknown as {
        json: { asset: Record<string, unknown>; extras?: unknown }
      }
      if (attribution.copyright) json.asset.copyright = attribution.copyright
      if (attribution.extras !== undefined) json.asset.extras = attribution.extras
      if (extras !== undefined) json.extras = extras
    },
  }))
  const result = await exporter.parseAsync(root, {
    binary: true,
    trs: true,
    maxTextureSize,
    animations,
  })
  if (!(result instanceof ArrayBuffer)) throw new Error('Expected binary glTF.')
  return new Blob([root.userData.companionScan ? compactFaceTargets(result) : result], {
    type: 'model/gltf-binary',
  })
}

export async function exportScan(
  root: Scene,
  views: number,
  facialDepth: boolean,
  matches: number,
  hands = 0,
  locks = 0,
  faceViews = 0,
  closeup = false,
  detailViews = 0,
  viewChecks?: import('./scanChecks').ViewCheck[],
  closeups = closeup ? 1 : 0,
) {
  // The legacy cloth scale key selects metre-scale collider offsets only.
  const settings: ClothSettings = { face: 'Greg', fabric: 'Cotton', breeze: 0 }
  root.userData.companionScan = {
    version: 1,
    views,
    facialDepth,
    matches,
    hands,
    locks,
    faceViews,
    viewChecks,
    closeup,
    closeups,
    detailViews,
    strands: root.getObjectByName('Studio_Strands') ? locks : 0,
    method: 'multi-view surface nets',
  }
  prepareExport(root)
  writeCloth(root, settings)
  return encodeModel(root, settings, [], true, 4096, {})
}

// true is the unrecorded spring rig, false is a full recording. Compact
// recordings retain the live panel solver data but leave springs off so an
// ordinary viewer can never apply two cloth poses to the same surface.
type ClothExport = boolean | 'compact'

/** Rebuild in bind pose. The live preview packs its facial morphs on the GPU and may be mid-gesture. */
export async function exportModel(
  design: Design,
  motion?: Performance | 'cloth',
  progress?: (fraction: number) => void,
  portable: ClothExport = motion === undefined,
) {
  if (design.workshop && usesOwnMotion(design.workshop)) {
    if (motion) throw new Error('Choose an animation for this rig in Avatar Workshop.')
    const { exportGlb } = await import('@ci-avatar/creator')
    return new Blob([await exportGlb(design.workshop)], {
      type: 'model/gltf-binary',
    })
  }
  const { gltf } = await assemble(design)
  const root = new Scene()
  root.add(gltf.scene)
  try {
    forgetFile(gltf)
    const animations = []
    if (motion) {
      const clip = motion === 'cloth' ? clothTest(root) : retarget(motion, root)
      animations.push(
        portable === true && !design.workshop?.portrait
          ? clip
          : await bakeCloth(root, design, clip, progress, portable === 'compact'),
      )
    }
    if (design.workshop) root.userData.avatarWorkshop = design.workshop
    prepareExport(root, design)
    return await encodeModel(
      root,
      design,
      animations,
      portable === true,
      design.workshop?.portrait || design.fit?.offsets ? 2048 : 1024,
      {
        copyright: creditFor(
          design.workshop
            ? design.workshop.pack
              ? creditForPacks(design.workshop)
              : undefined
            : 'Ready Player Me. Adapted in Companion Avatar studio (shape, parts and colors). CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/',
          motion,
        ),
      },
    )
  } finally {
    freeModel(root)
  }
}

// Start from a fresh bind-pose copy. Replacing a take must leave the open
// preview, its mixer, its accumulated cloth state and the input file intact.
export async function exportTake(
  file: File,
  motion: Performance | File | undefined,
  progress?: (fraction: number) => void,
  portable: ClothExport = false,
  faceTake?: FaceTake,
): Promise<Blob> {
  const gltf = await openRig(file)
  const root = new Scene()
  try {
    const live = attachCloth(gltf.scene)
    live.reset()
    const settings = live.settings
    root.name = gltf.scene.name
    root.userData = gltf.scene.userData
    root.add(...gltf.scene.children.slice())
    if (!root.userData.companionClothSolver) writeCloth(root, settings)
    let clip: AnimationClip
    let copyright = gltf.asset.copyright
    if (!motion) {
      if (!faceTake) throw new Error('Choose a motion or a facial performance.')
      clip = animateFace(root, faceTake)
    } else if (motion instanceof File) {
      const source = await openRig(motion)
      try {
        clip = bindRigTakes(source, root)[0]
        if (clip.duration > 120)
          throw new RangeError('Choose an animation up to two minutes long to record cloth.')
        if (source.asset.copyright && !copyright?.includes(source.asset.copyright))
          copyright = [copyright, source.asset.copyright].filter(Boolean).join('\n\n')
      } finally {
        freeModel(source.scene)
      }
    } else {
      clip = retarget(motion, root)
      copyright = creditFor(copyright, motion)
    }
    if (motion && faceTake) clip = animateFace(root, faceTake, clip)
    const portrait = root.userData.avatarWorkshop?.portrait
    let take = clip
    if (portable !== true || portrait) {
      take = await bakeCloth(root, settings, clip, progress, portable === 'compact')
      if (!portrait) take = await bakeHair(root, take, settings.breeze)
    }
    return await encodeModel(
      root,
      settings,
      [take],
      portable === true,
      Infinity,
      { ...gltf.asset, copyright },
      gltf.parser.json.extras,
    )
  } finally {
    freeModel(root)
    freeModel(gltf.scene)
  }
}

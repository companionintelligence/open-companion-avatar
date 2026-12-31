import {
  Color,
  MathUtils,
  type BufferGeometry,
  type MeshStandardMaterial,
  type Object3D,
  type SkinnedMesh
} from 'three'
import { studioRig } from './workshopRig'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { dynamicNormals } from './normals'
import { addCape } from './cape'
import { paintFace, eyes } from './surface'
import { AvatarOptions } from '../scene/avatar/AvatarOptions'
import { keepSkinCovered } from '../scene/avatar/coveredSkin'
import { freeModel } from '../scene/avatar/modelMemory'
import { frameOf, isDesign, scales, skinTones, type Design, type Face, type Outfit } from './design'

type Part = SkinnedMesh<BufferGeometry, MeshStandardMaterial>
type Model = Face | Outfit
const partsOf = (root: Object3D) => {
  const parts: Part[] = []
  root.traverse((obj) => {
    if ((obj as Part).isSkinnedMesh) parts.push(obj as Part)
  })
  return parts
}

// Reference albedo samples for the head and hands of each bundled Ready Player Me model.
// Preserve painted detail while bringing the two maps to the same skin tone.
const complexion: Record<Model, [string, string]> = {
  Cara: ['#95624a', '#945940'],
  Brit: ['#6a3829', '#663524'],
  Ash: ['#926b5f', '#95695d'],
  Courtney: ['#8c6559', '#8b5f52'],
  Ashley: ['#e19b81', '#e3997e'],
  Tess: ['#b47254', '#b66e50'],
  Greg: ['#b98169', '#b7785e'],
  Noor: ['#7e5c4c', '#7d5847'],
  Brad: ['#644a43', '#64473f'],
  Toby: ['#d09a88', '#cf9280'],
  Trevor: ['#d09a88', '#cf9280']
}

function dyeChannel(name: string): 'top' | 'bottom' | 'shoes' | 'hairColor' | undefined {
  if (name.includes('Hair')) return 'hairColor'
  if (name.includes('Outfit_Top') || name === 'Studio_Cape') return 'top'
  if (name.includes('Outfit_Bottom')) return 'bottom'
  if (name.includes('Outfit_Footwear')) return 'shoes'
}

// Remove the original dye once. Simply multiplying a blue shirt by red makes it nearly black.
// Keep folds, cutouts, normal maps, roughness and stitching. Never edit a cached catalogue model.
function prepareFabric({ map }: MeshStandardMaterial) {
  const image = map?.image as ImageBitmap | undefined
  if (!map || !image?.width) return
  const canvas = document.createElement('canvas')
  const ratio = Math.min(1, 1024 / Math.max(image.width, image.height))
  const w = (canvas.width = Math.round(image.width * ratio))
  const h = (canvas.height = Math.round(image.height * ratio))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h)
  const data = pixels.data
  const histogram = new Uint32Array(256)
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    const value = Math.max(data[i], data[i + 1], data[i + 2])
    data[i] = value
    if (data[i + 3] > 127 && value > 10) {
      histogram[value]++
      count++
    }
  }
  let p = 0
  for (let remaining = count * 0.8; p < 255 && remaining > 0; p++) remaining -= histogram[p]
  const gain = 205 / Math.max(28, p)
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = data[i] * gain
  ctx.putImageData(pixels, 0, 0)
  map.image = canvas
  map.needsUpdate = true
  image.close?.()
}

// The same continuous displacement field on each adjoining surface, including eyes and eyewear.
// The original positions are kept for the editor so reversing a slider is lossless.
function shape(part: Part, rest: Float32Array, design: Design) {
  const position = part.geometry.attributes.position
  const eye = frameOf(design.face).eyes
  const face = /Head|Teeth|Eye|Hair|Glasses/.test(part.name)
  for (let i = 0; i < position.count; i++) {
    const x = rest[3 * i],
      y = rest[3 * i + 1],
      z = rest[3 * i + 2]
    const dy = y - eye
    if (face) {
      const side = Math.abs(x)
      const width = design.width * 0.0012 * MathUtils.smoothstep(dy, -0.164, -0.07)
      const jaw = design.jaw * 0.0022 * Math.exp(-(((dy + 0.081) / 0.033) ** 2))
      const spacing =
        design.spacing *
        0.000042 *
        Math.sign(x) *
        MathUtils.smoothstep(side, 0.005, 0.018) *
        (1 - MathUtils.smoothstep(side, 0.05, 0.076)) *
        (1 - MathUtils.smoothstep(Math.abs(dy), 0.016, 0.042)) *
        MathUtils.smoothstep(z, 0.04, 0.078)
      const nose =
        part.name === 'Wolf3D_Head'
          ? design.nose *
            0.000105 *
            Math.exp(-((x / 0.016) ** 2 + ((dy + 0.034) / 0.016) ** 2)) *
            MathUtils.smoothstep(z, 0.091, 0.114)
          : 0
      let horizontal = x * (1 + width + jaw) + spacing
      let vertical = y
      const f = design.fit
      if (f) {
        const front = MathUtils.smoothstep(z, 0.047, 0.103)
        const falloff = (dx: number, dy: number) => front * Math.exp(-(dx * dx + dy * dy))
        const mouth = falloff(x / 0.037, (dy + 0.069) / 0.017)
        const brow = falloff((side - 0.035) / 0.028, (dy - 0.021) / 0.012)
        const eyeSize = falloff((side - 0.033) / 0.022, dy / 0.014) * f.eyeSize * 0.0015
        horizontal +=
          x * (mouth * f.mouthWidth * 0.0025 + falloff(x / 0.024, (dy + 0.043) / 0.014) * f.noseWidth * 0.003) +
          (x - Math.sign(x) * 0.033) * eyeSize
        vertical +=
          dy * eyeSize -
          brow * f.browLevel * 0.000072 +
          mouth * ((dy + 0.069) * f.lipHeight * 0.0035 - f.mouthLevel * 0.000069) -
          f.chin * 0.00009 * front * MathUtils.smoothstep(-dy, 0.062, 0.113)
      }
      position.setXYZ(i, horizontal, vertical, z + nose)
    } else {
      const amount =
        design.build *
        0.0016 *
        MathUtils.smoothstep(y, 0.49, 0.96) *
        (1 - MathUtils.smoothstep(dy, -0.36, -0.16)) *
        (1 - MathUtils.smoothstep(Math.abs(x), 0.17, 0.34))
      position.setXYZ(i, x * (1 + amount), y, z * (1 + amount))
    }
  }
  position.needsUpdate = true
  part.frustumCulled = false
}

export const stature = (d: Design) => 1 + (d.workshop ? d.workshop.height * 0.0015 : d.height * 0.001)

async function prepare(gltf: GLTF, design: Design) {
  if (design.fit?.body) {
    const { tailor } = await import('./bodyFit')
    tailor(partsOf(gltf.scene), design)
  }
  const maps = design.fit?.body?.fabricMaps
  const paintFabric = maps && (await import('./fabricMaps')).fabricPainter(maps)
  const shirt = !paintFabric && design.fit?.body?.shirt ? await import('./shirt') : undefined
  const portrait = design.fit?.offsets ? await import('./photograph') : undefined
  const detail = portrait ? await portrait.expandPortrait(design.fit!.pixels) : undefined
  const deform = portrait?.portraitShape(design.face, design.fit!.offsets!)
  const parts = partsOf(gltf.scene).map((part) => {
    const dye = dyeChannel(part.name)
    if (dye && part.name !== 'Studio_Hair') prepareFabric(part.material)
    const gain = dye && dye !== 'hairColor' && part.name !== 'Studio_Cape' ? paintFabric?.(part, dye) : undefined
    if (shirt && dye === 'top' && part.name !== 'Studio_Cape')
      shirt.paintShirt(part.geometry, part.material, design.fit!.body!.shirt!, frameOf(design.face).eyes - 0.2)
    if (part.name === 'Wolf3D_Head' && design.fit)
      paintFace(part.geometry, part.material, design, complexion[design.face][0], detail)
    const rest = Float32Array.from(part.geometry.attributes.position.array)
    if (deform && /Head|Teeth|Eye|Glasses/.test(part.name)) deform(rest)
    const normals =
      (deform && part.name === 'Wolf3D_Head') || (design.fit?.body && /Body|Outfit|Cape/.test(part.name))
        ? dynamicNormals(part.geometry)
        : undefined
    return { part, dye, rest, normals, gain }
  })
  const armature = gltf.scene.getObjectByName('Armature')!
  const originalScale = armature.scale.clone()
  const eye = parts.find(({ part }) => part.name === 'EyeLeft')?.part
  let tintEyes: ReturnType<typeof eyes>
  let previous: Design | undefined
  const style = (d: Design) => {
    const reshape = scales.some((key) => key !== 'height' && d[key] !== previous?.[key])
    if (detail && !previous) {
      for (const { part } of parts) if (part.name.startsWith('Eye')) part.material.color.setScalar(0.63)
    }
    if (eye && d.iris !== previous?.iris) {
      tintEyes ??= eyes(eye.material)
      tintEyes?.(d.iris)
    }
    armature.scale.copy(originalScale).multiplyScalar(stature(d))
    for (const { part, dye, rest, normals, gain } of parts) {
      const color = part.material.color
      if (dye) {
        color.set(d[dye])
        if (gain) color.multiply(gain)
      }
      if (part.name === 'Wolf3D_Head' || part.name === 'Wolf3D_Body') {
        const base = part.name === 'Wolf3D_Head' ? complexion[d.face][0] : complexion[d.outfit][1]
        const ref = new Color(base)
        color.set(d.tone ?? skinTones[d.skin]).multiplyScalar(0.65)
        color.setRGB(color.r / ref.r, color.g / ref.g, color.b / ref.b)
      }
      if (reshape) {
        shape(part, rest, d)
        normals?.update()
      }
    }
    previous = d
    gltf.scene.updateMatrixWorld(true)
  }
  return { gltf, style }
}

export function partsKey(d: Design) {
  if (d.workshop) return JSON.stringify(d.workshop)
  return [d.face, d.hair, d.outfit, d.glasses, !!d.cape].join('/')
}

type Load = (loader: GLTFLoader, path: string) => Promise<GLTF>

export async function assemble(d: Design, load: Load = (loader, path) => loader.loadAsync(path)) {
  const group = frameOf(d.face)
  if (!group || !isDesign({ ...d, name: 'Preview' })) throw new Error('Invalid avatar design.')
  if (d.workshop) {
    const { exportGlb } = await import('@ci-avatar/creator')
    // Studio's standing rig is driven by its own garment solver. Preserve original controls for Workshop exports.
    const recipe = d.workshop
    const gltf = await new GLTFLoader().parseAsync(
      await exportGlb(recipe.clothMotion && !recipe.seated ? { ...recipe, clothMotion: 0 } : recipe),
      ''
    )
    gltf.scene.userData.avatarWorkshop = recipe
    studioRig(gltf.scene)
    return { gltf, style: (_design: Design) => {} }
  }
  const sources = new Set<Model>([d.outfit, d.face])
  if (d.hair !== 'none' && d.hair !== 'photo') sources.add(d.hair)
  if (d.glasses) sources.add(group.glasses)
  const owner = (name: string) => {
    if (name.includes('Hair')) return d.hair
    if (name.includes('Glasses')) return d.glasses && group.glasses
    if (/Head|Eye|Teeth/.test(name)) return d.face
    return d.outfit
  }
  // Don't decode the rest of a model and its textures just to borrow one part.
  const results = await Promise.allSettled(
    [...sources].map((key) => {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      loader.register((parser) => ({
        name: 'studio-parts',
        beforeRoot() {
          for (const node of parser.json.nodes) {
            if (node.mesh !== undefined && owner(node.name) !== key) {
              delete node.mesh
              delete node.skin
              delete node.name
            }
          }
          return null
        }
      }))
      return load(loader, AvatarOptions[key])
    })
  )
  const models = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  try {
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
    const [base, ...donors] = models
    const body = partsOf(base.scene).find((part) => part.name === 'Wolf3D_Body')!
    for (const model of donors) {
      for (const part of partsOf(model.scene)) {
        if (part.skeleton.bones.some((joint, i) => joint.name !== body.skeleton.bones[i]?.name))
          throw new Error('Incompatible avatar skeleton.')
        body.parent!.add(part)
        part.bind(body.skeleton, body.bindMatrix)
      }
    }
    keepSkinCovered(base.scene)
    if (d.hair === 'photo') {
      const { addPhotoHair } = await import('./photoHair')
      addPhotoHair(body, d.face, d.fit!.hairMap!, d.fit!.hairViews)
    }
    if (d.cape) addCape(body, d)
    const avatar = await prepare(base, d)
    avatar.style(d)
    return avatar
  } catch (error) {
    for (const model of models) freeModel(model.scene)
    throw error
  }
}

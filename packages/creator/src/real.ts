import {
  DoubleSide,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  SkinnedMesh,
  Texture,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three'
import { humanForm, type Part } from './realBody'
import { bindPortraitShoes } from './realMotion'
import { realExpressions } from './realExpressions'
import { realAccessories } from './realAccessories'
import { realHair } from './realHair'
import { softenSkin } from './realSkinScatter'
import { animateSkinNormals } from './realSkinNormals'
import { portraitSurface, refineSkin, skinRoughness } from './realSkin'
import { applyPortraitBake, readPortraitPatch } from './portraitBake'
import { paintMakeup } from './realMakeup'
import { complexionNames, skinSources, shoeStyle } from './portraits'
import type { Recipe } from './types'
import maps from '../real/skins/maps.json'

const looks = {
  denim: 'male_casualsuit01',
  shirt: 'male_casualsuit03',
  winter: 'male_casualsuit05',
  tailoring: 'male_elegantsuit01',
  tee: 'female_casualsuit01',
  skirt: 'female_elegantsuit01',
} as const
const loading = new WeakMap<Scene, Promise<void>>()
const decoded = new Map<string, Promise<HTMLImageElement>>()
function image(src: string) {
  let ready = decoded.get(src)
  if (!ready) {
    const img = new Image()
    img.src = src
    ready = img.decode().then(() => img)
    if (decoded.size >= 12) decoded.delete(decoded.keys().next().value!)
    decoded.set(src, ready)
  }
  return ready
}
export async function readyAvatar(scene: Scene) {
  await loading.get(scene)
}

export function buildPortrait(scene: Scene, r: Recipe) {
  const p = r.portrait!
  const promises: Promise<void>[] = []
  const photo =
    p.identity && typeof Image !== 'undefined'
      ? readPortraitPatch(p.identity.skin).then(portraitSurface)
      : undefined
  function texture(src: string, normal = false, skin = false) {
    if (typeof Image === 'undefined') return null
    const map = new Texture()
    if (!normal) map.colorSpace = SRGBColorSpace
    map.anisotropy = 4
    promises.push(
      Promise.all([image(src), skin ? photo : undefined]).then(([img, patch]) => {
        if (skin) {
          const c = document.createElement('canvas')
          c.width = c.height = 2048
          const ctx = c.getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(img, 0, 0)
          if (!normal && p.identity && patch) applyPortraitBake(ctx, p.identity.skin, patch.pixels)
          if (!normal) paintMakeup(ctx, r)
          refineSkin(ctx, normal, patch, r.age, complexionNames.indexOf(p.complexion))
          map.image = c
        } else map.image = img
        map.needsUpdate = true
      }),
    )
    return map
  }
  const { skeleton, points, body, fit } = humanForm(scene, r)
  function add(name: string, g: BufferGeometry, material: MeshStandardMaterial) {
    const mesh = new SkinnedMesh(g, material)
    mesh.name = name
    mesh.bind(skeleton)
    mesh.frustumCulled = false
    if (material.normalMap) g.computeTangents()
    scene.add(mesh)
    return mesh
  }
  function wear(id: Part, shoes = false) {
    const piece = fit(id)
    if (shoes) bindPortraitShoes(piece.geometry, skeleton)
    if (shoes && p.look !== 'skirt') {
      const g = piece.geometry,
        y = g.attributes.position
      const foot = skeleton.getBoneByName('LeftFoot')!.getWorldPosition(new Vector3()).y
      // Tuck the sock into full-length trousers.
      for (let i = 0; i < y.count; i++)
        if (y.getY(i) > foot) y.setY(i, foot + (y.getY(i) - foot) * 0.58)
    }
    const material = new MeshStandardMaterial({
      name: id,
      roughness: shoes ? 0.6 : 0.84,
      map: texture(piece.map),
      normalMap: piece.normal ? texture(piece.normal, true) : null,
      normalScale: new Vector2(0.47, 0.47),
      color: shoes ? r.shoes : r.top,
      side: DoubleSide,
    })
    add(shoes ? 'Footwear' : 'Wardrobe', piece.geometry, material)
  }
  wear(looks[p.look])
  const dress = shoeStyle(p) === 'dress'
  wear(dress ? 'shoes03' : 'shoes04', true)
  const { geometry, ids } = body()
  const time = r.age ?? 0
  const key =
    (time < 36 ? 'young' : time < 74 ? 'middleage' : 'old') +
    '_' +
    skinSources[complexionNames.indexOf(p.complexion)]
  const textures: Record<string, string> = maps
  const surface = photo ? null : skinRoughness()
  const skin = new MeshPhysicalMaterial({
    name: 'Complexion',
    map: texture(textures[key], false, true),
    normalMap: texture(textures[key + '.normal'], true, true),
    normalScale: new Vector2(0.54, 0.54),
    ior: 1.45,
    sheen: 0.067,
    sheenColor: 0xf7b68f,
    sheenRoughness: 0.83,
    roughness: surface || photo ? 1 : 0.61,
    roughnessMap: surface,
    metalnessMap: surface,
    color: r.skin,
  })
  softenSkin(skin)
  if (photo)
    promises.push(
      photo.then(({ roughness }) => {
        skin.roughnessMap = skin.metalnessMap = skinRoughness(roughness)
        skin.needsUpdate = true
      }),
    )
  const extra = realExpressions(
    geometry,
    ids,
    points,
    skeleton,
    r.iris,
    r.hairColor,
    r.eyeliner,
    p.brow,
    true,
    time,
  )
  skin.vertexColors = !!geometry.attributes.color
  animateSkinNormals(geometry)
  scene.add(...extra)
  add('Expression', geometry, skin)
  const head = skeleton.getBoneByName('Head')!
  realHair(head, points, p.cut, r.hairColor, scene)
  realAccessories(head, points, r)
  loading.set(
    scene,
    Promise.all(promises).then(() => {}),
  )
}

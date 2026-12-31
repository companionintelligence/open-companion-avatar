import {
  ImageBitmapLoader,
  Mesh,
  SkinnedMesh,
  MeshStandardMaterial,
  Texture,
  TextureLoader,
  type Object3D
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { lightRibbons, reduceHead, triangles, type Detail } from './budget.ts'
import { portraitHead } from './body.ts'

const mib = 1024 * 1024
function requirePack(test: unknown): asserts test {
  if (!test) throw Error('Choose a self-contained V4 GLB with embedded buffers and textures.')
}

// An offline-prepared pack contains the exact output of Mobile / XR reduction.
// A marker alone is never sufficient to bypass the normal import limits.
export const mobileProfile = 'companion.portrait.mobile.v1'

export function checkGLB(bytes: ArrayBuffer) {
  return inspectGLB(bytes).sizes
}

export function inspectGLB(bytes: ArrayBuffer) {
  requirePack(bytes.byteLength >= 28 && bytes.byteLength <= 96 * mib)
  const view = new DataView(bytes)
  const at = (i: number) => view.getUint32(i, true)
  const end = 20 + at(12)
  requirePack(
    at(0) === 0x46546c67 &&
      at(4) === 2 &&
      at(8) === bytes.byteLength &&
      at(16) === 0x4e4f534a &&
      end <= 4 * mib &&
      end % 4 === 0 &&
      end + 8 < bytes.byteLength &&
      at(end + 4) === 0x004e4942 &&
      end + 8 + at(end) === bytes.byteLength
  )
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, end - 20)), (key, value) => {
    if (key.toLowerCase() === 'uri' || key === '__proto__' || key === 'url')
      throw Error('Only embedded, unpacked V4 files are supported.')
    return value
  })
  requirePack(
    meta.asset?.version === '2.0' &&
      meta.buffers?.length === 1 &&
      meta.buffers[0].byteLength <= at(end) &&
      meta.nodes?.length <= 512 &&
      meta.meshes?.length <= 48 &&
      meta.skins?.length === 1 &&
      meta.accessors?.length <= 1024 &&
      (meta.images?.length ?? 0) <= 16 &&
      (meta.extensionsUsed ?? []).every((ext: string) => ext === 'KHR_materials_specular')
  )
  let total = 0
  for (const attr of meta.accessors) {
    total += attr.count
    requirePack(
      Number.isInteger(attr.count) && attr.count > 0 && attr.count <= 4_000_000 && total <= 16_000_000
    )
    const sparse = attr.sparse
    if (sparse) {
      requirePack(
        attr.componentType === 5126 &&
          attr.type === 'VEC3' &&
          Number.isInteger(sparse.count) &&
          sparse.count > 0 &&
          sparse.count <= attr.count &&
          Number.isInteger(sparse.indices?.bufferView) &&
          Number.isInteger(sparse.values?.bufferView)
      )
    } else requirePack(Number.isInteger(attr.bufferView))
  }
  const dimensions = []
  let pixels = 0
  for (const img of meta.images ?? []) {
    const part = meta.bufferViews?.[img.bufferView]
    requirePack(img.mimeType === 'image/png' && part?.buffer === 0 && part.byteLength > 24)
    const offset = part.byteOffset ?? 0
    requirePack(Number.isSafeInteger(offset) && offset >= 0 && offset + part.byteLength <= at(end))
    const size = checkPNG(view, end + 8 + offset)
    dimensions.push(size)
    pixels += size.width * size.height
    requirePack(pixels <= 64 * mib)
  }
  const prepared = meta.asset.extras?.companionProfile === mobileProfile
  if (prepared) {
    requirePack(bytes.byteLength <= 24 * mib && dimensions.every((d) => Math.max(d.width, d.height) <= 1024))
    let indices = 0
    for (const mesh of meta.meshes) {
      requirePack(mesh.primitives?.length === 1)
      const item = meta.accessors[mesh.primitives[0].indices]
      requirePack(item?.type === 'SCALAR' && item.count % 3 === 0)
      indices += item.count
    }
    requirePack(indices > 0 && indices <= 375000)
  }
  return { sizes: dimensions, prepared }
}

function checkPNG(view: DataView, i: number) {
  requirePack(
    i >= 0 &&
      i + 24 <= view.byteLength &&
      view.getUint32(i) === 0x89504e47 &&
      view.getUint32(i + 4) === 0x0d0a1a0a &&
      view.getUint32(i + 12) === 0x49484452
  )
  const width = view.getUint32(i + 16),
    height = view.getUint32(i + 20)
  requirePack(width > 0 && height > 0 && width <= 4096 && height <= 4096)
  return { width, height }
}
export function chooseFiles(files: File[]) {
  const heads = files.filter((f) => /\.glb$/i.test(f.name) && !/_hair\.glb$/i.test(f.name))
  const hairs = files.filter((f) => /_hair\.glb$/i.test(f.name))
  if (heads.length !== 1 || hairs.length > 1)
    throw Error('Choose one head GLB and optionally its matching _hair.glb.')
  if (
    hairs.length &&
    heads[0].name.toLowerCase().replace(/\.glb$/, '_hair.glb') !== hairs[0].name.toLowerCase()
  )
    throw Error('The head and hair filenames must match.')
  if (files.some((f) => f.size > 96 * mib || f.size === 0))
    throw Error('Choose nonempty files up to 96 MB each.')
  return {
    head: heads[0],
    hair: hairs[0],
    gains: files.find((f) => f.name === 'skin_gain.txt'),
    orm: files.find((f) => f.name === 'skin_orm.png')
  }
}

function release(root?: Object3D) {
  const textures = new Set<Texture>()
  root?.traverse((node) => {
    if (!(node instanceof Mesh)) return
    node.geometry.dispose()
    if (node instanceof SkinnedMesh) node.skeleton.dispose()
    for (const material of [node.material].flat()) {
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value)
      material.dispose()
    }
  })
  for (const tex of textures) {
    tex.dispose()
    if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) tex.image.close()
  }
}

async function model(file: File, quality: Detail) {
  const bytes = await file.arrayBuffer()
  const { sizes, prepared } = inspectGLB(bytes)
  const loader = new GLTFLoader()
  // Decode down to the device budget before GPU upload. Keep the original
  // sampler, UV orientation and color assignments from the glTF loader.
  if (quality === 'light' && typeof createImageBitmap === 'function') {
    loader.register((parser) => ({
      name: 'studio_portrait_resolution',
      loadTexture(index) {
        const source = parser.json.textures[index].source
        const { width, height } = sizes[source]
        const factor = Math.min(1, 1024 / Math.max(width, height))
        if (factor === 1) return null
        const bitmap = new ImageBitmapLoader(parser.options.manager).setOptions({
          premultiplyAlpha: 'none',
          resizeQuality: 'high',
          resizeWidth: Math.max(1, Math.round(factor * width)),
          resizeHeight: Math.max(1, Math.round(factor * height))
        })
        return parser.loadTextureImage(index, source, bitmap)
      }
    }))
  }
  return { scene: (await loader.parseAsync(bytes, '')).scene, prepared }
}

export async function loadPack(files: File[], quality: Detail) {
  const selected = chooseFiles(files)
  type Scene = Awaited<ReturnType<typeof model>>['scene']
  let head: Scene | undefined, hair: Scene | undefined
  let orm: Texture | undefined, skinGain: [number, number, number] | undefined
  let headPrepared = false,
    hairPrepared = false
  async function readHead() {
    const item = await model(selected.head, quality)
    head = item.scene
    headPrepared = item.prepared
    portraitHead(head)
    if (!headPrepared && quality === 'light') await reduceHead(head)
  }
  async function readHair(file: File) {
    const item = await model(file, quality)
    hair = item.scene
    hairPrepared = item.prepared
  }
  async function readCalibration() {
    if (selected.gains) {
      if (selected.gains.size > 256) throw Error('Invalid skin calibration file.')
      const values = (await selected.gains.text()).trim().split(',').map(Number)
      if (values.length !== 3 || values.some((x) => !Number.isFinite(x) || x <= 0 || x > 4))
        throw Error('Expected three positive skin gains.')
      skinGain = values as [number, number, number]
    }
    if (selected.orm) {
      checkPNG(new DataView(await selected.orm.slice(0, 24).arrayBuffer()), 0)
      if (quality === 'full') {
        const url = URL.createObjectURL(selected.orm)
        try {
          orm = await new TextureLoader().loadAsync(url)
        } finally {
          URL.revokeObjectURL(url)
        }
      }
    }
  }
  try {
    // Overlap small prebuilt ribbons with texture decode, but don't retain two
    // full-size raw packs at the same time. Settle both before cleanup on error.
    if (selected.hair && selected.head.size + selected.hair.size <= 24 * mib) {
      // On XR these two small local reads otherwise add two sequential IO
      // waits after both meshes are ready. Settle all work before disposal.
      const tasks = [readHead(), readHair(selected.hair)]
      if (quality === 'light') tasks.push(readCalibration())
      const loaded = await Promise.allSettled(tasks)
      for (const item of loaded) if (item.status === 'rejected') throw item.reason
      if (quality === 'full') await readCalibration()
    } else {
      await readHead()
      if (selected.hair) await readHair(selected.hair)
      await readCalibration()
    }
    requirePack(head)
    if (hair) {
      const vertices = hairPrepared ? 22 : 64
      const indices = hairPrepared ? 60 : 186
      let meshes = 0
      hair.traverse((n) => {
        if (!(n instanceof Mesh)) return
        if (
          !(n.material instanceof MeshStandardMaterial) ||
          !(n instanceof SkinnedMesh) ||
          !n.skeleton.bones.some((b) => /^swing_\d+_\d+$/.test(b.name)) ||
          !n.geometry.index ||
          n.geometry.attributes.position.count % vertices !== 0 ||
          n.geometry.index.count !== (n.geometry.attributes.position.count / vertices) * indices ||
          (hairPrepared && n.geometry.attributes.position.count > 2100 * vertices)
        )
          throw Error('Unsupported V4 hair mesh.')
        meshes++
        n.material.alphaToCoverage = true
        if (!hairPrepared && quality === 'light') {
          const g = n.geometry
          n.geometry = lightRibbons(g)
          g.dispose()
        }
      })
      if (meshes !== 1) throw Error('Expected one skinned ribbon mesh.')
    }
    const portrait = head,
      locks = hair
    return {
      head: portrait,
      hair: locks,
      orm,
      skinGain,
      quality,
      // Never retain auxiliary files which happened to be in the picker.
      pinFiles: headPrepared && (!hair || hairPrepared) && quality === 'light'
        ? [selected.head, selected.hair, selected.gains, selected.orm].filter((file): file is File => !!file)
        : undefined,
      prepared: headPrepared && (!hair || hairPrepared),
      label: selected.head.name.slice(0, -4),
      faces: triangles(head),
      strands: triangles(hair),
      dispose() {
        release(portrait)
        release(locks)
        orm?.dispose()
      }
    }
  } catch (e) {
    release(head)
    release(hair)
    orm?.dispose()
    throw e
  }
}
export type Pack = Awaited<ReturnType<typeof loadPack>>

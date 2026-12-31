import { readdirSync, readFileSync } from 'node:fs'
import { Mesh, MeshStandardMaterial, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { type DioramaId } from '../environmentTypes'
import { locations, worldAssets, worldFiles } from './worldAssets'
import { buildStage } from './stage'
import { elevation } from './terrain'

const loader = new GLTFLoader()
loader.register(() => ({ name: 'skipTextures', loadMaterial: async () => new MeshStandardMaterial() }))
const sceneIds = Object.keys(locations) as DioramaId[]

function read(path: string) {
  return readFileSync(new URL('../../../../../../..' + path, import.meta.url))
}

describe('environment assets', () => {
  // Every app carries the whole folder (scripts/pack-assets.mjs).
  it('are all in use', () => {
    const folder = '/assets/environments/worlds/'
    const used = new Set(sceneIds.flatMap(id => Object.values(worldFiles(id)).flat()))
    const files = readdirSync(new URL('../../../../../../..' + folder, import.meta.url)).map(name => folder + name)
    expect(files.filter(file => !used.has(file))).toEqual([])
  })

  it.each([...new Set(sceneIds.flatMap(id => worldFiles(id).models))])('%s has valid triangle indices after simplification', async path => {
    const bytes = read(path)
    const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '')
    gltf.scene.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return
      const index = mesh.geometry.index!
      const count = mesh.geometry.attributes.position.count
      expect(index.count % 3).toBe(0)
      expect(index.array.some((v: number) => v >= count)).toBe(false)
    })
  })

  it.each(sceneIds)('%s has a horizon and an extended floor and releases only its own buffers', async id => {
    const files = worldFiles(id)
    const scans = await Promise.all(files.models.map(path => {
      const bytes = read(path)
      return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '')
    }))
    const materials = files.maps.map(path => {
      expect(read(path).readUInt16BE(0)).toBe(0xffd8)
      return new Texture()
    })
    const released = new Set<unknown>()
    const record = (e: { target: unknown }) => released.add(e.target)
    materials.forEach(map => map.addEventListener('dispose', record))
    scans.forEach(scan => scan.scene.traverse(node => {
      if (node instanceof Mesh) {
        node.geometry.addEventListener('dispose', record)
        node.material.addEventListener('dispose', record)
      }
    }))
    const stage = buildStage(id, worldAssets(id, materials, scans))
    stage.update(12)
    const ground = stage.root.getObjectByName(id === 'tidewatch' ? 'Sea' : 'Terrain') as Mesh
    ground.geometry.computeBoundingBox()
    expect(ground.geometry.boundingBox!.max.x).toBeGreaterThan(60)
    expect(stage.root.getObjectByName('Horizon')).toBeDefined()
    const model = { 'cinder-gate': 'portal', tidewatch: 'water', 'aurora-post': 'frost',
      'storm-orchard': 'lightning', 'star-ferry': 'warp' }[id]
    const subject = stage.root.getObjectByName('forge_' + model)
    const mesh = subject!.children[0] as Mesh
    const attrs = mesh.geometry.attributes
    expect(attrs.color.count).toBe(attrs.position.count)
    expect(attrs.normal.count).toBe(attrs.position.count)
    expect(attrs.position.array.every(Number.isFinite)).toBe(true)
    expect(mesh.geometry.index!.count / 3).toBeLessThan(60000)
    if (id === 'star-ferry') {
      expect(elevation(18,-2,id)).toBe(0)
      expect(ground.geometry.boundingBox!.max.y).toBe(36)
    }
    if (id === 'aurora-post') {
      const surface = stage.root.getObjectByName('Lake ice')!
      expect(elevation(0,-6,id)).toBeLessThan(surface.position.y)
      expect(elevation(0,1,id)).toBeGreaterThan(surface.position.y)
    }
    expect(elevation(-1.48, 1.32)).toBe(0)
    stage.dispose()
    expect(released.size).toBe(0)
  })
})

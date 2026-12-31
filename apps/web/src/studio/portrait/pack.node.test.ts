import { Bone, BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { compact, lightRibbons } from './budget'
import { clearSurface, swingHair } from './hair'
import { checkGLB, chooseFiles, loadPack } from './pack'

const fixture = (overrides: object) => {
  const doc = {
    asset: { version: '2.0' },
    skins: [{}],
    nodes: [],
    meshes: [],
    buffers: [{ byteLength: 12 }],
    bufferViews: [{ buffer: 0, byteLength: 12 }],
    accessors: [],
    ...overrides
  }
  const bytes = new TextEncoder().encode(JSON.stringify(doc))
  const span = Math.ceil(bytes.length / 4) * 4
  const body = new ArrayBuffer(20 + span + 8 + 12)
  const data = new DataView(body)
  new Uint8Array(body, 20, span).fill(32).set(bytes)
  ;[0x46546c67, 2, body.byteLength, span, 0x4e4f534a].forEach((v, i) => data.setUint32(i * 4, v, true))
  data.setUint32(span + 20, 12, true)
  data.setUint32(span + 24, 0x004e4942, true)
  return body
}

describe('Foundry local files', () => {
  it('overlaps XR calibration with mesh IO and still rejects corrupt meshes', async () => {
    const head = new File(['invalid'], 'sample.glb')
    const hair = new File(['invalid'], 'sample_hair.glb')
    const gain = new File(['1,1,1'], 'skin_gain.txt')
    let started = false
    gain.text = async () => { started = true; return '1,1,1' }
    const loading = loadPack([head, hair, gain], 'light')
    expect(started).toBe(true)
    await expect(loading).rejects.toThrow('self-contained V4')
  })

  it('accepts embedded shape deltas and rejects external sources and excessive sparse counts', () => {
    const sparse = { count: 1, indices: { bufferView: 0 }, values: { bufferView: 0 } }
    const shape = { type: 'VEC3', componentType: 5126, count: 2, sparse }
    expect(checkGLB(fixture({ accessors: [shape] }))).toEqual([])
    expect(() => checkGLB(fixture({ accessors: [{ ...shape, sparse: { ...sparse, count: 3 } }] }))).toThrow()
    expect(() => checkGLB(fixture({ images: [{ uri: 'https://example.invalid/texture.png' }] }))).toThrow()
    expect(() =>
      checkGLB(fixture({ buffers: [{ byteLength: 1, uri: 'data:application/octet-stream;base64,AA==' }] }))
    ).toThrow()
    expect(() => checkGLB(fixture({ extensionsUsed: ['OTHER'] }))).toThrow()
    expect(() => checkGLB(fixture({}).slice(0, -1))).toThrow()
  })
  it('matches optional hair to exactly one head', () => {
    const head = new File(['x'], 'sample.glb')
    const hair = new File(['x'], 'sample_hair.glb')
    expect(chooseFiles([hair, head])).toMatchObject({ head, hair })
    expect(() => chooseFiles([hair])).toThrow()
    expect(() => chooseFiles([head, head, hair])).toThrow()
    expect(() => chooseFiles([head, new File(['x'], 'other_hair.glb')])).toThrow()
  })
})

describe('Mobile geometry', () => {
  it('keeps relative morphs, integer joint IDs, normalized weights and original mesh intact', () => {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 3))
    g.setAttribute('skinIndex', new BufferAttribute(Uint16Array.from([100, 300, 400, 600]), 1))
    g.setAttribute('skinWeight', new BufferAttribute(Uint8Array.from([0, 1, 5, 255]), 1, true))
    g.morphAttributes.position = [new Float32BufferAttribute([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3], 3)]
    g.morphTargetsRelative = true
    const small = compact(g, Uint32Array.from([3, 0, 2]))
    expect(small.attributes.skinWeight.normalized).toBe(true)
    expect([...small.attributes.skinWeight.array]).toEqual([255, 0, 5])
    expect([...small.attributes.skinIndex.array]).toEqual([600, 100, 400])
    expect(small.morphAttributes.position?.[0].getX(0)).toBe(3)
    expect(small.morphTargetsRelative).toBe(true)
    expect(g.attributes.position.count).toBe(4)
    expect(() => compact(g, Uint32Array.from([0, 1, 4]))).toThrow()
  })
  it('preserves the first and last ribbon pair and refuses arbitrary hair', () => {
    const g = new BufferGeometry()
    g.setAttribute(
      'position',
      new Float32BufferAttribute(
        Array.from({ length: 64 * 3 }, (_, i) => i),
        3
      )
    )
    expect(() => lightRibbons(g)).toThrow()
    g.setIndex(new BufferAttribute(new Uint16Array(186), 1))
    const small = lightRibbons(g)
    expect(small.index?.count).toBe(60)
    expect(small.attributes.position.count).toBe(22)
    expect(small.attributes.position.getZ(21)).toBe(191)
  })
})

describe('Hair movement', () => {
  it('projects embedded points to the boundary and leaves clear points alone', () => {
    const centre = new Vector3(0.3, 1.4, 0)
    const radii = new Vector3(0.12, 0.09, 0.07)
    for (const offset of [new Vector3(), new Vector3(0.04, 0.01, -0.02)]) {
      const point = centre.clone().add(offset)
      clearSurface(point, centre, radii)
      expect(point.sub(centre).divide(radii).length()).toBeCloseTo(1, 6)
    }
    const point = new Vector3(2, 4, 6)
    clearSurface(point, centre, radii)
    expect(point.toArray()).toEqual([2, 4, 6])
  })
  it('moves the tip, leaves roots fixed, resets on pauses and restores the asset on detach', () => {
    const [hair, anchor, body] = [new Group(), new Group(), new Group()]
    const root = new Bone(),
      tip = new Bone()
    root.name = 'swing_5_0'
    tip.name = 'swing_5_5'
    tip.position.set(0.16, -0.15, -0.1)
    const rest = tip.position.clone()
    hair.add(root, tip)
    const motion = swingHair(hair, anchor, body)
    motion.frame(1 / 60, false, true)
    for (let i = 0; i < 50; i++) motion.frame(1 / 60, false, true)
    expect(tip.position.distanceTo(rest)).toBeGreaterThan(0.001)
    expect(root.position.length()).toBe(0)
    motion.frame(1 / 60, true, true)
    expect(tip.position.equals(rest)).toBe(true)
    anchor.position.x = 1
    motion.frame(0.8, false, true)
    expect(tip.position.equals(rest)).toBe(true)
    motion.dispose()
    expect(hair.parent).toBeNull()
    expect(tip.userData.portraitRest).toBeUndefined()
  })
})

// Synthetic V4 meshes only. Never check a private portrait into the repository.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { preparePortrait } from '../../apps/web/qa/prepare-portrait.mjs'
import { inspectGLB, loadPack, mobileProfile } from '../../apps/web/src/studio/portrait/pack.ts'
import { sharp } from '../sharp.mjs'
import { writeGlb } from './glb.mjs'

function folder(t) {
  const root = mkdtempSync(join(tmpdir(), 'portrait-'))
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function model(path, hair = false, png) {
  const joints = hair
    ? ['swing_0_0', 'swing_0_1']
    : ['rig_head', 'rig_neck', 'rig_still', 'rig_left_eye', 'rig_right_eye']
  const chunks = [],
    accessors = [],
    bufferViews = []
  let running = 0
  function view(data) {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    const id = bufferViews.push({ buffer: 0, byteOffset: running, byteLength: bytes.byteLength }) - 1
    const padding = Buffer.alloc(-bytes.byteLength & 3)
    chunks.push(bytes, padding)
    running += bytes.byteLength + padding.length
    return id
  }
  function attr(bytes, type, count, bounds = {}) {
    const componentType = bytes instanceof Uint8Array ? 5121 : bytes instanceof Uint16Array ? 5123 : 5126
    return accessors.push({ bufferView: view(bytes), componentType, type, count, ...bounds }) - 1
  }
  const n = hair ? 64 : 3
  const positions = new Float32Array(n * 3)
  positions[0] = 1
  positions[4] = 1
  positions[8] = 1
  const weights = Float32Array.from({ length: n * 4 }, (_, i) => [0.3, 0.7, 0, 0][i % 4])
  const bones = Uint8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 1 ? 1 : 0))
  const triangles = hair ? 186 : 3
  const names = ['blink', 'smile', 'jaw']
  const bounds = { min: [0, 0, 0], max: [1, 1, 1] }
  const p = {
    attributes: {
      POSITION: attr(positions, 'VEC3', n, bounds),
      JOINTS_0: attr(bones, 'VEC4', n),
      WEIGHTS_0: attr(weights, 'VEC4', n)
    },
    material: 0,
    indices: attr(
      Uint16Array.from({ length: triangles }, (_, i) => i % n),
      'SCALAR',
      triangles
    )
  }
  const mesh = { name: hair ? 'ribbons' : 'skin', primitives: [p] }
  if (!hair) {
    p.targets = names.map((_, i) => {
      const delta = new Float32Array(9)
      delta[2] = i + 1
      return { POSITION: attr(delta, 'VEC3', 3, { min: [0, 0, 0], max: [0, 0, i + 1] }) }
    })
    mesh.weights = [0, 0, 0]
    mesh.extras = { targetNames: names }
  }
  const matrices = Float32Array.from({ length: joints.length * 16 }, (_, i) => ((i % 16) % 5 === 0 ? 1 : 0))
  const nodes = [{ mesh: 0, skin: 0, name: mesh.name }, ...joints.map((name) => ({ name }))]
  const material = { name: mesh.name }
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: [mesh],
    materials: [material],
    skins: [
      { joints: joints.map((_, i) => i + 1), inverseBindMatrices: attr(matrices, 'MAT4', joints.length) }
    ],
    bufferViews,
    accessors
  }
  if (png) doc.images = [{ mimeType: 'image/png', bufferView: view(png) }]
  doc.buffers = [{ byteLength: running }]
  writeGlb(path, doc, Buffer.concat(chunks))
}

const get = (dir, name) => new File([readFileSync(join(dir, name))], name)

test('the fast pair preserves facial deltas, bind data, ribbon samples and skin gains', async (t) => {
  const base = folder(t),
    out = join(base, 'prepared')
  const png = await sharp({ create: { width: 2048, height: 16, channels: 3, background: '#eee' } })
    .png()
    .toBuffer()
  model(join(base, 'guide.glb'), false, png)
  model(join(base, 'guide_hair.glb'), true)
  writeFileSync(join(base, 'skin_gain.txt'), '1.1,1,0.9')
  await preparePortrait(join(base, 'guide.glb'), out)
  const files = ['guide.glb', 'guide_hair.glb', 'skin_gain.txt']
  expect(inspectGLB(await get(out, 'guide.glb').arrayBuffer())).toEqual({
    prepared: true,
    sizes: [{ width: 1024, height: 8 }]
  })
  const prebuilt = await loadPack(
    files.map((f) => get(out, f)),
    'light'
  )
  const raw = await loadPack(
    files.map((f) => get(base, f)),
    'light'
  )
  try {
    expect(raw.prepared).toBe(false)
    expect(prebuilt.prepared).toBe(true)
    expect(prebuilt.faces).toBe(1)
    expect(prebuilt.strands).toBe(20)
    expect(prebuilt.skinGain).toEqual([1.1, 1, 0.9])
    const skin = prebuilt.head.getObjectByName('skin')
    expect(skin.skeleton.boneInverses).toHaveLength(5)
    expect(skin.morphTargetDictionary).toEqual({ blink: 0, smile: 1, jaw: 2 })
    expect(skin.geometry.morphAttributes.position[2].getZ(0)).toBe(3)
    const hair = prebuilt.hair.getObjectByName('ribbons')
    expect(hair.geometry.attributes.position.count).toBe(22)
    for (const key of ['position', 'skinWeight', 'skinIndex'])
      expect(hair.geometry.attributes[key].array).toEqual(
        raw.hair.getObjectByName('ribbons').geometry.attributes[key].array
      )
    expect(hair.skeleton.bones[1].name).toBe('swing_0_1')
  } finally {
    prebuilt.dispose()
    raw.dispose()
  }
  await expect(preparePortrait(join(out, 'guide.glb'), join(base, 'twice'))).rejects.toThrow(
    'previously prepared'
  )
  await expect(preparePortrait(join(base, 'guide.glb'), out)).rejects.toMatchObject({ code: 'EEXIST' })
})

test('a marker cannot bypass image budgets, index budgets or the embedded-file rule', async (t) => {
  const base = folder(t)
  const check = async (count, buffer, uri) => {
    const path = join(base, 'template.glb')
    writeGlb(
      path,
      {
        asset: { version: '2.0', extras: { companionProfile: mobileProfile } },
        buffers: [{ byteLength: buffer.length, uri }],
        bufferViews: [{ buffer: 0, byteLength: buffer.length }],
        images: [{ mimeType: 'image/png', bufferView: 0 }],
        nodes: [],
        skins: [{}],
        accessors: [{ type: 'SCALAR', bufferView: 0, count }],
        meshes: [{ primitives: [{ indices: 0 }] }]
      },
      buffer
    )
    inspectGLB(await get(base, 'template.glb').arrayBuffer())
  }
  const tile = (width) =>
    sharp({ create: { width, height: 1, channels: 3, background: '#fff' } })
      .png()
      .toBuffer()
  await expect(check(3, await tile(1025))).rejects.toThrow()
  await expect(check(375003, await tile(16))).rejects.toThrow()
  await expect(check(3, await tile(32), 'https://example.invalid/skin.png')).rejects.toThrow(/embedded/)
})

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Scene, type WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import { studyHead } from '../demo/labHead'
import { inspectSnapHead } from '../demo/snapHead.mjs'

// Minimal static export. Each accessor has its own aligned, packed view.
function fixture() {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC',
    'base64',
  )
  const data = Buffer.alloc(180)
  data.set(new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer))
  data.set(new Uint8Array(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]).buffer), 36)
  data.set(new Uint8Array(new Float32Array([0, 0, 1, 0, 0, 1]).buffer), 72)
  data.set(new Uint8Array(new Uint32Array([0, 1, 2]).buffer), 96)
  data.set(png, 108)
  const doc = {
    asset: { version: '2.0', generator: 'SnapHead 0.6.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Skin', mesh: 0 }],
    meshes: [
      {
        name: 'Skin',
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }],
      },
    ],
    materials: [{ name: 'Skin', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    samplers: [{ wrapS: 33071, wrapT: 33071 }],
    textures: [{ source: 0, sampler: 0 }],
    images: [{ name: 'BaseColor', bufferView: 4, mimeType: 'image/png' }],
    buffers: [{ byteLength: data.length }],
    bufferViews: [
      [0, 36],
      [36, 36],
      [72, 24],
      [96, 12],
      [108, png.length],
    ].map(([byteOffset, byteLength], i) => ({
      buffer: 0,
      byteOffset,
      byteLength,
      target: i < 3 ? 34962 : i === 3 ? 34963 : undefined,
    })),
    accessors: ['VEC3', 'VEC3', 'VEC2', 'SCALAR'].map((type, i) => ({
      type,
      bufferView: i,
      count: 3,
      componentType: i === 3 ? 5125 : 5126,
      ...(i ? {} : { min: [0, 0, 0], max: [1, 1, 0] }),
    })),
  }
  function pack() {
    const json = Buffer.from(JSON.stringify(doc))
    const end = 20 + ((json.length + 3) & ~3)
    const out = new ArrayBuffer(end + 8 + data.length)
    const b = Buffer.from(out)
    b.fill(' ', 20, end)
    b.set(json, 20)
    b.set(data, end + 8)
    ;[0x46546c67, 2, b.length, end - 20, 0x4e4f534a].forEach((v, i) => b.writeUInt32LE(v, i * 4))
    b.writeUInt32LE(data.length, end)
    b.writeUInt32LE(0x004e4942, end + 4)
    return out
  }
  return { doc, data, pack }
}

it('reads the local reference without invoking a loader', () => {
  expect(inspectSnapHead(fixture().pack())).toMatchObject({
    vertices: 3,
    triangles: 1,
    skins: 0,
    animations: 0,
    morphTargets: 0,
    joints: 0,
    images: [{ name: 'BaseColor', width: 1, height: 1 }],
  })
})

const cases: [string, (f: ReturnType<typeof fixture>) => void][] = [
  ['cyclic nodes', ({ doc }) => Object.assign(doc.nodes[0], { children: [0] })],
  ['reused root', ({ doc }) => doc.scenes[0].nodes.push(0)],
  ['missing mesh', ({ doc }) => (doc.nodes[0].mesh = 1)],
  [
    'external buffer',
    ({ doc }) => Object.assign(doc.buffers[0], { uri: 'https://example.invalid/head.bin' }),
  ],
  ['inline image', ({ doc }) => Object.assign(doc.images[0], { uri: 'data:image/png;base64,AAAA' })],
  ['external image', ({ doc }) => Object.assign(doc.images[0], { uri: 'file:///private.png' })],
  [
    'extension',
    ({ doc }) => Object.assign(doc.nodes[0], { extensions: { EXT_mesh_gpu_instancing: {} } }),
  ],
  [
    'morph targets',
    ({ doc }) => Object.assign(doc.meshes[0].primitives[0], { targets: [{ POSITION: 0 }] }),
  ],
  ['sparse accessor', ({ doc }) => Object.assign(doc.accessors[0], { sparse: { count: 1 } })],
  ['unused accessor', ({ doc }) => doc.accessors.push({ ...doc.accessors[0], count: 10 ** 9 })],
  ['unsupported animation', ({ doc }) => Object.assign(doc, { animations: [{ name: 'Idle' }] })],
  ['excessive allocation', ({ doc }) => (doc.accessors[1].count = 10 ** 9)],
  ['partial view', ({ doc }) => (doc.bufferViews[0].byteLength = 32)],
  ['overlapping views', ({ doc }) => (doc.bufferViews[1].byteOffset = 0)],
  ['index outside positions', ({ data }) => data.writeUInt32LE(3, 104)],
  ['non-finite coordinate', ({ data }) => data.writeFloatLE(NaN, 0)],
  ['missing material', ({ doc }) => (doc.meshes[0].primitives[0].material = 23)],
  ['missing texture', ({ doc }) => (doc.textures[0].source = 23)],
  ['oversized texture', ({ data }) => data.writeUInt32BE(9000, 124)],
  ['malformed PNG', ({ data }) => data.writeUInt32BE(0, 120)],
  ['corrupt PNG', ({ data }) => (data[150] ^= 1)],
]
it.each(cases)('rejects %s before GLTFLoader', async (_, change) => {
  const f = fixture()
  change(f)
  const parse = vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockRejectedValue(Error('reached loader'))
  try {
    await expect(
      studyHead(new File([f.pack()], 'head.glb'), {} as WebGLRenderer, new Scene()),
    ).rejects.toThrow()
    expect(parse).not.toHaveBeenCalled()
  } finally {
    parse.mockRestore()
  }
})

function cli(...files: string[]) {
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../demo/inspect-snaphead.mjs', import.meta.url)), ...files],
    { encoding: 'utf8' },
  )
}
it('rejects an oversized file before reading its bytes', async () => {
  const arrayBuffer = vi.fn()
  const file = { size: 64 * 1024 ** 2 + 1, arrayBuffer } as unknown as File
  await expect(studyHead(file, {} as WebGLRenderer, new Scene())).rejects.toThrow(/64 MiB/)
  expect(arrayBuffer).not.toHaveBeenCalled()
})
it('reports a valid file, rejects truncated GLBs and exits nonzero on an inconsistent BIN length', () => {
  const bytes = fixture().pack()
  expect(() => inspectSnapHead(bytes.slice(0, -1))).toThrow()
  const dir = mkdtempSync(join(tmpdir(), 'snaphead-check-'))
  try {
    const file = join(dir, 'head.glb')
    writeFileSync(file, new Uint8Array(bytes))
    const result = cli(file)
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      vertices: 3,
      triangles: 1,
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    expect(cli(file, file).status).toBe(1)
    const view = new DataView(bytes)
    view.setUint32(20 + view.getUint32(12, true), 176, true)
    writeFileSync(file, new Uint8Array(bytes))
    expect(cli(file).status).toBe(1)
    expect(cli('https://example.invalid/head.glb').status).toBe(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// The release is licensed for noncommercial research and must stay external.
const iris = process.env.SNAPHEAD_IRIS_DIR
it.runIf(iris)('reproduces the SnapHead 0.6.0 Iris release inspection', () => {
  const result = cli(join(iris!, 'Iris.glb'), join(iris!, 'Iris.usdz'))
  expect(result.status, result.stderr).toBe(0)
  const report = JSON.parse(result.stdout)
  expect(report).toMatchObject({
    sha256: 'ae4af95226a6f466a85c576d56462dc937ca48a6ff4faf9f88ac65e8804b0f5d',
    byteLength: 18292052,
    meshCount: 10,
    vertices: 86952,
    triangles: 163012,
    skins: 0,
    joints: 0,
    morphTargets: 0,
    animations: 0,
    images: ['BaseColor', 'normal', 'roughness', 'occlusion'].map((name, i) => ({
      name,
      width: i === 1 ? 3840 : 2560,
      height: i === 1 ? 2736 : 1824,
    })),
    usdzEntries: [
      'iris.usda',
      'iris_base.png',
      'iris_normal.png',
      'iris_roughness.png',
      'iris_occlusion.png',
    ],
  })
  expect(
    report.meshes.filter((m: { tangents: boolean }) => m.tangents).map((m: { name: string }) => m.name),
  ).toEqual(['Skin', 'Scalp'])
  expect(
    report.meshes.reduce(
      (sum: number, m: { name: string; triangles: number }) =>
        sum + (/^Eye(brow|lashes)/.test(m.name) ? m.triangles : 0),
      0,
    ),
  ).toBe(47154)
})

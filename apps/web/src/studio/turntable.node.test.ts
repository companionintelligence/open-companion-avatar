import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js'
import { privateModel } from './privateModel'
import { turntableArchive } from './turntable'

const capture = {
  consent: true,
  heightMeters: 1.72,
  face: new Blob(['0000ftypqt  ', new Uint8Array(1048576)]),
  body: new Blob([Uint8Array.of(26, 69, 223, 163)])
}
describe('Private turntable captures', () => {
  it('streams only known clips, settings and explicit consent into an uncompressed archive', async () => {
    const file = await turntableArchive({ ...capture, hairColor: '#3b311e' })
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
    expect(Object.keys(entries)).toEqual(['job.json', 'face.mov', 'body.webm'])
    expect(entries['face.mov'].length).toBe(capture.face.size)
    expect(JSON.parse(strFromU8(entries['job.json']))).toEqual({
      format: 'companion.turntable',
      version: 1,
      consent: true,
      heightMeters: 1.72,
      face: 'face.mov',
      body: 'body.webm',
      hairColor: '#3b311e'
    })
  })
  it.each([
    { consent: false },
    { heightMeters: 0 },
    { heightMeters: NaN },
    { hairColor: 'red' },
    { face: new Blob(['jpeg']) }
  ])('rejects invalid capture inputs', async (p) => {
    await expect(turntableArchive({ ...capture, ...p })).rejects.toThrow()
  })
})

function paired(near: boolean, remote = false) {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    nodes: [
      { name: 'mixamorig:Hips' },
      { name: 'mixamorig:Head' },
      ...(near ? [{ name: 'Face', mesh: 0, skin: 0 }] : []),
      { name: 'Face_low', mesh: 1, skin: 0 }
    ],
    skins: [{ joints: [0, 1] }],
    meshes: [0, 1].map(() => ({ primitives: [{}] })),
    buffers: [{ byteLength: 4 }],
    images: remote ? [{ uri: 'https://external.invalid/private.png' }] : []
  })
  const len = Math.ceil(json.length / 4) * 4
  return new Blob([
    Uint32Array.of(0x46546c67, 2, len + 32, len, 0x4e4f534a),
    json.padEnd(len),
    Uint32Array.of(4, 0x004e4942, 325)
  ])
}
describe('Studio local model preview', () => {
  it('drops only paired low bindings and keeps the original and binary bytes intact', async () => {
    const input = paired(true)
    const { file, dropped } = await privateModel(input)
    expect(dropped).toBe(1)
    const header = new DataView(await file.slice(0, 20).arrayBuffer())
    expect(header.getUint32(8, true)).toBe(file.size)
    const data = JSON.parse(await file.slice(20, 20 + header.getUint32(12, true)).text())
    expect(data.nodes[2].mesh).toBe(0)
    expect(data.nodes[3]).toEqual({ name: 'Face_low' })
    expect(new DataView(await file.slice(-4).arrayBuffer()).getUint32(0, true)).toBe(325)
    expect((await privateModel(input)).dropped).toBe(1)
  })
  it('keeps an independent distant asset as a valid preview', async () => {
    const input = paired(false)
    expect((await privateModel(input)).file).toBe(input)
  })
  it('accepts June with the same logical Meshopt fallback buffer used by Studio exports', async () => {
    const file = new Blob([
      new Uint8Array(
        readFileSync(new URL('../../../../assets/avatars/rocketbox/Female_Adult_07.hd.glb', import.meta.url))
      )
    ])
    const result = await privateModel(file)
    expect(result.rocket).toBe(true)
    expect(result.file).toBe(file)
  })
  it('blocks cross-origin requests before invoking the loader', async () => {
    await expect(privateModel(paired(true, true))).rejects.toThrow(/Embed/)
  })
})

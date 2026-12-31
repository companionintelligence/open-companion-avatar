import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js'
import { prepare, type Job } from './prepare'

describe('Capturing private worker input', () => {
  const job: Job = { version: 1, name: 'guide', consent: true, lighting: 0.55, source: 'photo' }
  it.each([
    ['photo', [255, 216, 255, 1], 'portrait.jpg'],
    ['photo', [137, 80, 78, 71, 13, 10, 26, 10], 'portrait.png'],
    ['scan', [112, 108, 121, 10], 'scan.ply'],
    ['lam', [80, 75, 3, 4], 'head.zip']
  ] as const)('packages an authorized %s with worker names', async (source, bytes, name) => {
    const input = new Uint8Array(bytes)
    const settings = { ...job, source }
    const archive = await prepare(new Blob([input]), settings)
    const files = unzipSync(new Uint8Array(await archive.arrayBuffer()))
    expect(Object.keys(files).sort()).toEqual([name, 'job.json'].sort())
    expect([...files[name]]).toEqual([...input])
    expect(JSON.parse(strFromU8(files['job.json']))).toEqual(settings)
  })
  it('rejects skipped permission and mismatched sources', async () => {
    await expect(prepare(new Blob(['ply']), { ...job, consent: false })).rejects.toThrow(/permission/)
    await expect(prepare(new Blob(['ply']), job)).rejects.toThrow(/matches/)
    await expect(prepare(new Blob(), job)).rejects.toThrow(/MiB/)
  })
})

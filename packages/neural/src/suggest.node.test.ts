import { describe, expect, it } from 'vitest'
import { CATALOG, suggest, type BrowserHardware, type Gpu, type HostHardware, type Plugin } from './index.ts'

const gpu = (over: Partial<Gpu> = {}): Gpu => ({
  accelerator: 'cuda',
  name: 'NVIDIA GeForce RTX 4080 Laptop GPU',
  memoryMB: 12_282,
  freeMB: 11_900,
  shared: false,
  ready: true,
  ...over
})
const linux = (gpus: Gpu[], over: Partial<HostHardware> = {}): HostHardware => ({
  os: 'linux',
  arch: 'x86_64',
  cpu: 'Some processor',
  cores: 16,
  memoryMB: 32_000,
  freeMB: 24_000,
  diskFreeMB: 500_000,
  gpus,
  ...over
})
const strong: BrowserHardware = { webgl2: true, webgpu: true, shaderF16: true }
const fit = (host: HostHardware, build: string) => suggest(CATALOG, { host }).all.find((entry) => entry.build.id === build)!

describe('in the browser', () => {
  it('suggests Pocket Avatar where its shaders run and keeps the Gaussian head to fall back on', () => {
    const { best, fallback } = suggest(CATALOG, { browser: strong })
    expect(best.live?.build.id).toBe('pocket-webgpu')
    expect(fallback?.build.id).toBe('gaussian-webgl2')
  })
  it('suggests the Gaussian head without 16-bit shaders and says what is missing', () => {
    const { best, all } = suggest(CATALOG, { browser: { ...strong, shaderF16: false } })
    expect(best.live?.build.id).toBe('gaussian-webgl2')
    expect(all.find((entry) => entry.build.id === 'pocket-webgpu')?.notes).toEqual([
      'This browser lacks WebGPU with 16-bit shaders.'
    ])
  })
  it('suggests nothing live without WebGL or WebGPU', () => {
    const { best, fallback } = suggest(CATALOG, { browser: { webgl2: false, webgpu: false, shaderF16: false } })
    expect(best.live).toBeUndefined()
    expect(fallback).toBeUndefined()
  })
})

describe('on a render host', () => {
  it('picks the build for the card', () => {
    expect(suggest(CATALOG, { browser: strong, host: linux([gpu()]) }).best.live?.build.id).toBe('flashhead-cuda-512')
    const radeon = gpu({ accelerator: 'rocm', name: 'Radeon 8060S (gfx1151)', memoryMB: 110_000, freeMB: 50_000, shared: true })
    expect(suggest(CATALOG, { browser: strong, host: linux([radeon]) }).best.live?.build.id).toBe('flashhead-rocm-384')
  })
  it('only offers RDNA 3 to a compatible chip and keeps the Halo restriction', () => {
    const other = linux([gpu({ accelerator: 'rocm', name: 'Radeon RX 7900 XTX (gfx1100)', memoryMB: 24_576, freeMB: 24_000 })])
    expect(fit(other, 'flashhead-rocm-384')).toMatchObject({ verdict: 'no', notes: ['Its worker only runs on gfx1151.'] })
    expect(suggest(CATALOG, { host: other }).best.live?.build.id).toBe('flashhead-rdna3-384')
    expect(fit(other, 'flashhead-rdna3-384').verdict).toBe('tested')
    const unsupported = linux([gpu({ accelerator: 'rocm', name: 'AMD graphics (gfx1030)' })])
    expect(suggest(CATALOG, { host: unsupported }).best.live).toBeUndefined()
  })
  it('checks the matching card even when a larger incompatible chip comes first', () => {
    const larger = gpu({ accelerator: 'rocm', name: 'AMD graphics (gfx1030)', memoryMB: 32_768 })
    const compatible = gpu({ accelerator: 'rocm', name: 'AMD graphics (gfx1100)' })
    expect(fit(linux([larger, compatible]), 'flashhead-rdna3-384').device).toBe(compatible.name)
  })
  it('never suggests a build that was too slow on this chip, or one without an adapter', () => {
    const { best, all } = suggest(CATALOG, { host: linux([gpu()]) })
    expect(fit(linux([gpu()]), 'ditto-cuda').verdict).toBe('slow')
    expect(fit(linux([gpu()]), 'musetalk-cuda').verdict).toBe('untried')
    for (const chosen of Object.values(best)) expect(chosen.build.support).not.toBe('none')
    expect(all.length).toBe(CATALOG.flatMap(({ builds }) => builds).length)
  })
  it('treats an unmeasured card as likely, not tested', () => {
    const other = fit(linux([gpu({ name: 'NVIDIA GeForce RTX 3090', memoryMB: 24_576 })]), 'flashhead-cuda-512')
    expect(other.verdict).toBe('likely')
    expect(other.notes.join()).toContain('Only timed on RTX 4080 Laptop')
  })
  it('refuses a card that is too small or has no working driver', () => {
    expect(fit(linux([gpu({ memoryMB: 6144 })]), 'flashhead-cuda-512')).toMatchObject({
      verdict: 'no',
      notes: ['Needs 6.3 GB of memory and this has 6.0 GB.']
    })
    expect(fit(linux([gpu({ ready: false })]), 'flashhead-cuda-512').verdict).toBe('no')
  })
  it('lists Joi for a large card with its licence limits, and doesn’t suggest it', () => {
    const big = linux([gpu({ name: 'NVIDIA GeForce RTX 4090', memoryMB: 24_564, freeMB: 24_000 })])
    expect(fit(big, 'joi-cuda').verdict).toBe('untried')
    expect(fit(big, 'joi-cuda').notes.join()).toContain('licence doesn’t cover the US')
    expect(suggest(CATALOG, { host: big }).best.live?.build.id).toBe('flashhead-cuda-512')
    expect(fit(linux([gpu()]), 'joi-cuda').verdict).toBe('no')
  })
  it('uses the larger of two cards', () => {
    const small = gpu({ name: 'NVIDIA T400', memoryMB: 2048 })
    expect(fit(linux([small, gpu()]), 'flashhead-cuda-512').device).toContain('4080')
  })
  it('says what to free first when memory or disk is short', () => {
    const { verdict, notes } = fit(linux([gpu({ freeMB: 2000 })], { diskFreeMB: 1000 }), 'flashhead-cuda-512')
    expect(verdict).toBe('tested')
    expect(notes.join(' ')).toMatch(/Free 4\.4 GB of memory.*Not enough disk space/)
  })
})

it('leaves out noncommercial plugins on request', () => {
  const ids = suggest(CATALOG, { host: linux([gpu()]) }, { commercial: true }).all.map(({ plugin }) => plugin.id)
  expect(ids).not.toContain('ditto')
  expect(ids).toContain('flashhead')
})

it('takes a plugin nobody here has heard of', () => {
  const extra: Plugin = {
    id: 'new',
    name: 'New',
    role: 'live',
    source: 'https://example.com',
    commercial: 'yes',
    licence: 'MIT',
    builds: [
      { id: 'new-webgl2', name: 'WebGL 2', runs: 'browser', needs: { webgl2: true }, measured: [], support: 'app', quality: 99 }
    ]
  }
  expect(suggest([...CATALOG, extra], { browser: strong }).best.live?.build.id).toBe('new-webgl2')
})

it('gives every build its own id', () => {
  const ids = CATALOG.flatMap(({ builds }) => builds.map(({ id }) => id))
  expect(new Set(ids).size).toBe(ids.length)
})

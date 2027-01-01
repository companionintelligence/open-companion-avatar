import { fireEvent, render, screen } from '@testing-library/react'
import { CATALOG } from '@ci-avatar/neural'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { advise, frontEnd, type Advice } from './frontEnds'
import { HostPortraits } from './HostPortraits'
import { findHost, type HostStatus } from './hosted'

const status: HostStatus = {
  hardware: {
    os: 'linux',
    arch: 'x86_64',
    cpu: 'Some processor',
    cores: 16,
    memoryMB: 32_000,
    freeMB: 24_000,
    gpus: [
      { accelerator: 'cuda', name: 'NVIDIA GeForce RTX 4080 Laptop GPU', memoryMB: 12_282, freeMB: 11_000, shared: false, ready: true }
    ]
  },
  installed: []
}
afterEach(() => vi.unstubAllGlobals())

it('has a front end for every live build that the app or a host can run', () => {
  const builds = CATALOG.filter(({ role }) => role === 'live').flatMap(({ builds }) => builds)
  for (const { id, runs, support } of builds)
    if (support === 'app' || support === 'host') expect(frontEnd(id).where).toBe(runs === 'browser' ? 'On device' : 'Your render host')
})

describe('advice', () => {
  it('names what to install on a bare host, and stops once it is there', async () => {
    expect((await advise(status)).install?.build.id).toBe('flashhead-cuda-512')
    const after = await advise({ ...status, installed: [{ id: 'flashhead-cuda-512', head: 'sasha' }] })
    expect(after.install).toBeUndefined()
    expect(after.ready.map(({ portrait }) => portrait)).toEqual([
      { id: 'host:flashhead-cuda-512', name: 'Sasha', build: 'flashhead-cuda-512', head: 'sasha' }
    ])
  })
  it('still offers a slow portrait the owner set up, and suggests the faster one', async () => {
    const { ready, install } = await advise({ ...status, installed: [{ id: 'ditto-cuda', head: 'jane' }] })
    expect(ready[0].fit.verdict).toBe('slow')
    expect(install?.build.id).toBe('flashhead-cuda-512')
  })
})

describe('finding a host', () => {
  it('ignores portraits this version doesn’t know', async () => {
    const installed = [{ id: 'flashhead-cuda-512', head: 'sasha' }, { id: 'later', head: 'sasha' }, { id: 'ditto-cuda', head: 'toString' }]
    vi.stubGlobal('fetch', async () => Response.json({ ...status, installed }))
    expect((await findHost(new AbortController().signal)).installed).toEqual([{ id: 'flashhead-cuda-512', head: 'sasha' }])
  })
  it('contacts nothing until asked, and explains a missing host', async () => {
    const fetch = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))
    vi.stubGlobal('fetch', fetch)
    render(<HostPortraits connect={async (signal) => void (await findHost(signal))} choose={vi.fn()} />)
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Find a render host' }))
    expect((await screen.findByRole('alert')).textContent).toContain('pnpm neural serve')
  })
})

it('opens a host portrait and shows how fast it was', async () => {
  const advice: Advice = await advise({ ...status, installed: [{ id: 'flashhead-cuda-512', head: 'sasha' }] })
  const choose = vi.fn()
  render(<HostPortraits advice={advice} connect={vi.fn()} choose={choose} />)
  expect(screen.getByText(/26 to 34 pictures a second/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'SoulX-FlashHead Lite as Sasha' }))
  expect(choose).toHaveBeenCalledWith(advice.ready[0].portrait)
})

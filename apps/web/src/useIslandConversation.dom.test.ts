import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useIslandConversation } from './useIslandConversation'

vi.mock('@ci-avatar/core', () => import('../../../packages/core/src/components/scene/environment/dioramas/director'))

afterEach(() => {
  document.querySelector('meta[name="island-studio"]')?.remove()
  vi.unstubAllGlobals()
})

it('uses recorded dialogue in Pocket and isolates it from studio requests across switches', async () => {
  const meta = document.createElement('meta')
  meta.name = 'island-studio'
  meta.content = 'local'
  document.head.append(meta)
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => Response.error())
  vi.stubGlobal('fetch', fetch)
  const { result, rerender } = renderHook(
    (localOnly: boolean) => useIslandConversation('cinder-gate', undefined, localOnly),
    { initialProps: false }
  )

  act(() => result.current.turn('Before switching'))
  expect(fetch.mock.calls[0][0]).toBe('/api/island-turn')
  rerender(true)
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true)
  act(() => result.current.join())
  await act(async () => result.current.turn('My private question'))
  expect(result.current.offline).toBe(true)
  expect(result.current.exchange?.parts).toHaveLength(2)
  expect(fetch).toHaveBeenCalledTimes(1)

  rerender(false)
  expect(result.current.joined).toBe(false)
  expect(result.current.exchange).toBeUndefined()
  await act(async () => result.current.turn('Back in studio'))
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(String(fetch.mock.calls[1][1].body))).toMatchObject({ visitor: 'Back in studio', history: '' })
})

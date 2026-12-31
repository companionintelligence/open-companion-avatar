import { afterEach, expect, it, vi } from 'vitest'
import { pocketCapability } from '../llm/models/llmPocket'
import { connectionTargetFor, deriveActivationState, fetchConnectionHealth } from './connectionHealth'

vi.mock('../llm/models/llmPocket', () => ({ pocketCapability: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())

it.each([true, false])('verifies local capability without contacting a saved host, able=%s', async (able) => {
  vi.stubGlobal('fetch', vi.fn())
  vi.mocked(pocketCapability).mockResolvedValue({ able, here: false })
  const target = connectionTargetFor({ llm_provider: 'pocket', proxy_url: 'https://example.org/api/chat' })
  expect(target.url).toBeUndefined()
  const health = await fetchConnectionHealth('pocket', target)
  expect(fetch).not.toHaveBeenCalled()
  expect(health.reachable).toBe(able)
  expect(health.memory?.configured).toBe(false)
  expect(deriveActivationState(health, 'pocket')).toBe(able ? 'chat-only' : 'unverified')
})

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it, vi } from 'vitest'
import config from '../apps/web/vite.config.ts'
import { loadOfflineSpeech, supportsOfflineSpeech } from '../packages/core/src/services/memory/offlineSpeech.store'

const service = fileURLToPath(new URL('../packages/core/src/services/memory/offlineSpeech.ts', import.meta.url))
const source = readFileSync(service, 'utf8')
const plugin = config.plugins.find((entry) => entry.name === 'ci-avatar-mobile-store-voice-worker')

afterEach(() => vi.unstubAllEnvs())

it('keeps the optional offline speech worker for the ordinary web build', () => {
  vi.stubEnv('VITE_MOBILE_STORE_BUILD', 'false')
  expect(source).toContain('./recognize.worker.ts')
  expect(plugin.transform(source, service.replaceAll('\\', '/'))).toBeNull()
})

it('swaps the mobile service before Vite discovers the offline speech worker', async () => {
  vi.stubEnv('VITE_MOBILE_STORE_BUILD', 'true')
  expect(plugin.enforce).toBe('pre')
  const output = plugin.transform(source, service.replaceAll('\\', '/'))
  expect(output).toContain('./offlineSpeech.store')
  expect(output).not.toContain('recognize.worker')
  expect(supportsOfflineSpeech()).toBe(false)
  await expect(loadOfflineSpeech(new AbortController().signal, vi.fn())).rejects.toThrow('unavailable')
})

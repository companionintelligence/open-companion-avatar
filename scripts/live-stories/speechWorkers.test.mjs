import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, expect, test, vi } from 'vitest'
import { startWorker } from './speechWorkers.mjs'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))
afterEach(() => vi.unstubAllEnvs())

test('starts a speech worker with the Python of this computer, unless another one is named', () => {
  const worker = { stdin: new PassThrough(), stdout: new PassThrough(), kill: () => true }
  spawn.mockImplementation(() => Object.assign(new EventEmitter(), worker))
  vi.stubEnv('AVATAR_ASR_PYTHON', undefined)
  startWorker('asr', () => {})
  expect(spawn.mock.lastCall[0]).toBe(process.platform === 'win32' ? 'python' : 'python3')
  vi.stubEnv('AVATAR_ASR_PYTHON', '/venv/bin/python')
  startWorker('asr', () => {})
  expect(spawn.mock.lastCall[0]).toBe('/venv/bin/python')
})

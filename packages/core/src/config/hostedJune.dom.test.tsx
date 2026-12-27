// @vitest-environment-options {"url":"https://opencompanion.org/"}
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { prepareJuneNotice, takeJuneNotice } from '../services/tts/hostedNotice'
import { AI_NOTICE, aiNoticeDue } from '../services/safety/aiNotice'
import { llmProxy } from '../services/llm/models/llmProxy'
import { SettingsPanel } from '../components/control/SettingsPanel'
import {
  readLocalOverrides,
  readTTSLocalOverrides,
  visitSettings,
  writeLocalOverrides,
  writeTTSLocalOverrides
} from './appConfigService'
import { __resetRuntimeConfigCache, hostedJune, loadRuntimeConfig } from './runtimeConfig'
import { LLMSettingsState, STTSettingsState, TTSSettingsState } from './settingsStore'

const live = {
  llm: { llm_provider: 'proxy', proxy_url: '/api/chat', proxy_model: 'qwen4:35b-a3b' },
  tts: { mode: 'headtts', voice: 'bf_emma' },
  stt: { remote: false }
}
const saved = { llm_provider: 'proxy', proxy_url: 'https://my.example/api/chat', proxy_model: 'mine' } as const
const speech = { mode: 'browser', voice: 'personal' } as const
const original = [LLMSettingsState.get(), STTSettingsState.get(), TTSSettingsState.get()] as const
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
  window.localStorage.clear()
  __resetRuntimeConfigCache()
  LLMSettingsState.set(original[0])
  STTSettingsState.set(original[1])
  TTSSettingsState.set(original[2])
})

async function boot(query: string, config: unknown) {
  window.history.replaceState({}, '', '/' + query)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(config)))
  const settings = visitSettings(await loadRuntimeConfig())
  LLMSettingsState.set(settings.llm)
  TTSSettingsState.set(settings.tts)
  STTSettingsState.set(settings.stt)
  return settings
}

it('offers a full-page sign-in to a guest and leaves the default tour scripted', async () => {
  const visit = await boot('', {})
  expect(visit.llm.llm_provider).toBe('script')
  expect(hostedJune()).toBe('guest')
  render(<SettingsPanel isOpen onClose={vi.fn()} />)
  expect(screen.getByRole('link', { name: 'Sign in for live chat' }).getAttribute('href')).toBe('/live')
})

it('isolates live chat and voice from saved endpoints even when saving unrelated settings', async () => {
  writeLocalOverrides(saved)
  writeTTSLocalOverrides(speech)
  const visit = await boot('?live=june&env=retrofutura', live)
  expect(hostedJune()).toBe('live')
  expect(visit).toMatchObject(live)
  render(<SettingsPanel isOpen onClose={vi.fn()} />)
  expect(screen.getByRole('link', { name: 'Manage live chat or sign out' }).getAttribute('href')).toBe('/live')
  expect(screen.queryByRole('combobox', { name: 'Replies come from' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(readLocalOverrides()).toEqual(saved)
  expect(readTTSLocalOverrides()).toEqual(speech)
})

it('preserves a personal setup on ordinary visits even for a signed-in user', async () => {
  writeLocalOverrides(saved)
  writeTTSLocalOverrides(speech)
  expect(await boot('', live)).toMatchObject({ llm: saved, tts: speech })
  expect(hostedJune()).toBe('available')
  expect(await loadRuntimeConfig()).toEqual({})
})

it.each([{}, { ...live, llm: saved }])('never falls through to a personal server from an expired link', async (config) => {
  writeLocalOverrides(saved)
  expect(await boot('?live=june', config)).toMatchObject({
    llm: { llm_provider: 'script' }, tts: { mode: 'browser' }, stt: { remote: false }
  })
  expect(hostedJune()).toBe('unavailable')
  expect(readLocalOverrides()).toEqual(saved)
})

it('does not offer managed sessions on custom deployments or lookalike hosts', async () => {
  await boot('?live=june', live)
  vi.stubGlobal('location', { origin: 'https://opencompanion.org.example', search: '?live=june' })
  expect(hostedJune()).toBe('outside')
  expect(visitSettings(await loadRuntimeConfig())).toMatchObject(live)
})

it('bounds hosted history on the wire and speaks the first phrase of a streamed answer', async () => {
  await boot('?live=june', live)
  let wire = ''
  const text = 'A tape drive reads magnetic tape and a disk can jump between records.'
  const frames = [{ type: 'chunk', content: text }, { type: 'done' }]
  vi.stubGlobal('fetch', vi.fn(async (_url, req) => {
    wire = req.body
    return new Response(frames.map(f => 'data: ' + JSON.stringify(f) + '\n\n').join(''))
  }))
  const speech: string[] = []
  const result = await llmProxy({
    userMessage: 'What did you say?',
    interrupt: 2,
    latestInterrupt: () => 2,
    messages: Array.from({ length: 30 }, () => ({ role: 'assistant' as const, content: '🎵'.repeat(1150) })),
    responseCallback: event => { if (event.breath) speech.push(event.breath) }
  })
  expect(result.success).toBe(true)
  expect(new TextEncoder().encode(wire).length).toBeLessThan(32768)
  expect(JSON.parse(wire).messages.at(-1).content).toBe('What did you say?')
  expect(speech[0]).toBe('A tape drive reads magnetic tape')
  expect(speech.join('')).toBe(text)
})

it('prepares only the fixed disclosure on a live visit, without marking it heard', async () => {
  const route = '/api/tts/timed'
  await boot('', live)
  const noCall = vi.fn()
  vi.stubGlobal('fetch', noCall)
  await prepareJuneNotice()
  expect(noCall).not.toHaveBeenCalled()
  await boot('?live=june', live)
  const payload = { audio: 'UklG', contentType: 'audio/wav', timings: { visemes: ['aa'] } }
  const synth = vi.fn(async (_url, _options) => Response.json(payload))
  vi.stubGlobal('fetch', synth)
  await prepareJuneNotice()
  expect(synth).toHaveBeenCalledOnce()
  expect(JSON.parse(synth.mock.calls[0][1].body).text).toBe(AI_NOTICE)
  expect(aiNoticeDue()).toBe(true)
  expect(takeJuneNotice(route, 'A personal reply')).toBeUndefined()
  expect(takeJuneNotice('https://personal.example' + route, AI_NOTICE)).toBeUndefined()
  expect(await takeJuneNotice(route, AI_NOTICE)?.json()).toEqual(payload)
  expect(takeJuneNotice(route, AI_NOTICE)).toBeUndefined()
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
  await prepareJuneNotice()
  expect(takeJuneNotice(route, AI_NOTICE)).toBeUndefined()
})

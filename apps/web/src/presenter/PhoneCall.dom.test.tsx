import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PhoneCall } from './PhoneCall'
import { callFeatures, forgetProfile, portraitJPEG, saveProfile, savedCast, validName } from './callProfiles'
import type { CallActor, CallPreferences, State } from './session'

let engine: State['engine']
let cold = false
const calls: {
  actor: CallActor
  prefs: CallPreferences
  close: () => void
  park: () => void
  sink: (state: State) => void
}[] = []
const connected: State = { phase: 'Ready', idle: false, video: false, error: '', caption: '' }
vi.mock('./session', () => ({
  endPhoneVisit: vi.fn(),
  PresenterSession: class {
    close = vi.fn()
    park = vi.fn()
    constructor(
      actor: CallActor,
      _canvas: unknown,
      sink: (state: State) => void,
      _portrait: unknown,
      _voiceFirst: boolean,
      prefs: CallPreferences,
    ) {
      calls.push({ actor, prefs, close: this.close, park: this.park, sink })
      if (!cold) sink({ phase: 'Ready', idle: true, video: true, error: '', caption: '', engine })
    }
  },
}))

const features = document.createElement('script')
features.id = 'call-features'
features.type = 'application/json'

beforeEach(() => {
  const proto = HTMLDialogElement.prototype
  Object.defineProperties(proto, {
    showModal: {
      configurable: true,
      value() {
        this.setAttribute('open', '')
      },
    },
    close: {
      configurable: true,
      value() {
        this.removeAttribute('open')
      },
    },
  })
  features.textContent = JSON.stringify({ flash: ['jane'], photos: true, body: true, clones: ['Kit'] })
  document.body.append(features)
  history.replaceState(null, '', '/call?presenter=jane')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw Error('offline')
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  features.remove()
  calls.length = 0
  engine = undefined
  cold = false
  vi.unstubAllEnvs()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function openPicker() {
  fireEvent.click(screen.getByRole('button', { name: 'All avatars and settings' }))
  return within(screen.getByRole('dialog'))
}

it('switches the five presenters on the same page, releases the old call and keeps sharing opt-in', () => {
  render(<PhoneCall />)
  const nav = within(screen.getByRole('navigation'))
  expect(calls[0].actor).toBe('jane')
  for (const name of ['Mara', 'John', 'Jack', 'Sasha']) {
    const previous = calls.at(-1)!
    fireEvent.click(nav.getByRole('button', { name }))
    expect(previous.close).toHaveBeenCalled()
    expect(calls.at(-1)?.actor).toBe(name.toLowerCase())
    expect(location.search).toBe('?presenter=' + name.toLowerCase())
  }
  const panel = openPicker()
  expect(panel.queryByRole('button', { name: 'FlashHead' })).toBeNull()
  fireEvent.click(panel.getByRole('button', { name: 'Jane' }))
  fireEvent.click(panel.getByRole('button', { name: 'Full body' }))
  fireEvent.click(panel.getByRole('button', { name: 'FlashHead' }))
  fireEvent.change(panel.getByLabelText('Name'), { target: { value: 'Zoë' } })
  fireEvent.change(panel.getByLabelText('Voice'), { target: { value: 'clone:Kit' } })
  fireEvent.change(panel.getByLabelText('Personality'), { target: { value: 'warm' } })
  fireEvent.change(panel.getByLabelText(/Memory/), { target: { value: 'Our dog is Mo.' } })
  expect(calls).toHaveLength(5)
  fireEvent.click(panel.getByRole('button', { name: 'Start call' }))
  expect(calls.at(-1)?.prefs).toEqual({
    displayName: 'Zoë',
    clone: 'Kit',
    style: 'warm',
    memory: 'Our dog is Mo.',
    flash: true,
  })
  expect(location.search).toBe('?presenter=jane&renderer=flash')
  expect(document.title).not.toContain('Zoë')
  expect(localStorage.length).toBe(0)
})

it('stores a chosen profile only on request and never sends it from a deep link', () => {
  render(<PhoneCall />)
  const panel = openPicker()
  fireEvent.change(panel.getByLabelText('Name'), { target: { value: 'River' } })
  fireEvent.change(panel.getByLabelText(/Memory/), { target: { value: 'Green' } })
  fireEvent.click(panel.getByLabelText(/Save this avatar/))
  fireEvent.click(panel.getByRole('button', { name: 'Save and call' }))
  cleanup()
  render(<PhoneCall />)
  expect(calls.at(-1)?.prefs).toEqual({})
  const saved = openPicker()
  fireEvent.click(saved.getByRole('button', { name: 'River' }))
  expect((saved.getByLabelText(/Memory/) as HTMLTextAreaElement).value).toBe('Green')
  fireEvent.click(saved.getByRole('button', { name: 'Remove saved avatar' }))
  fireEvent.click(saved.getByRole('button', { name: /Confirm removal/ }))
  expect(localStorage.length).toBe(0)
})

it('only sends a private photo after permission and explicit selection, re-encoded without the original file', async () => {
  const image = { width: 810, height: 1280, close: vi.fn() }
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(image))
  const drawImage = vi.fn()
  const canvas: { getContext(type: '2d'): Pick<CanvasRenderingContext2D, 'drawImage'> | null } =
    HTMLCanvasElement.prototype
  vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage })
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/2Q==')
  render(<PhoneCall />)
  const panel = openPicker()
  const file = new File(['EXIF'], 'location.jpg', { type: 'image/jpeg' })
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } })
  const permission = await panel.findByRole('checkbox', { name: /my face/ })
  expect(drawImage).toHaveBeenCalledWith(image, 0, 235, 810, 810, 0, 0, 512, 512)
  expect(image.close).toHaveBeenCalledOnce()
  const call = panel.getByRole('button', { name: 'Start call' })
  expect(call.hasAttribute('disabled')).toBe(true)
  expect(calls).toHaveLength(1)
  fireEvent.change(panel.getByLabelText('Name'), { target: { value: 'Robin' } })
  fireEvent.click(permission)
  fireEvent.click(call)
  expect(calls.at(-1)?.prefs).toEqual({ displayName: 'Robin', photo: '/9j/2Q==' })
  expect(calls.at(-1)?.actor).toBe('mara')
  expect(localStorage.length).toBe(0)
})

it('accepts only same-origin gallery entries, disables unavailable modes and rejects malformed images', async () => {
  const guest = { name: 'Ari', photo: '/assets/presenter/cast/ari.jpg', voice: 'jane' }
  features.textContent = JSON.stringify({
    photos: true,
    cast: [
      guest,
      { ...guest, photo: 'https://example.com/a.jpg' },
      { ...guest, photo: '/assets/presenter/cast/../a.jpg' },
    ],
  })
  expect(callFeatures().cast).toEqual([guest])
  expect(validName('Name\nchange')).toBe(false)
  expect(validName('अमन')).toBe(true)
  expect(validName('Ana-María')).toBe(true)
  const saved = saveProfile({ actor: 'jane', prefs: { flash: true, clone: 'Kit' } })
  expect(savedCast({}).list[0].prefs).toEqual({})
  forgetProfile(saved.id)
  await expect(portraitJPEG(new Blob([], { type: 'image/svg+xml' }))).rejects.toThrow(/JPEG/)
})

it('accepts FlashHead shortcuts only for announced presets and refreshes warmup status on picker open', async () => {
  history.replaceState(null, '', '/call?presenter=mara&renderer=flash')
  const refresh = vi.fn(async () => Response.json({ flash: ['mara'] }))
  vi.stubGlobal('fetch', refresh)
  render(<PhoneCall />)
  expect(calls[0].prefs).toEqual({})
  expect(refresh).not.toHaveBeenCalled()
  const panel = openPicker()
  await panel.findByRole('button', { name: 'FlashHead' })
  expect(refresh).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledWith('/call?features=1', expect.objectContaining({ cache: 'no-store' }))
  cleanup()
  features.textContent = JSON.stringify({ flash: ['mara'] })
  engine = 'flash'
  render(<PhoneCall />)
  expect(calls.at(-1)?.prefs).toEqual({ flash: true })
  expect(screen.getByText('FlashHead')).toBeTruthy()
  cleanup()
  engine = 'pocket'
  render(<PhoneCall />)
  expect(screen.getByText('Pocket backup')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Steve Darlow/ })).toBeTruthy()
})

it('updates saved FlashHead options when the host finishes loading or loses the renderer', async () => {
  const refresh = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ flash: ['mara'] }))
    .mockResolvedValueOnce(Response.json({ flash: [] }))
  vi.stubGlobal('fetch', refresh)
  saveProfile({ actor: 'mara', prefs: { displayName: 'Ria', flash: true } })
  render(<PhoneCall />)
  const panel = openPicker()
  await panel.findByRole('button', { name: /FlashHead with Mara/ })
  fireEvent.click(panel.getByRole('button', { name: 'Ria' }))
  expect(panel.getByRole('button', { name: 'FlashHead' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(panel.getByRole('button', { name: 'Save and call' }))
  expect(calls.at(-1)?.prefs.flash).toBe(true)
  features.textContent = JSON.stringify({ flash: ['mara'] })
  const next = openPicker()
  await waitFor(() => expect(next.queryByRole('button', { name: 'FlashHead' })).toBeNull())
  fireEvent.click(next.getByRole('button', { name: 'Ria' }))
  fireEvent.click(next.getByRole('button', { name: 'Save and call' }))
  expect(calls.at(-1)?.prefs.flash).toBeUndefined()
})

it('keeps only the default voice when no voice bank is installed', () => {
  features.textContent = JSON.stringify({ voices: false })
  render(<PhoneCall />)
  const panel = openPicker()
  const voice = panel.getByLabelText('Voice') as HTMLSelectElement
  expect(voice.disabled).toBe(true)
  expect(voice.options).toHaveLength(1)
  expect(voice.value).toBe('')
})

it('keeps the selected face visible while cold without reporting a live picture or a ready call early', () => {
  vi.useFakeTimers()
  cold = true
  render(<PhoneCall />)
  const nav = within(screen.getByRole('navigation'))
  const image = () => document.querySelector('.pc-picture img:not([hidden])')?.getAttribute('src')
  expect(image()).toContain('orb-jane.webp')
  const mounted = [...document.querySelectorAll('.pc-picture img')]
  for (const name of ['Sasha', 'John', 'Jack', 'Jane']) {
    const previous = calls.at(-1)!
    const canvas = document.querySelector('canvas')
    fireEvent.click(nav.getByRole('button', { name }))
    expect(document.querySelector('canvas')).not.toBe(canvas)
    expect(image()).toContain('orb-' + name.toLowerCase() + '.webp')
    expect(mounted.includes(document.querySelector('.pc-picture img:not([hidden])')!)).toBe(true)
    act(() => previous.sink({ ...connected, idle: true, caption: 'Earlier reply' }))
    expect(screen.getByRole('status').textContent).toBe('Connecting')
    expect(screen.queryByText('Earlier reply')).toBeNull()
    expect(screen.getByRole('button', { name: 'Hands free' }).hasAttribute('disabled')).toBe(true)
  }
  act(() => vi.advanceTimersByTime(150))
  const current = calls.at(-1)!
  expect(current.actor).toBe('jane')
  act(() => current.sink(connected))
  expect(screen.getByRole('status').textContent).toBe('Ready')
  expect(image()).toContain('orb-jane.webp')
  expect(screen.getByLabelText('Loading portrait')).toBeTruthy()
  expect(document.querySelector('.pc-picture')?.getAttribute('data-live')).toBe('false')
  act(() => current.sink({ ...connected, idle: true }))
  expect(screen.queryByLabelText('Loading portrait')).toBeNull()
  expect(document.querySelector('.pc-picture')?.getAttribute('data-live')).toBe('true')
})

it('drops private pixels from a previous Mara session even when returning to the same preset', () => {
  cold = true
  vi.stubEnv('VITE_CALL_MARA', '/assets/presenter/mara.jpg')
  saveProfile({ actor: 'mara', prefs: { displayName: 'Guest', photo: '/9j/2Q==' } })
  render(<PhoneCall />)
  const panel = openPicker()
  fireEvent.click(panel.getByRole('button', { name: 'Guest' }))
  fireEvent.click(panel.getByRole('button', { name: 'Save and call' }))
  expect(document.querySelector('.pc-picture img:not([hidden])')?.getAttribute('src')).toBe(
    'data:image/jpeg;base64,/9j/2Q==',
  )
  const privateCall = calls.at(-1)!
  act(() => privateCall.sink({ ...connected, idle: true }))
  const privateCanvas = document.querySelector('canvas')
  fireEvent.click(screen.getByRole('button', { name: 'Mara' }))
  expect(document.querySelector('canvas')).not.toBe(privateCanvas)
  expect(document.querySelector('img[src^="data:"]')).toBeNull()
  expect(document.querySelector('.pc-picture img:not([hidden])')?.getAttribute('src')).toBe(
    '/assets/presenter/mara.jpg',
  )
  act(() => privateCall.sink({ ...connected, idle: true }))
  expect(screen.getByRole('status').textContent).toBe('Connecting')
  expect(document.querySelector('.pc-picture')?.getAttribute('data-live')).toBe('false')
})

function tap(name: string) {
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }))
}

it('shows every tap but starts only the first and last connections of a cold burst', () => {
  vi.useFakeTimers()
  render(<PhoneCall />)
  cold = true
  tap('Jack')
  expect(calls.map((call) => call.actor)).toEqual(['jane', 'jack'])
  expect(calls[0].park).toHaveBeenCalledOnce()
  const first = calls.at(-1)!
  for (const name of ['John', 'Sasha', 'John', 'Sasha', 'John', 'Jack', 'Sasha', 'Sasha']) {
    act(() => vi.advanceTimersByTime(25))
    tap(name)
    expect(document.querySelector('.pc-picture img:not([hidden])')?.getAttribute('src')).toContain(
      'orb-' + name.toLowerCase(),
    )
    expect(screen.getByRole('status').textContent).toBe('Connecting')
    expect(calls).toHaveLength(2)
  }
  act(() => first.sink({ ...connected, idle: true }))
  expect(screen.getByRole('status').textContent).toBe('Connecting')
  act(() => vi.advanceTimersByTime(150))
  expect(calls.map((call) => call.actor)).toEqual(['jane', 'jack', 'sasha'])
  tap('Sasha')
  act(() => vi.advanceTimersByTime(500))
  expect(calls).toHaveLength(3)
  // Even if Sasha is still cold, a later tap should start right away.
  tap('Jack')
  expect(calls).toHaveLength(4)
})

it.each(['end', 'picker', 'pagehide', 'hidden', 'unmount'])('cancels a pending switch on %s', (action) => {
  vi.useFakeTimers()
  render(<PhoneCall />)
  cold = true
  tap('Jack')
  tap('John')
  if (action === 'picker') openPicker()
  else if (action === 'hidden') {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
  } else if (action === 'pagehide') fireEvent(window, new Event('pagehide'))
  else if (action === 'end') fireEvent.click(screen.getByRole('button', { name: 'End call' }))
  else cleanup()
  act(() => vi.advanceTimersByTime(500))
  expect(calls.map((call) => call.actor)).toEqual(['jane', 'jack'])
  if (action === 'end') {
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(calls.at(-1)?.actor).toBe('john')
  }
})

it('connects completed revisits immediately and keeps the chosen profile on same-presenter retry', () => {
  vi.useFakeTimers()
  history.replaceState(null, '', '/call?presenter=jane&renderer=flash')
  render(<PhoneCall />)
  const previous = document.querySelector('canvas')
  act(() => calls[0].sink({ ...connected, phase: 'Offline' }))
  tap('Jane')
  expect(calls.at(-1)?.prefs).toEqual({ flash: true })
  expect(document.querySelector('canvas')).not.toBe(previous)
  for (const name of ['Jack', 'Jane', 'Jack', 'Jane', 'Jack', 'Jane']) {
    const before = calls.length
    tap(name)
    expect(calls).toHaveLength(before + 1)
    expect(calls.at(-1)?.actor).toBe(name.toLowerCase())
  }
  act(() => vi.advanceTimersByTime(500))
  expect(calls).toHaveLength(8)
})

it('ends an active session without parking and retries with a fresh canvas', () => {
  render(<PhoneCall />)
  const canvas = document.querySelector('canvas')
  fireEvent.click(screen.getByRole('button', { name: 'End call' }))
  expect(calls[0].close).toHaveBeenCalled()
  expect(calls[0].park).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
  expect(calls.map((call) => call.actor)).toEqual(['jane', 'jane'])
  expect(document.querySelector('canvas')).not.toBe(canvas)
  expect(calls[0].park).not.toHaveBeenCalled()
  fireEvent(window, new Event('pagehide'))
  expect(calls[1].close).toHaveBeenCalled()
  expect(calls[1].park).not.toHaveBeenCalled()
})

it.each(['end', 'pagehide', 'hidden', 'offline'])('redacts the guest on %s and reconnects only on request', (action) => {
  saveProfile({ actor: 'mara', prefs: { displayName: 'Robin', photo: '/9j/2Q==' } })
  render(<PhoneCall />)
  const panel = openPicker()
  fireEvent.click(panel.getByRole('button', { name: 'Robin' }))
  fireEvent.click(panel.getByRole('button', { name: 'Save and call' }))
  const guest = calls.at(-1)!
  const frame = screen.getByLabelText('Robin portrait')
  act(() => guest.sink({ ...connected, idle: true, caption: 'Private conversation' }))
  expect(document.querySelector('img[src^="data:"]')).toBeTruthy()
  if (action === 'end') fireEvent.click(screen.getByRole('button', { name: 'End call' }))
  if (action === 'pagehide') {
    openPicker()
    fireEvent(window, new Event('pagehide'))
  }
  if (action === 'hidden') {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    hidden.mockReturnValue(false)
  }
  if (action === 'offline')
    act(() => guest.sink({ ...connected, phase: 'Offline', idle: true, caption: 'Private conversation' }))
  expect(document.querySelector('canvas, img[src^="data:"], dialog')).toBeNull()
  expect(document.body.innerHTML).not.toMatch(/Robin|Private conversation/)
  expect(calls.at(-1)).toBe(guest)
  const settings = openPicker()
  expect(settings.getByRole('button', { name: 'Robin' })).toBeTruthy()
  fireEvent.click(settings.getByRole('button', { name: 'Close picker' }))
  fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
  expect(calls.at(-1)?.prefs).toEqual(guest.prefs)
  expect(screen.getByLabelText('Robin portrait')).not.toBe(frame)
})

it('distinguishes voice readiness from guest animation without covering the conversation', () => {
  cold = true
  saveProfile({ actor: 'mara', prefs: { displayName: 'Guest', photo: '/9j/2Q==' } })
  render(<PhoneCall />)
  const hint = () => screen.queryByText('You can talk while the face loads.')
  act(() => calls[0].sink(connected))
  expect(hint()).toBeNull()
  const panel = openPicker()
  fireEvent.click(panel.getByRole('button', { name: 'Guest' }))
  fireEvent.click(panel.getByRole('button', { name: 'Save and call' }))
  const guest = calls.at(-1)!
  expect(hint()).toBeNull()
  for (const phase of ['Ready', 'Listening', 'Thinking', 'Speaking'] as const) {
    act(() => guest.sink({ ...connected, phase, caption: 'Good morning.' }))
    expect(hint()).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(phase)
    expect(screen.getByText('Good morning.')).toBeTruthy()
  }
  for (const phase of ['Opening mic', 'Offline'] as const) {
    act(() => guest.sink({ ...connected, phase }))
    expect(hint()).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
  const resumed = calls.at(-1)!
  act(() => resumed.sink({ ...connected, idle: true }))
  expect(hint()).toBeNull()
  act(() => resumed.sink(connected))
  fireEvent.click(screen.getByRole('button', { name: 'End call' }))
  expect(hint()).toBeNull()
})

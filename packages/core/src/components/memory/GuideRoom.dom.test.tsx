import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseVisitSelection } from '../../services/memory/spatialVisits'
import type { Action, DialogueState } from '../../services/memory/guideChannel'
import { loadOfflineSpeech, supportsOfflineSpeech } from '../../services/memory/offlineSpeech'
import GuideRoom from './GuideRoom'

vi.mock('../../services/memory/offlineSpeech', () => ({
  loadOfflineSpeech: vi.fn(),
  supportsOfflineSpeech: vi.fn()
}))
vi.mock('./GuideScene', () => ({
  GuideScene: (props: { listening: boolean; speaking: boolean; wordIndex?: number }) => (
    <span data-testid="avatar">
      {props.listening ? 'listening' : props.speaking ? 'speaking ' + (props.wordIndex ?? 0) : 'idle'}
    </span>
  )
}))

const item = {
  objectId: '5'.repeat(32),
  label: 'Desk lamp',
  confirmed: true,
  accuracyM: null,
  earth: null,
  evidenceId: null
}
const before = {
  placeId: '1'.repeat(32),
  placeName: 'Workshop',
  roomId: '2'.repeat(32),
  roomName: 'Test room',
  visitId: '3'.repeat(32),
  observedAt: '2026-12-21T10:00:00.000Z',
  revision: 1,
  aligned: true,
  frameId: '4'.repeat(32),
  objects: [{ ...item, positionM: [0, 1, 2] }]
}
const after = {
  ...before,
  visitId: '7'.repeat(32),
  observedAt: '2026-12-25T10:00:00.000Z',
  objects: [{ ...item, positionM: [0.08, 1, 2] }]
}
const pair = parseVisitSelection({ schema: 'companion.visits.v1', visits: [before, after] })
const openMicrophones: Recognition[] = []
class Recognition {
  static available = vi.fn(async () => 'available')
  get processLocally() {
    return this.local
  }
  set processLocally(value: boolean) {
    this.local = value
  }
  local = false
  start() {
    if (!this.local) throw new Error('Remote speech must never start')
    openMicrophones.push(this)
  }
  abort = vi.fn()
  onresult!: (e: unknown) => void
  say(transcript: string, isFinal = true) {
    this.onresult({ results: [{ isFinal, 0: { transcript } }] })
  }
}
const remote = { name: 'Hazel Premium', lang: 'en-GB', localService: false }
const voices = [
  remote,
  ...['David', 'Hazel', 'Libby'].map((name, i) => ({ name, lang: i ? 'en-GB' : 'en-US', localService: true }))
]
const synth = {
  getVoices: vi.fn(() => voices),
  speak: vi.fn<(line: SpeechSynthesisUtterance) => void>(),
  cancel: vi.fn()
}
let saved: DialogueState
const request = vi.fn(async (action: Action) => {
  if (action.action === 'append') {
    expect(action.version).toBe(saved.version)
    saved = { version: saved.version + 1, turns: [...saved.turns, action.turn] }
  }
  return saved
})
const current = vi.fn(() => true)
const avatar = () => screen.getByTestId('avatar').textContent
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const click = (name: string) => fireEvent.click(button(name))
async function open() {
  const view = render(<GuideRoom selection={{ pair, current, dialogue: { guide: 'oscar', request } }} />)
  await screen.findByText('Connected to Memory')
  return view
}

beforeEach(() => {
  saved = { version: 0, turns: [] }
  openMicrophones.length = 0
  vi.clearAllMocks()
  synth.speak.mockReset()
  current.mockReturnValue(true)
  synth.getVoices.mockReturnValue(voices)
  vi.mocked(supportsOfflineSpeech).mockReturnValue(false)
  vi.stubGlobal('SpeechRecognition', Recognition)
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      text: string
      constructor(text: string) {
        this.text = text
      }
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('requires opt-in, ignores partial text, interrupts on tap and carries the latest evidence across spoken handoffs', async () => {
  await open()
  click('Voice chat')
  expect(screen.getByText(/automatically saves each final transcript/)).toBeTruthy()
  expect(openMicrophones).toHaveLength(0)
  click('Start voice chat')
  await waitFor(() => expect(openMicrophones).toHaveLength(1))
  expect(avatar()).toBe('listening')
  act(() => openMicrophones[0].say('Oscar', false))
  expect(saved.turns).toHaveLength(0)
  await act(async () => openMicrophones[0].say('Oscar, where is the lamp?'))
  expect(openMicrophones[0].abort).toHaveBeenCalled()
  expect(saved.turns[0]).toMatchObject({ guide: 'oscar', objectId: item.objectId })
  const first = synth.speak.mock.calls[0][0]
  expect(first.voice).toMatchObject({ name: 'David', localService: true })
  expect(avatar()).toBe('idle')
  act(() => first.onstart?.call(first, {} as SpeechSynthesisEvent))
  act(() => first.onboundary?.call(first, { name: 'word', charIndex: 4 } as SpeechSynthesisEvent))
  expect(avatar()).toBe('speaking 4')
  expect(openMicrophones).toHaveLength(1)
  click('Interrupt and listen')
  expect(first.onend).toBeNull()
  expect(synth.cancel).toHaveBeenCalledOnce()
  expect(avatar()).toBe('idle')
  await waitFor(() => expect(openMicrophones).toHaveLength(2))
  synth.speak.mockImplementation((line) => {
    line.onstart?.call(line, {} as SpeechSynthesisEvent)
    line.onend?.call(line, {} as SpeechSynthesisEvent)
  })
  await act(async () => openMicrophones[1].say('Hey June, how far did it move?'))
  expect(saved.turns[1]).toMatchObject({
    guide: 'june',
    objectId: item.objectId,
    answer: expect.stringContaining('8.0 cm')
  })
  expect(synth.speak.mock.calls.at(-1)?.[0].voice?.name).toBe('Hazel')
  await waitFor(() => expect(openMicrophones).toHaveLength(3))
  await act(async () => openMicrophones[2].say('Iris, how sure are you?'))
  expect(saved.turns[2]).toMatchObject({ guide: 'iris', objectId: item.objectId })
  expect(synth.speak.mock.calls.at(-1)?.[0].voice?.name).toBe('Libby')
  await waitFor(() => expect(openMicrophones).toHaveLength(4))
  await act(async () => openMicrophones[3].say('Stop listening.'))
  expect(saved.turns).toHaveLength(3)
  expect(screen.getByText('Voice chat stopped.')).toBeTruthy()
  expect(avatar()).toBe('idle')
})

it('leaves dictation as an editable draft and never falls through to a remote voice', async () => {
  synth.getVoices.mockReturnValue([remote])
  await open()
  click('Voice chat')
  expect(button('Start voice chat').disabled).toBe(true)
  click('Dictate on this device')
  await waitFor(() => expect(openMicrophones).toHaveLength(1))
  await act(async () => openMicrophones[0].say('Where is the lamp?'))
  expect(screen.getByDisplayValue('Where is the lamp?')).toBeTruthy()
  expect(saved.turns).toHaveLength(0)
  click('Send message')
  await screen.findByText('Saved in Memory')
  click('Read Oscar reply')
  await screen.findByText(/Could not speak/)
  expect(synth.speak).not.toHaveBeenCalled()
})

it.each(['hide', 'guide', 'stop', 'revoked', 'leave'])('drops late transcripts on %s', async (mode) => {
  const view = await open()
  click('Voice chat')
  click('Start voice chat')
  await waitFor(() => expect(openMicrophones).toHaveLength(1))
  if (mode === 'hide') {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
  } else if (mode === 'guide') click('June')
  else if (mode === 'stop') click('Stop voice chat')
  else if (mode === 'revoked') current.mockReturnValue(false)
  else view.unmount()
  await act(async () => openMicrophones[0].say('Late transcript'))
  expect(openMicrophones[0].abort).toHaveBeenCalled()
  expect(saved.turns).toHaveLength(0)
  expect(synth.speak).not.toHaveBeenCalled()
})

it('keeps the question for review and ends voice chat on an unconfirmed save', async () => {
  await open()
  click('Voice chat')
  click('Start voice chat')
  await waitFor(() => expect(openMicrophones).toHaveLength(1))
  request.mockResolvedValueOnce({ version: 1, turns: [] })
  await act(async () => openMicrophones[0].say('Where is the lamp?'))
  expect(screen.getByText(/Save not confirmed/)).toBeTruthy()
  expect(screen.getByDisplayValue('Where is the lamp?')).toBeTruthy()
  expect(synth.speak).not.toHaveBeenCalled()
  expect(screen.queryByText('Stop voice chat')).toBeNull()
})

it('never speaks a saved answer if stopped while waiting for Memory', async () => {
  await open()
  click('Voice chat')
  click('Start voice chat')
  await waitFor(() => expect(openMicrophones).toHaveLength(1))
  let confirm!: () => void
  request.mockImplementationOnce(
    (action) =>
      new Promise((resolve) => {
        if (action.action === 'append') confirm = () => resolve({ version: 1, turns: [action.turn] })
      })
  )
  await act(async () => openMicrophones[0].say('Where is the lamp?'))
  click('Stop voice chat')
  await act(async () => confirm())
  expect(screen.getByText('Saved in Memory')).toBeTruthy()
  expect(synth.speak).not.toHaveBeenCalled()
})

it('offers a direct typing fallback when on-device recognition and downloads are unavailable', async () => {
  vi.stubGlobal('SpeechRecognition', undefined)
  await open()
  click('Voice chat')
  expect(screen.queryByRole('button', { name: 'Start voice chat' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Download speech recognition' })).toBeNull()
  click('Type a question')
  const input = screen.getByRole('textbox', { name: 'Message your guide' })
  expect(document.activeElement).toBe(input)
  fireEvent.change(input, { target: { value: 'Where is the lamp?' } })
  click('Send message')
  await screen.findByText('Saved in Memory')
  expect(openMicrophones).toHaveLength(0)
  expect(loadOfflineSpeech).not.toHaveBeenCalled()
})

it('loads recognition only on request, primes on the next tap and tears down the model on pagehide', async () => {
  vi.stubGlobal('SpeechRecognition', undefined)
  vi.mocked(supportsOfflineSpeech).mockReturnValue(true)
  const prime = vi.fn()
  const listen = vi.fn(async () => 'What changed?')
  vi.mocked(loadOfflineSpeech).mockResolvedValue({ prime, listen })
  await open()
  click('Voice chat')
  expect(loadOfflineSpeech).not.toHaveBeenCalled()
  click('Download speech recognition')
  await screen.findByText('On-device recognition ready.')
  expect(listen).not.toHaveBeenCalled()
  click('Dictate on this device')
  expect(prime).toHaveBeenCalledOnce()
  await screen.findByDisplayValue('What changed?')
  expect(saved.turns).toHaveLength(0)
  fireEvent(window, new Event('pagehide'))
  expect(vi.mocked(loadOfflineSpeech).mock.calls[0][0].aborted).toBe(true)
})

it('unblocks after a successful automatic refresh without reopening a mic or replaying a turn', async () => {
  await open()
  click('Voice chat')
  click('Start voice chat')
  await waitFor(() => expect(openMicrophones).toHaveLength(1))
  request.mockRejectedValueOnce(new Error('brief outage'))
  fireEvent(window, new Event('online'))
  await screen.findByText(/Could not sync/)
  await waitFor(() => expect(screen.queryByText('Stop voice chat')).toBeNull())
  fireEvent(window, new Event('online'))
  await screen.findByText('Connected to Memory')
  expect(button('What moved?').disabled).toBe(false)
  expect(request.mock.calls.every(([q]) => q.action === 'read')).toBe(true)
  expect(openMicrophones).toHaveLength(1)
})

it('keeps the unconfirmed save warning across failed and successful background reads', async () => {
  await open()
  request.mockRejectedValueOnce(new Error('no receipt'))
  click('What moved?')
  await screen.findByText(/Save not confirmed/)
  request.mockRejectedValueOnce(new Error('offline'))
  await act(async () => {
    fireEvent(window, new Event('online'))
  })
  await act(async () => {
    fireEvent(window, new Event('online'))
  })
  expect(screen.getByText(/Save not confirmed/)).toBeTruthy()
  expect(button('Send message').disabled).toBe(true)
  click('Refresh conversation')
  await screen.findByText('Connected to Memory')
  expect(request.mock.calls.filter(([q]) => q.action === 'append')).toHaveLength(1)
})

it.each(['', 'A different question'])(
  'recognizes a lost receipt by exact turn without overwriting a later draft [%s]',
  async (later) => {
    await open()
    request
      .mockImplementationOnce(async (action) => {
        if (action.action !== 'append') throw new Error()
        saved = { version: 1, turns: [action.turn] }
        throw new Error('connection lost after commit')
      })
      .mockRejectedValueOnce(new Error('still offline'))
    click('What moved?')
    await screen.findByText(/Save not confirmed/)
    const box = screen.getByRole('textbox') as HTMLInputElement
    if (later) fireEvent.change(box, { target: { value: later } })
    fireEvent(window, new Event('online'))
    await screen.findByText(/Saved in Memory|Connected to Memory|Saved to Memory/)
    expect(box.value).toBe(later)
    expect(request.mock.calls.filter(([q]) => q.action === 'append')).toHaveLength(1)
    expect(synth.speak).not.toHaveBeenCalled()
  }
)

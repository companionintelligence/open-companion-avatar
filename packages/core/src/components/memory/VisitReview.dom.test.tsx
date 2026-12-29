import { afterEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { portalAccountSession } from '../../services/account/portalAccountSession'
import { CAST } from '../../services/characters'
import { RoomVisits, VisitReview } from './VisitReview'

const session = { version: 1, accountId: 'owner', canRead: true, canWrite: false }
const objectId = '5'.repeat(32)
const item = { objectId, label: 'Drill', confirmed: true, accuracyM: 0.1, evidenceId: '6'.repeat(32) }
const before = {
  placeId: '1'.repeat(32),
  placeName: 'Workshop',
  roomId: '2'.repeat(32),
  roomName: 'Storage',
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
  objects: [{ ...item, positionM: [2, 1, 2] }]
}
const answer = { before, after, changes: [{ objectId, label: 'Drill', status: 'moved', distanceM: 2 }] }
const page = { visits: [after, before], nextCursor: null }
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
async function connect() {
  fireEvent.click(screen.getByText('Connect directly to Memory'))
  fireEvent.change(screen.getByLabelText('Memory address'), { target: { value: 'https://memory.test' } })
  fireEvent.change(screen.getByLabelText('Memory session token'), { target: { value: 'synthetic-owner' } })
  fireEvent.click(screen.getByText('Read visits'))
  await screen.findByText(/2 visits loaded/)
}
it('shows both sources and holds private speech until a fresh check, clearing the session on persona change', async () => {
  const speak = vi.fn(),
    cancel = vi.fn()
  const local = { localService: true, lang: 'en_GB', name: 'Hazel' }
  const voices = [
    { localService: false, lang: 'en-GB', name: 'Libby (Premium)' },
    { localService: true, lang: 'en-GB', name: 'Daniel' },
    local
  ]
  vi.stubGlobal('speechSynthesis', { speak, cancel, getVoices: () => voices })
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      text: string
      constructor(text: string) {
        this.text = text
      }
    }
  )
  const replies = [session, page, answer, answer]
  const network = vi.fn(async () => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  const { rerender } = render(<VisitReview avatar={CAST[0].source} />)
  expect(network).not.toHaveBeenCalled()
  await connect()
  fireEvent.click(screen.getByText(/what moved/))
  await screen.findByText('See evidence')
  expect(screen.getByText(/I compared two visits/).textContent).toContain('Drill moved 2.00 m')
  expect(screen.getAllByText('6'.repeat(32))).toHaveLength(2)
  expect(speak).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText(/Read aloud/))
  await screen.findByText('Stop reading')
  expect(network).toHaveBeenCalledTimes(4)
  expect(speak).toHaveBeenCalledWith(expect.objectContaining({ voice: local, pitch: 0.97, text: expect.stringContaining('2.00 m') }))
  rerender(<VisitReview avatar={CAST[1].source} />)
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(/Drill/)).toBeNull()
  expect(screen.queryByText('Disconnect and clear')).toBeNull()
})
it('drops a delayed comparison when the reader disconnects', async () => {
  let finish: (value: Response) => void = () => {}
  const delayed = new Promise<Response>((resolve) => {
    finish = resolve
  })
  const replies = [session, page]
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => (replies.length ? Response.json(replies.shift()) : delayed))
  )
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  fireEvent.click(screen.getByText(/what moved/))
  fireEvent.click(screen.getByText('Disconnect and clear'))
  await act(async () => finish(Response.json(answer)))
  expect(screen.queryByText(/Drill/)).toBeNull()
  expect(screen.queryByText(/Storage/)).toBeNull()
})

it('answers typed questions locally and shows no result when access is withdrawn', async () => {
  const replies = [session, page, answer]
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    replies.length ? Response.json(replies.shift()) : new Response(null, { status: 403 })
  )
  vi.stubGlobal('fetch', fetch)
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  const prompt = 'When did you last see my drill?'
  fireEvent.change(screen.getByLabelText('Ask about these visits'), { target: { value: prompt } })
  fireEvent.click(screen.getByText('Ask about an object'))
  await screen.findByText(/last recorded sighting/)
  expect(screen.getByText(/last recorded sighting/).textContent).toContain('Dec 25')
  expect(JSON.stringify(fetch.mock.calls)).not.toContain(prompt)
  fireEvent.click(screen.getByText(/Read aloud/))
  await screen.findByRole('alert')
  expect(screen.queryByText(/Drill/)).toBeNull()
  expect(screen.queryByLabelText('Ask about these visits')).toBeNull()
})
it('requires local recognition and cancels a pending question on a persona switch', async () => {
  const track = vi.fn<(recognizer: Recognizer) => void>()
  const cancel = vi.fn()
  class Recognizer {
    static available = vi.fn(async () => 'available')
    get processLocally() {
      return this.local
    }
    set processLocally(x: boolean) {
      this.local = x
    }
    private local = false
    start() {
      track(this)
    }
    abort = cancel
    onresult?: (e: unknown) => void
  }
  vi.stubGlobal('SpeechRecognition', Recognizer)
  const replies = [session, page, answer]
  const network = vi.fn(async () => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  const { rerender } = render(<VisitReview avatar={CAST[0].source} allowMic />)
  await connect()
  await act(async () => {
    fireEvent.click(screen.getByText('Ask by voice'))
  })
  expect(track.mock.calls[0][0].processLocally).toBe(true)
  expect(Recognizer.available).toHaveBeenCalledWith({ langs: ['en-US'], processLocally: true })
  await act(async () =>
    track.mock.calls[0][0].onresult?.({ results: [{ isFinal: true, 0: { transcript: 'Where was my drill?' } }] })
  )
  expect(screen.getByText(/last recorded sighting/).textContent).toContain('2.00, 1.00, 2.00')
  expect(network).toHaveBeenCalledTimes(3)
  await act(async () => {
    fireEvent.click(screen.getByText('Ask by voice'))
  })
  rerender(<VisitReview avatar={CAST[1].source} allowMic />)
  expect(cancel).toHaveBeenCalledTimes(2)
  await act(async () =>
    track.mock.calls[1][0].onresult?.({ results: [{ isFinal: true, 0: { transcript: 'What moved?' } }] })
  )
  expect(network).toHaveBeenCalledTimes(3)
  expect(screen.queryByText(/Drill/)).toBeNull()
})
it('never falls back to an online recognition engine', async () => {
  const start = vi.fn()
  vi.stubGlobal(
    'SpeechRecognition',
    class {
      start = start
    }
  )
  const replies = [session, page]
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(replies.shift()))
  )
  render(<VisitReview avatar={CAST[0].source} allowMic />)
  await connect()
  expect(screen.queryByText('Ask by voice')).toBeNull()
  expect(screen.getByLabelText('Ask about these visits')).toBeDefined()
  expect(start).not.toHaveBeenCalled()
})

const summaries = page.visits.map(
  ({ placeId, roomId, visitId, revision, observedAt, placeName, roomName, objects }) => ({
    placeId,
    roomId,
    visitId,
    revision,
    observedAt,
    placeName,
    roomName,
    objectCount: objects.length
  })
)
it('drops a delayed picker page when a Portal account takes over the tab', async () => {
  const subscribers = new Set<() => void>()
  vi.spyOn(portalAccountSession, 'subscribe').mockImplementation((listener) => {
    subscribers.add(listener)
    return () => subscribers.delete(listener)
  })
  const replies = [
    { ...session, canSummarize: true },
    { visits: summaries, nextCursor: 'older' }
  ]
  let finish: (value: Response) => void = () => {}
  const delayed = new Promise<Response>((resolve) => {
    finish = resolve
  })
  const network = vi.fn(async (_url: string, _init: RequestInit) =>
    replies.length ? Response.json(replies.shift()) : delayed
  )
  vi.stubGlobal('fetch', network)
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  fireEvent.click(screen.getByText('Load older visits'))
  const snapshot = portalAccountSession.getSnapshot()
  const identity = vi.spyOn(portalAccountSession, 'getSnapshot')
  act(() => {
    identity.mockReturnValue({
      ...snapshot,
      status: 'signedIn',
      profile: { subject: 'next', name: null, email: null, picture: null }
    })
    subscribers.forEach((fn) => fn())
    identity.mockReturnValue(snapshot)
    subscribers.forEach((fn) => fn())
  })
  await act(async () =>
    finish(Response.json({ visits: [{ ...summaries[1], visitId: 'a'.repeat(32) }], nextCursor: null }))
  )
  expect(network.mock.calls[2][1].signal?.aborted).toBe(true)
  expect(screen.queryByText(/Storage/)).toBeNull()
  expect(screen.queryByText('Disconnect and clear')).toBeNull()
})
it('clears the picker on a stale summary instead of showing an unrelated answer', async () => {
  const replies = [
    { ...session, canSummarize: true },
    { visits: summaries, nextCursor: null },
    { ...answer, before: { ...before, revision: 2 } }
  ]
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(replies.shift()))
  )
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  expect(screen.queryByText(/Drill/)).toBeNull()
  fireEvent.click(screen.getByText(/what moved/))
  await screen.findByRole('alert')
  expect(screen.queryByText(/Storage|Drill/)).toBeNull()
  expect(screen.queryByText('Disconnect and clear')).toBeNull()
})

const localPair = JSON.stringify({
  schema: 'companion.visits.v1',
  visits: [before, after].map((v) => ({
    ...v,
    roomName: 'Studio · upload times',
    objects: v.objects.map((o) => ({ ...o, earth: null }))
  }))
})
const pick = (text = async () => localPair) =>
  fireEvent.change(screen.getByLabelText(/private visit file/i), {
    target: { files: [{ size: localPair.length, text }] }
  })
const enter = () => fireEvent.click(screen.getByText('Review a private file on this device'))

it('keeps files and questions off the network, labels upload dates and forgets the file on mode or avatar change', async () => {
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  render(<RoomVisits />)
  enter()
  expect(screen.queryByText('Connect directly to Memory')).toBeNull()
  expect(screen.queryByText('Sign in')).toBeNull()
  pick()
  await screen.findByText('Upload times')
  expect(screen.getAllByText(/in what order the scans were taken/).length).toBeGreaterThan(0)
  expect(screen.getByText('Drill moved 2.00 m between sightings.')).toBeTruthy()
  expect(screen.queryByText(/Open in (Compass|Atlas)/)).toBeNull()
  expect(screen.queryByLabelText('Earlier scan')).toBeNull()
  fireEvent.change(screen.getByLabelText('Ask about these visits'), {
    target: { value: 'When was the drill last seen?' }
  })
  fireEvent.click(screen.getByText('Ask about an object'))
  expect(screen.getByText(/Record A was uploaded/)).toBeTruthy()
  fireEvent.click(screen.getByText('See evidence'))
  expect(screen.getAllByText('6'.repeat(32))).toHaveLength(2)
  const avatar = screen.getByLabelText('Avatar') as HTMLSelectElement
  fireEvent.change(avatar, { target: { value: CAST.find((c) => c.source !== avatar.value)!.source } })
  expect(screen.queryByText('Upload times')).toBeNull()
  pick()
  await screen.findByText('Upload times')
  fireEvent.click(screen.getByText('Clear and return to Memory'))
  expect(screen.queryByLabelText('Private visit file')).toBeNull()
  expect(screen.getByText('Connect directly to Memory')).toBeTruthy()
  enter()
  expect(screen.queryByText('Upload times')).toBeNull()
  expect(network).not.toHaveBeenCalled()
})

it('forgets earlier results for invalid files, cancellation and account changes during reads', async () => {
  const subscribers = new Set<() => void>()
  vi.spyOn(portalAccountSession, 'subscribe').mockImplementation((listener) => {
    subscribers.add(listener)
    return () => subscribers.delete(listener)
  })
  const snapshot = portalAccountSession.getSnapshot()
  const identity = vi.spyOn(portalAccountSession, 'getSnapshot')
  render(<RoomVisits />)
  enter()
  pick()
  await screen.findByText('Upload times')
  pick(async () => 'invalid')
  await screen.findByRole('alert')
  expect(screen.queryByText('Upload times')).toBeNull()
  let finish!: (text: string) => void
  const pending = () =>
    new Promise<string>((resolve) => {
      finish = resolve
    })
  pick(pending)
  fireEvent.click(screen.getByText('Clear private file'))
  await act(async () => finish(localPair))
  expect(screen.queryByText('Upload times')).toBeNull()
  pick(pending)
  act(() => {
    identity.mockReturnValue({
      ...snapshot,
      status: 'signedIn',
      profile: { subject: 'next', name: null, email: null, picture: null }
    })
    subscribers.forEach((listener) => listener())
  })
  await act(async () => finish(localPair))
  expect(screen.queryByLabelText('Private visit file')).toBeNull()
  expect(screen.queryByText('Upload times')).toBeNull()
})

const optIn = 'Ask my connected Memory AI about these visits'
const capable = { ...session, canAsk: true }
it('offers no AI checkbox before connecting or for a legacy or restricted reader', async () => {
  const replies = [session, page, answer, { ...session, canAsk: false }, page]
  const network = vi.fn(async (_url: string, _init: RequestInit) => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  render(<VisitReview avatar={CAST[0].source} />)
  fireEvent.click(screen.getByText('Connect directly to Memory'))
  fireEvent.change(screen.getByLabelText('Memory address'), { target: { value: 'https://one.example' } })
  fireEvent.click(screen.getByText('Check server address'))
  expect(screen.queryByLabelText(optIn)).toBeNull()
  fireEvent.change(screen.getByLabelText('Memory address'), { target: { value: 'https://two.example' } })
  fireEvent.change(screen.getByLabelText('Memory session token'), { target: { value: 'synthetic-owner' } })
  fireEvent.click(screen.getByText('Read visits'))
  await screen.findByText(/2 visits loaded/)
  expect(screen.queryByLabelText(optIn)).toBeNull()
  fireEvent.click(screen.getByText(/what moved/))
  await screen.findByText('See evidence')
  fireEvent.click(screen.getByText('Disconnect and clear'))
  await connect()
  expect(screen.queryByLabelText(optIn)).toBeNull()
  expect(network.mock.calls.some(([url]) => url.endsWith('/ask'))).toBe(false)
})

it('confines AI permission to a verified connection and selected pair', async () => {
  const extra = { ...before, visitId: 'a'.repeat(32), observedAt: '2026-12-18T10:00:00.000Z' }
  const replies = [
    capable,
    { ...page, visits: [after, before, extra] },
    answer,
    capable,
    { text: 'Grounded response.', thingIds: [objectId] },
    capable,
    { ...capable, accountId: 'second' },
    page,
    answer
  ]
  const network = vi.fn(async (_url: string, _init: RequestInit) => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  render(<VisitReview avatar={CAST[0].source} />)
  fireEvent.click(screen.getByText('Connect directly to Memory'))
  fireEvent.change(screen.getByLabelText('Memory address'), { target: { value: 'https://one.example' } })
  fireEvent.change(screen.getByLabelText('Memory session token'), { target: { value: 'synthetic-owner' } })
  fireEvent.click(screen.getByText('Read visits'))
  await screen.findByText(/3 visits loaded/)
  const checkbox = () => screen.getByLabelText(optIn) as HTMLInputElement
  expect(checkbox().checked).toBe(false)
  fireEvent.click(checkbox())
  fireEvent.click(screen.getByText(/what moved/))
  await screen.findByText('Grounded response.')
  fireEvent.change(screen.getByLabelText(/Earlier scan/), { target: { value: extra.visitId } })
  expect(screen.queryByText('Grounded response.')).toBeNull()
  expect(checkbox().checked).toBe(false)
  fireEvent.change(screen.getByLabelText(/Earlier scan/), { target: { value: before.visitId } })
  expect(checkbox().checked).toBe(false)
  fireEvent.click(checkbox())
  fireEvent.click(screen.getByText('Disconnect and clear'))
  await connect()
  expect(checkbox().checked).toBe(false)
  fireEvent.click(screen.getByText(/what moved/))
  await screen.findByText('See evidence')
  expect(network.mock.calls.filter(([url]) => url.endsWith('/ask')).map(([url]) => new URL(url).origin)).toEqual([
    'https://one.example'
  ])
})

it('keeps mixed dates neutral in the picker, spoken answers and evidence without an AI opt-in', async () => {
  const uploaded = { ...after, roomName: 'Storage · upload times' }
  const replies = [capable, { ...page, visits: [uploaded, before] }, { ...answer, after: uploaded }]
  const network = vi.fn(async (_url: string, _init: RequestInit) => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  expect(screen.queryByLabelText(optIn)).toBeNull()
  expect(screen.getByLabelText(/Record A/)).toBeTruthy()
  expect(screen.getByLabelText(/Record B/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Ask about these visits'), {
    target: { value: 'When was the drill last seen?' }
  })
  fireEvent.click(screen.getByText('Ask about an object'))
  await screen.findByText(/Record A is dated/)
  expect(screen.getByText(/Record B was uploaded/)).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/earlier|later|last recorded|latest|capture time/i)
  expect(screen.getAllByText(/^Uploaded /, { selector: 'time' })).toHaveLength(1)
  expect(network.mock.calls.some(([url]) => url.endsWith('/ask'))).toBe(false)
})

it('drops generated answers if permission is withdrawn before they can be read aloud', async () => {
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', { speak, getVoices: () => [{ localService: true, lang: 'en-US' }] })
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  const replies = [
    capable,
    page,
    answer,
    capable,
    { text: 'Accepted.', thingIds: [objectId] },
    capable,
    answer,
    capable,
    { text: 'Withdrawn.', thingIds: [objectId] },
    session
  ]
  const network = vi.fn(async () => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  fireEvent.click(screen.getByLabelText(optIn))
  fireEvent.click(screen.getByText(/what moved/))
  await screen.findByText('Accepted.')
  fireEvent.click(screen.getByText(/Read aloud/))
  await screen.findByRole('alert')
  expect(screen.queryByText(/Accepted\.|Withdrawn\./)).toBeNull()
  expect(screen.queryByText('See evidence')).toBeNull()
  expect(screen.queryByLabelText(optIn)).toBeNull()
  expect(speak).not.toHaveBeenCalled()
})

it('uses the local fit for unregistered scans even after model opt-in and shows estimated coordinates', async () => {
  const positions = [
    [1, 2, 0],
    [0, 0, 0],
    [3, 1, 0],
    [1, 2, 3],
    [3, 2, 1],
    [2, 1, 3]
  ]
  const [a, b] = [before, after].map((v, index) => ({
    ...v,
    aligned: false,
    frameId: null,
    objects: positions.map(([x, y, z], i) => ({
      ...item,
      accuracyM: 0.01,
      objectId: String(i + 1).repeat(32),
      label: i ? 'Mark ' + i : 'Drill',
      positionM: index ? [x + 5 + (i ? 0 : 0.6), y, z] : [x, y, z]
    }))
  }))
  const changes = b.objects.map(({ objectId, label }) => ({ objectId, label, status: 'unverified', distanceM: null }))
  const replies = [capable, { visits: [b, a], nextCursor: null }, { before: a, after: b, changes }]
  const network = vi.fn(async (_url: string) => Response.json(replies.shift()))
  vi.stubGlobal('fetch', network)
  render(<VisitReview avatar={CAST[0].source} />)
  await connect()
  fireEvent.click(screen.getByLabelText(optIn))
  fireEvent.change(screen.getByLabelText('Ask about these visits'), { target: { value: 'Did my drill move?' } })
  fireEvent.click(screen.getByText('Ask about an object'))
  const response = await screen.findByText(/5 of 6 matched landmarks/)
  expect(response.textContent).toContain('Possible movement of 60.0 cm')
  expect(network.mock.calls.some(([url]) => url.endsWith('/ask'))).toBe(false)
  fireEvent.click(screen.getByText('See evidence'))
  expect(screen.getByText(/Estimated positions/).textContent).toContain('B · 1.60, 2.00, 0.00')
})

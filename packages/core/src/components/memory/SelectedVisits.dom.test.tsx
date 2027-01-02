import { StrictMode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { portalAccountSession } from '../../services/account/portalAccountSession'
import { reviewOrigin } from '../../services/memory/visitSelection'
import { RoomVisits } from './VisitReview'

const origin = 'https://memory.example:8443'
const route = (from: string) => '#spatial-review?' + new URLSearchParams({ from })
const item = {
  objectId: '5'.repeat(32),
  label: 'Drill',
  confirmed: true,
  accuracyM: null,
  positionM: [0, 1, 2],
  earth: null,
  evidenceId: null
}
const a = {
  placeId: '1'.repeat(32),
  placeName: 'Workshop',
  roomId: '2'.repeat(32),
  roomName: 'Storage · upload times',
  visitId: '3'.repeat(32),
  observedAt: '2026-12-21T10:00:00.000Z',
  revision: 1,
  aligned: true,
  frameId: '4'.repeat(32),
  objects: [item]
}
const b = {
  ...a,
  visitId: '7'.repeat(32),
  observedAt: '2026-12-25T10:00:00.000Z'
}
const open = {
  type: 'companion.review.open.v1',
  pair: { schema: 'companion.visits.v1', visits: [a, b] }
}
const renew = 'companion.review.renew.v1'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

it('allows only a single exact HTTPS or local development origin', () => {
  for (const url of [origin, 'http://127.0.0.1:8100', 'http://localhost']) expect(reviewOrigin(route(url))).toBe(url)
  for (const url of [
    'null',
    'http://memory.test',
    'http://localhost.test',
    'https://a@b',
    'https://a/',
    'https://a#b',
    'https://a?b'
  ]) {
    expect(reviewOrigin(route(url))).toBeNull()
  }
  expect(reviewOrigin(route(origin) + '&from=https://a')).toBeNull()
})

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

async function mountReview(query = '?visits') {
  vi.useFakeTimers()
  const network = vi.fn()
  const parent = vi.fn()
  const close = vi.fn()
  const postMessage = vi.fn()
  const port1 = {
    onmessage: null as null | ((event: { data: unknown }) => void),
    close,
    postMessage
  }
  const port2 = {}
  vi.stubGlobal('opener', { postMessage: parent })
  vi.stubGlobal('fetch', network)
  vi.stubGlobal(
    'MessageChannel',
    class {
      port1 = port1
      port2 = port2
    }
  )
  history.replaceState(null, '', '/' + query + route(origin))
  await act(async () => {
    render(
      <StrictMode>
        <RoomVisits />
      </StrictMode>
    )
  })
  return { parent, network, port1, port2, postMessage, close }
}

async function start() {
  const { parent, network, port1, port2, postMessage, close } = await mountReview()
  advance(450)
  expect(parent).toHaveBeenCalledExactlyOnceWith('companion.review.ready.v1', origin, [port2])
  expect(window.opener).toBeNull()
  expect(location.href).not.toContain('memory.example')
  expect(screen.getByText(origin)).toBeTruthy()
  const receive = port1.onmessage!
  const send = (data: unknown) => act(() => receive({ data }))
  const closed = () => {
    expect(postMessage).toHaveBeenCalledExactlyOnceWith('companion.review.closed.v1')
    expect(close).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/This review has ended/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Storage|Drill|Workshop/)
    expect(network).not.toHaveBeenCalled()
  }
  return { send, closed }
}

it('does not start the private handoff during popup activation or before confirmation', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const { parent, postMessage, port1, port2 } = await mountReview('?visits&voiceReview=1')
  const visibility = (value: boolean) => {
    hidden.mockReturnValue(value)
    fireEvent(document, new Event('visibilitychange'))
  }
  const confirm = screen.getByRole('button', {
    name: 'Continue with this Memory'
  })
  advance(1250)
  visibility(true)
  fireEvent.click(confirm)
  advance(1000)
  visibility(false)
  advance(500)
  expect(parent).not.toHaveBeenCalled()
  expect(port1.onmessage).toBeNull()
  expect(screen.getAllByText(origin)).toHaveLength(2)
  fireEvent.click(confirm)
  advance(290)
  visibility(true)
  advance(1000)
  expect(parent).not.toHaveBeenCalled()
  visibility(false)
  advance(450)
  expect(parent).toHaveBeenCalledExactlyOnceWith('companion.review.ready.v1', origin, [port2])
  expect(postMessage).not.toHaveBeenCalled()
  act(() => port1.onmessage!({ data: { ...open, dialogue: { guide: 'iris' } } }))
  expect(screen.queryByText('Continue with this Memory')).toBeNull()
  visibility(true)
  expect(screen.getByText(/This review has ended/)).toBeTruthy()
  expect(document.body.textContent).not.toContain('Storage')
})

it('does not extend the opening window while waiting for the origin check', async () => {
  const { parent } = await mountReview('?visits&voiceReview=1')
  advance(75000)
  expect(screen.getByText(/This review has ended/)).toBeTruthy()
  expect(parent).not.toHaveBeenCalled()
})

it('never lets an opener enable private conversation traffic by itself', async () => {
  const { port1, postMessage, network } = await mountReview()
  advance(450)
  act(() => port1.onmessage!({ data: { ...open, dialogue: { guide: 'june' } } }))
  expect(screen.getByRole('button', { name: 'Continue with this Memory' })).toBeTruthy()
  expect(screen.getAllByText(origin)).toHaveLength(2)
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(postMessage).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'End review' }))
  expect(postMessage).toHaveBeenCalledExactlyOnceWith('companion.review.closed.v1')
})

it('requests visits once after 450 uninterrupted visible milliseconds, even after a tab switch during startup', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const { parent, port2 } = await mountReview()
  function setHidden(value: boolean) {
    hidden.mockReturnValue(value)
    fireEvent(document, new Event('visibilitychange'))
  }
  advance(1000)
  expect(parent).not.toHaveBeenCalled()
  setHidden(false)
  advance(449)
  setHidden(true)
  advance(1000)
  setHidden(false)
  advance(449)
  expect(parent).not.toHaveBeenCalled()
  advance(1)
  expect(parent).toHaveBeenCalledExactlyOnceWith('companion.review.ready.v1', origin, [port2])
  expect(window.opener).toBeNull()
  setHidden(true)
  setHidden(false)
  advance(1000)
  expect(parent).toHaveBeenCalledOnce()
})

it('preserves the original deadline if the popup becomes visible just before expiry', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const { parent } = await mountReview()
  advance(89_800)
  hidden.mockReturnValue(false)
  fireEvent(document, new Event('visibilitychange'))
  advance(200)
  expect(screen.getByText(/This review has ended/)).toBeTruthy()
  advance(1000)
  expect(parent).not.toHaveBeenCalled()
})

it.each(['dismiss', 'account'])('does not request visits after %s during startup', async (reason) => {
  const { parent } = await mountReview()
  advance(200)
  if (reason === 'dismiss') fireEvent.click(screen.getByText('End review'))
  else {
    const snapshot = portalAccountSession.getSnapshot()
    vi.spyOn(portalAccountSession, 'getSnapshot').mockReturnValue({
      ...snapshot,
      status: 'signedIn'
    })
    act(() => {
      portalAccountSession.signOut()
    })
  }
  advance(1000)
  expect(parent).not.toHaveBeenCalled()
})

it('rejects a grant received while hidden', async () => {
  const { send, closed } = await start()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  send(open)
  closed()
})

it('compares the two records locally with Oscar, keeps upload times neutral and closes speech on withdrawal', async () => {
  const cancel = vi.fn()
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', {
    cancel,
    speak,
    getVoices: () => [{ localService: true, lang: 'en-US' }]
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  const { send, closed } = await start()
  send(open)
  expect(screen.getByText('Oscar')).toBeTruthy()
  expect(screen.getByText('Upload times')).toBeTruthy()
  expect(screen.getByText('See evidence')).toBeTruthy()
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(document.querySelector('input[type=file]')).toBeNull()
  expect(document.body.textContent).not.toMatch(/Sign in|Connect|Memory AI/i)
  fireEvent.change(screen.getByLabelText('Ask about these visits'), {
    target: { value: 'When was the drill last seen?' }
  })
  fireEvent.click(screen.getByText('Ask about an object'))
  expect(screen.getByText(/Record A was uploaded/)).toBeTruthy()
  fireEvent.click(screen.getByText(/Read aloud/))
  expect(speak).toHaveBeenCalledOnce()
  send('companion.review.close.v1')
  expect(cancel).toHaveBeenCalledOnce()
  send(open)
  closed()
})

it('expires the initial wait and rejects late offers', async () => {
  const { send, closed } = await start()
  act(() => {
    vi.advanceTimersByTime(90_000)
  })
  send(open)
  closed()
})

it('keeps the selected object and record when two landmarks share a name', async () => {
  const { send, closed } = await start()
  const visits = [a, b].map((v) => ({
    ...v,
    objects: [item, { ...item, objectId: '9'.repeat(32), positionM: [7, 2, 3] }]
  }))
  send({
    ...open,
    pair: { ...open.pair, visits },
    selection: { objectId: '9'.repeat(32), record: 'b' }
  })
  expect(screen.getByText(/Selected in Memory · Record B · Drill/)).toBeTruthy()
  expect(screen.getByDisplayValue('Did the Drill move?')).toBeTruthy()
  expect(screen.getAllByText('See evidence')).toHaveLength(1)
  expect(screen.getAllByText(/7.00, 2.00, 3.00/)).toHaveLength(2)
  fireEvent.click(screen.getByText('Ask Oscar what moved'))
  expect(screen.getAllByText('See evidence')).toHaveLength(2)
  send('companion.review.close.v1')
  closed()
})

it('renews only an active pair and checks wall time on resume even if timers were suspended', async () => {
  const { send, closed } = await start()
  send(open)
  act(() => {
    vi.advanceTimersByTime(50_000)
  })
  send(renew)
  act(() => {
    vi.advanceTimersByTime(40_000)
  })
  expect(screen.getByText('See evidence')).toBeTruthy()
  vi.setSystemTime(Date.now() + 20_000)
  fireEvent(window, new Event('pageshow'))
  send(renew)
  closed()
})

it.each(['timeout', 'disconnect', 'hidden', 'pagehide', 'hashchange', 'account', 'repeat', 'unknown'])(
  'ends the selection permanently on %s',
  async (reason) => {
    const { send, closed } = await start()
    send(open)
    if (reason === 'timeout')
      act(() => {
        vi.advanceTimersByTime(60_000)
      })
    else if (reason === 'disconnect') fireEvent.click(screen.getByText('End review'))
    else if (reason === 'hidden') {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      fireEvent(document, new Event('visibilitychange'))
    } else if (reason === 'account') {
      const snapshot = portalAccountSession.getSnapshot()
      vi.spyOn(portalAccountSession, 'getSnapshot').mockReturnValue({
        ...snapshot,
        status: 'signedIn'
      })
      act(() => {
        portalAccountSession.signOut()
      })
    } else if (reason === 'repeat') send(open)
    else if (reason === 'unknown') send({ type: 'request-history' })
    else fireEvent(window, new Event(reason))
    send(open)
    closed()
  }
)

it('rejects a review without a direct opener', () => {
  vi.useFakeTimers()
  vi.stubGlobal('opener', null)
  history.replaceState(null, '', '/?visits' + route(origin))
  render(<RoomVisits />)
  advance(449)
  expect(screen.queryByText(/This review has ended/)).toBeNull()
  advance(1)
  expect(screen.getByText(/This review has ended/)).toBeTruthy()
})

it.each([
  [renew],
  [{ ...open, token: 'forbidden' }],
  [{ ...open, selection: { objectId: '0'.repeat(32), record: 'a' } }],
  [{ ...open, selection: { objectId: item.objectId, record: 'x' } }],
  [
    {
      ...open,
      selection: { objectId: item.objectId, record: 'a', photo: 'no' }
    }
  ],
  [{ ...open, pair: { ...open.pair, visits: [a, a] } }],
  [{ ...open, pair: { ...open.pair, visits: [a, b, b] } }],
  ...[
    { evidenceId: 'a'.repeat(32) },
    { earth: { lat: 1, lng: 1, approximate: false, accuracyM: 1 } },
    { positionM: new Array(3) },
    { positionM: Object.assign([1, 2, 3], { photo: 'x' }) },
    { photo: 'x' }
  ].map<[unknown]>((extra) => [
    {
      ...open,
      pair: {
        ...open.pair,
        visits: [a, { ...b, objects: [{ ...item, ...extra }] }]
      }
    }
  ])
])('rejects invalid or overbroad offer %#', async (offer) => {
  const { send, closed } = await start()
  send(offer)
  closed()
})

it('keeps the selected landmark’s own difference in the local answer and speech without inferring capture order', async () => {
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', {
    speak,
    cancel: vi.fn(),
    getVoices: () => [{ localService: true, lang: 'en-US' }]
  })
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      constructor(public text: string) {}
    }
  )
  const { send, closed } = await start()
  const visits = [a, b].map((v, i) => ({
    ...v,
    objects: [
      { ...item, positionM: [i, 1, 2] },
      { ...item, objectId: '9'.repeat(32), positionM: [7 + i * 0.073, 2, 3] }
    ]
  }))
  send({
    ...open,
    pair: { ...open.pair, visits },
    selection: { objectId: '9'.repeat(32), record: 'a' }
  })
  const reply = screen.getByText(/Record A was uploaded/).textContent
  expect(reply).toContain('7.3 cm')
  expect(reply).toContain('Measurement accuracy is unknown')
  expect(reply).not.toMatch(/moved|earlier|later|1.00 m/)
  expect(screen.getAllByText('See evidence')).toHaveLength(1)
  fireEvent.click(screen.getByText(/Read aloud/))
  expect(speak.mock.calls[0][0].text).toBe(reply)
  send('companion.review.close.v1')
  closed()
})

it('answers follow-ups inside the grant, stops local playback and clears on close', async () => {
  const { send, closed } = await start()
  const cancel = vi.fn()
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', {
    cancel,
    speak,
    getVoices: () => [{ localService: true, lang: 'en-US' }]
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  send(open)
  fireEvent.click(screen.getByText('Largest gap'))
  expect(screen.getByText(/The largest recorded gap/)).toBeTruthy()
  fireEvent.click(screen.getByText(/Read aloud/))
  expect(speak).toHaveBeenCalledOnce()
  expect(screen.getByText('Reading aloud')).toBeTruthy()
  fireEvent.click(screen.getByText('How sure?'))
  expect(cancel).toHaveBeenCalledOnce()
  expect(screen.getByText(/Every comparable gap/)).toBeTruthy()
  fireEvent.click(screen.getByText('Next scan'))
  expect(screen.getByText(/same room coordinates again/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Next scan' }).getAttribute('aria-pressed')).toBe('true')
  send('companion.review.close.v1')
  expect(screen.queryByText('Next scan')).toBeNull()
  closed()
})

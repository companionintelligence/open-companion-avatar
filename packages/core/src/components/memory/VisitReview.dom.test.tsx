import { afterEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { CAST } from '../../services/characters'
import { VisitReview } from './VisitReview'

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
  const local = { localService: true, lang: 'en-US' }
  vi.stubGlobal('speechSynthesis', { speak, cancel, getVoices: () => [{ localService: false, lang: 'en-US' }, local] })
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
  expect(speak).toHaveBeenCalledWith(expect.objectContaining({ voice: local, text: expect.stringContaining('2.00 m') }))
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

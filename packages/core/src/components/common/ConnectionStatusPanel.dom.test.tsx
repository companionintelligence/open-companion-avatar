import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ConnectionStatusPanel } from './ConnectionStatusPanel'

afterEach(() => vi.unstubAllGlobals())

/** Checks a server that reports this about its voice, and returns what the visitor reads. */
async function check(tts?: { reachable: boolean }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ reachable: true, tts }))
  )
  render(<ConnectionStatusPanel activationState="unverified" provider="proxy" />)
  await userEvent.click(screen.getByRole('button', { name: 'Check connection' }))
  const status = screen.getByRole('status')
  await waitFor(() => expect(status).toHaveTextContent('Chat: reachable'))
  return status
}

describe('what a check says about voice', () => {
  it('is nothing when the server reports none', async () => {
    const status = await check()
    expect(status).toHaveTextContent('Chat is reachable.')
    expect(status).toHaveTextContent('Voice: not reported')
    expect(status).not.toHaveTextContent('Chat and voice are reachable.')
  })

  it('is that it can be reached, when it can', async () => {
    expect(await check({ reachable: true })).toHaveTextContent('Chat and voice are reachable.')
  })

  it('names the voices of the device only where the app can use them', async () => {
    const status = await check({ reachable: false })
    expect(status).toHaveTextContent('Chat is connected. Server speech is unavailable.')
    expect(status).not.toHaveTextContent('Device voices')
  })
})

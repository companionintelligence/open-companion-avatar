import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { VoiceNotice } from './VoiceNotice'

it('shows nothing until something was not heard', () => {
  render(<VoiceNotice open={false} onDismiss={vi.fn()} />)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('says why, where a voice that is heard can be chosen, and goes on OK', async () => {
  const onDismiss = vi.fn()
  render(<VoiceNotice open onDismiss={onDismiss} />)
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This app can’t use the voices of this device, so this reply is text only. To hear replies, choose a speech server in Settings.'
  )
  await userEvent.click(screen.getByRole('button', { name: 'OK' }))
  expect(onDismiss).toHaveBeenCalledTimes(1)
})

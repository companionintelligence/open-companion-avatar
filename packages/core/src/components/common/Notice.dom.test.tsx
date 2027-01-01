import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'

// Before anything asks which app this is.
const android = await vi.hoisted(async () => (await import('../../utils/useBack.fake')).fakeAndroid())

import { MicrophoneNotice } from './MicrophoneNotice'
import { VoiceNotice } from './VoiceNotice'

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)))

function OfTheMicrophone() {
  const [open, setOpen] = useState(true)
  return <MicrophoneNotice problem={open ? 'missing' : null} onDismiss={() => setOpen(false)} />
}

function OfTheVoice() {
  const [open, setOpen] = useState(true)
  return <VoiceNotice open={open} onDismiss={() => setOpen(false)} />
}

it.each([
  ['the microphone', OfTheMicrophone],
  ['a reply that nobody hears', OfTheVoice]
])('Back in the Android app puts away the notice about %s, and only then leaves the app', async (_about, Page) => {
  render(<Page />)
  await settle()
  expect(screen.queryByRole('alert')).not.toBeNull()

  act(() => void expect(android.back()).toBe(true))
  await settle()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(android.back()).toBe(false)
})

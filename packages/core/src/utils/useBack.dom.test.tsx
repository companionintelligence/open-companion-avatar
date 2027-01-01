import { act, render } from '@testing-library/react'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'

const android = await vi.hoisted(async () => (await import('./useBack.fake')).fakeAndroid())

import { onBack, useBack } from './useBack'

const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)))

it('closes what was opened last, one thing for each Back, and then leaves the app to Android', async () => {
  const open: string[] = []
  const show = (name: string) => {
    open.push(name)
    const forget = onBack(() => {
      open.splice(open.indexOf(name), 1)
      forget()
    })
    return forget
  }
  show('chat')
  const gallery = show('gallery')
  show('settings')
  await flush()
  // Closed with its own button, from under the settings.
  open.splice(open.indexOf('gallery'), 1)
  gallery()
  await flush()
  expect(android.told).toEqual([true])

  expect(android.back()).toBe(true)
  expect(open).toEqual(['chat'])
  await flush()
  expect(android.back()).toBe(true)
  expect(open).toEqual([])
  await flush()
  expect(android.told).toEqual([true, false])
  expect(android.back()).toBe(false)
})

it('closes a card before a panel that came back behind it', async () => {
  const closed: string[] = []
  const card = onBack(() => closed.push('card'), true)
  const chat = onBack(() => closed.push('chat'))
  await flush()
  android.back()
  card()
  android.back()
  expect(closed).toEqual(['card', 'chat'])
  chat()
  await flush()
  expect(android.back()).toBe(false)
})

it('uses the newest way to close a panel, and forgets a panel that goes away while it is open', async () => {
  const closed = vi.fn()
  function Panel() {
    const [times, press] = useState(0)
    useBack(true, () => {
      closed(times)
      press(times + 1)
    })
    return null
  }
  const page = render(<Panel />)
  await flush()
  act(() => void android.back())
  act(() => void android.back())
  expect(closed.mock.calls).toEqual([[0], [1]])
  page.unmount()
  await flush()
  expect(android.back()).toBe(false)
})

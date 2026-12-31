import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { Studio } from './Studio'
import { PocketSession } from './client'

const pack = vi.hoisted(() => ({ packed: true, textOnly: true, mirrored: true, canCapture: false }))
vi.mock('./policy', () => pack)

const catalog = { mara: { name: 'Mara', voice: 'af_heart' }, leo: { name: 'Leo', voice: 'am_michael' } }
const button = (name: string) => screen.getByRole('button', { name })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([true, false])('keeps the packed studio local and permission-free (text only = %s)', async (textOnly) => {
  pack.textOnly = textOnly
  const fetch = vi.fn(async () => new Response(JSON.stringify(catalog)))
  vi.stubGlobal('fetch', fetch)
  const methods = PocketSession.prototype
  const text = vi.spyOn(methods, 'startText').mockResolvedValue()
  const animate = vi.spyOn(methods, 'start').mockResolvedValue()
  vi.spyOn(methods, 'prepare').mockResolvedValue()
  vi.spyOn(methods, 'ask').mockImplementation(async (_q, frame, update) => {
    expect(frame).toBeUndefined()
    update('A tape drive.', false)
  })
  const stop = vi.spyOn(methods, 'dispose')
  const clear = vi.spyOn(methods, 'clear')
  const { container } = render(<Studio />)
  await screen.findByRole('button', { name: 'Mara' })
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/pocket-sdk/characters.json', { credentials: 'omit' })
  expect(text).not.toHaveBeenCalled()
  expect(animate).not.toHaveBeenCalled()
  expect(container.querySelector('video')).toBeNull()
  expect(screen.queryByText('Camera on')).toBeNull()
  if (textOnly) {
    expect(screen.queryByRole('button', { name: 'Load Mara' })).toBeNull()
    fireEvent.click(button('Start text chat'))
    expect(text).toHaveBeenCalledOnce()
    expect(animate).not.toHaveBeenCalled()
  } else {
    fireEvent.click(button('Load Mara'))
    fireEvent.click(await screen.findByRole('button', { name: 'Enable local chat' }))
    expect(animate).toHaveBeenCalledOnce()
  }
  const message = await screen.findByRole('textbox', { name: 'Message' })
  expect(screen.queryByRole('button', { name: /dictat|frame|camera/i })).toBeNull()
  fireEvent.change(message, { target: { value: 'What is it?' } })
  fireEvent.click(button('Send text only'))
  await waitFor(() => expect(screen.getByRole('log').textContent).toContain('A tape drive.'))
  fireEvent.click(button('Clear chat'))
  expect(clear).toHaveBeenCalledOnce()
  expect(screen.getByRole('log').textContent).not.toContain('A tape drive.')
  fireEvent.click(button('Reset session'))
  expect(stop).toHaveBeenCalledOnce()
  expect(screen.queryByRole('log')).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
})

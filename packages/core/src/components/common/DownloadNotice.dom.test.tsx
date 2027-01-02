import { afterEach, describe, expect, it } from 'vitest'
import { useRef } from 'react'
import { act, render, screen, within } from '@testing-library/react'

import { Downloads } from '../../services/downloads'
import { DownloadNotice } from './DownloadNotice'
import { useModal } from './useModal'

afterEach(() => act(() => Downloads.set({ active: [] })))

describe('DownloadNotice', () => {
  it('shows nothing until something is downloaded', () => {
    render(<DownloadNotice />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => Downloads.set({ active: [{ path: '/a', label: 'this avatar', loaded: 3e6, total: 12e6 }] }))
    expect(screen.getByRole('status')).toHaveTextContent('Downloading this avatar…12 MB')
    expect(screen.getByRole('progressbar', { name: 'Downloading this avatar' })).toHaveAttribute('value', '3000000')
  })

  it('asks before a large download, with its size', () => {
    render(<DownloadNotice />)
    act(() => Downloads.set({ active: [], question: { label: 'the motion model', bytes: 33.4e6 } }))
    const notice = screen.getByRole('alert')
    expect(notice).toHaveTextContent('Download the motion model? It is 33 MB')
    expect(within(notice).getAllByRole('button').map((button) => button.textContent)).toEqual(['Not now', 'Download'])
  })

  it('stands inside an open modal dialog, where it can be pressed', () => {
    render(
      <>
        <dialog open aria-label="Workshop" />
        <DownloadNotice />
      </>
    )
    act(() => Downloads.set({ active: [], trouble: { label: 'this avatar', offline: true } }))
    const dialog = screen.getByRole('dialog', { name: 'Workshop' })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('You’re offline')
    expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeVisible()
  })

  it('can take the focus from a card that keeps it', () => {
    function Card() {
      const card = useRef<HTMLDivElement>(null)
      useModal(card, () => {})
      return <div ref={card} tabIndex={-1} />
    }
    render(
      <>
        <Card />
        <button type="button">Behind</button>
        <DownloadNotice />
      </>
    )
    act(() => Downloads.set({ active: [], question: { label: 'the motion model', bytes: 33.4e6 } }))
    const yes = screen.getByRole('button', { name: 'Download' })
    act(() => yes.focus())
    expect(yes).toHaveFocus()
    act(() => screen.getByRole('button', { name: 'Behind' }).focus())
    expect(screen.getByRole('button', { name: 'Behind' })).not.toHaveFocus()
  })
})

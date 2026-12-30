import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { FaceRegistration } from './FaceRegistration'
import type { Registration } from './turntable'

const button = (name: string) => screen.getByRole('button', { name })

function setup() {
  const revoke = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:front', revokeObjectURL: revoke })
  const apply = vi.fn()
  const cancel = vi.fn()
  const initial: Registration = {
    frame: new Blob(['preview']),
    width: 1080,
    height: 1440,
    seconds: 0.4,
    points: [
      [0.4, 0.35],
      [0.6, 0.38],
      [0.42, 0.55],
      [0.58, 0.57],
      [0.5, 0.68]
    ]
  }
  const view = render(<FaceRegistration src="blob:turn" initial={initial} apply={apply} cancel={cancel} />)
  const photo = button('Place Left pupil')
  photo.getBoundingClientRect = () => new DOMRect(100, 200, 270, 360)
  photo.setPointerCapture = vi.fn()
  return { ...view, initial, apply, cancel, photo, revoke }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('preview compensates roll in pixels and ignores edits until reopened', () => {
  const { initial, photo, apply, unmount, revoke } = setup()
  fireEvent.click(button('Preview'))
  expect(screen.getByText(/11.3° tilt corrected/)).toBeTruthy()
  fireEvent.keyDown(photo, { key: 'ArrowRight' })
  fireEvent.click(button('Edit marks'))
  fireEvent.click(button('Right mouth corner'))
  fireEvent.keyDown(photo, { key: 'ArrowLeft', shiftKey: true })
  fireEvent.click(button('Undo'))
  fireEvent.click(button('Apply marks'))
  expect(apply).toHaveBeenCalledWith(initial)
  unmount()
  expect(revoke).toHaveBeenCalledWith('blob:front')
})

test('single drag edits a mouth corner with subpixel coordinates, Undo restores the last saved version', () => {
  const { initial, photo, apply } = setup()
  const tap = { pointerType: 'touch', pointerId: 9, isPrimary: true, button: 0, clientX: 257, clientY: 405 }
  fireEvent.pointerDown(photo, tap)
  fireEvent.pointerMove(photo, { ...tap, clientX: 254 })
  fireEvent.pointerUp(photo, { ...tap, clientX: 255 })
  fireEvent.click(button('Apply marks'))
  expect(apply.mock.calls[0][0].points[3]).toEqual([155 / 270, 205 / 360])
  expect(initial.points[3]).toEqual([0.58, 0.57])
  fireEvent.click(button('Undo'))
  fireEvent.click(button('Apply marks'))
  expect(apply).toHaveBeenLastCalledWith(initial)
})

test('invalid mark order blocks preview and export and cancel keeps the saved points', () => {
  const { initial, photo, apply, cancel } = setup()
  for (let i = 0; i < 24; i++) fireEvent.keyDown(photo, { key: 'ArrowRight', shiftKey: true })
  expect(screen.getByRole('alert').textContent).toMatch(/pupils/)
  expect(button('Preview').hasAttribute('disabled')).toBe(true)
  expect(button('Apply marks').hasAttribute('disabled')).toBe(true)
  fireEvent.click(button('Cancel'))
  expect(cancel).toHaveBeenCalledOnce()
  expect(apply).not.toHaveBeenCalled()
  expect(initial.points[0]).toEqual([0.4, 0.35])
})

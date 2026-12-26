import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Thumbstick } from './Thumbstick'

const touch = { pointerType: 'touch', pointerId: 7, button: 0, clientX: 150, clientY: 250 }

function setup() {
  const steer = vi.fn()
  const view = render(<Thumbstick name="Nell" steer={steer} />)
  const pad = screen.getByRole('group', { name: 'Move Nell' })
  pad.getBoundingClientRect = () => new DOMRect(100, 200, 100, 100)
  pad.setPointerCapture = vi.fn()
  return { ...view, pad, steer }
}

test('drag travels relative to the pad, with a dead zone, analog speed and a circular limit', () => {
  const { pad, steer } = setup()
  fireEvent.pointerDown(pad, touch)
  expect(pad.setPointerCapture).toHaveBeenCalledWith(7)
  expect(pad.hasAttribute('data-active')).toBe(true)
  fireEvent.pointerMove(pad, { ...touch, clientY: 247 })
  expect(steer).not.toHaveBeenCalled()
  fireEvent.pointerMove(pad, { ...touch, clientY: 236 })
  expect(steer).toHaveBeenLastCalledWith(0, expect.closeTo(0.49))
  fireEvent.pointerMove(pad, { ...touch, clientX: 250, clientY: 350 })
  expect(steer).toHaveBeenLastCalledWith(Math.SQRT1_2, -Math.SQRT1_2)
  fireEvent.pointerMove(pad, touch)
  expect(steer).toHaveBeenLastCalledWith(0, 0)
  fireEvent.pointerUp(pad, touch)
  expect(steer).toHaveBeenCalledTimes(3)
  expect(pad.hasAttribute('data-active')).toBe(false)
})

test('thumb jitter stays still, slight drift stays on axis and rotating the device releases', () => {
  const { pad, steer } = setup()
  fireEvent.pointerDown(pad, { ...touch, clientX: 155 })
  expect(steer).not.toHaveBeenCalled()
  fireEvent.pointerMove(pad, { ...touch, clientX: 151, clientY: 218 })
  expect(steer).toHaveBeenLastCalledWith(0, 1)
  fireEvent.pointerMove(pad, { ...touch, clientY: 245 })
  expect(steer).toHaveBeenLastCalledWith(0, expect.closeTo(5 / 28.5))
  fireEvent(window, new Event('resize'))
  fireEvent.pointerMove(pad, { ...touch, clientY: 210 })
  expect(steer).toHaveBeenLastCalledWith(0, 0)
})

test('a second finger cannot redirect the stick or stop a drag', () => {
  const { pad, steer } = setup()
  const other = { ...touch, pointerId: 8, clientX: 185 }
  fireEvent.pointerDown(pad, { ...touch, clientX: 115 })
  fireEvent.pointerDown(pad, other)
  fireEvent.pointerMove(pad, other)
  fireEvent.pointerUp(pad, other)
  expect(steer.mock.calls).toEqual([[-1, 0]])
  fireEvent.pointerUp(pad, touch)
  expect(steer).toHaveBeenLastCalledWith(0, 0)
})

test.each(['cancel', 'lost capture', 'blur', 'hidden', 'unmount', 'new character'])(
  '%s releases a held direction exactly once',
  (reason) => {
    const { pad, steer, rerender, unmount } = setup()
    fireEvent.pointerDown(pad, { ...touch, clientY: 200 })
    const other = vi.fn()
    if (reason === 'cancel') fireEvent.pointerCancel(pad, touch)
    if (reason === 'lost capture') fireEvent.lostPointerCapture(pad, touch)
    if (reason === 'blur') fireEvent.blur(window)
    if (reason === 'unmount') unmount()
    if (reason === 'new character') rerender(<Thumbstick name="Hugo" steer={other} />)
    if (reason === 'hidden') {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      fireEvent(document, new Event('visibilitychange'))
      hidden.mockRestore()
    }
    fireEvent.pointerMove(pad, { ...touch, clientX: 185 })
    fireEvent.pointerUp(pad, touch)
    expect(steer.mock.calls).toEqual([
      [0, 1],
      [0, 0]
    ])
    expect(other).not.toHaveBeenCalled()
  }
)

test('keyboard steering prevents global movement, normalizes diagonals and releases on focus loss', () => {
  const { pad, steer } = setup()
  fireEvent.blur(window)
  expect(steer).not.toHaveBeenCalled()
  expect(fireEvent.keyDown(pad, { key: 'ArrowUp' })).toBe(false)
  fireEvent.keyDown(pad, { key: 'ArrowRight' })
  expect(steer).toHaveBeenLastCalledWith(expect.closeTo(Math.SQRT1_2), expect.closeTo(Math.SQRT1_2))
  fireEvent.keyUp(pad, { key: 'ArrowRight' })
  expect(steer).toHaveBeenLastCalledWith(0, 1)
  fireEvent.blur(pad)
  expect(steer).toHaveBeenLastCalledWith(0, 0)
})

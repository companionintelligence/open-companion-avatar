import { expect, it, vi } from 'vitest'
import { onGrasp } from './grasp'

const surface = document.createElement('div')
const touch = (type: string, clientX = 0, clientY = 0, isPrimary = true) =>
  surface.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, isPrimary }))

it('is a drag, a second finger or the wheel, and no tap', () => {
  const grasped = vi.fn()
  const letGo = onGrasp(surface, grasped)
  touch('pointermove', 80, 0)
  touch('pointerdown', 10, 10)
  touch('pointermove', 14, 13)
  touch('pointerup', 14, 13)
  touch('pointermove', 90, 90)
  expect(grasped).not.toHaveBeenCalled()

  touch('pointerdown', 10, 10)
  touch('pointermove', 18, 10)
  touch('pointermove', 60, 10)
  expect(grasped).toHaveBeenCalledTimes(1)
  touch('pointerup', 60, 10)

  touch('pointerdown', 10, 10)
  touch('pointerdown', 200, 300, false)
  expect(grasped).toHaveBeenCalledTimes(2)
  touch('wheel')
  expect(grasped).toHaveBeenCalledTimes(3)

  letGo()
  touch('wheel')
  expect(grasped).toHaveBeenCalledTimes(3)
})

it('rejects the click after a round-trip orbit or pinch, then accepts the next tap', () => {
  const order = vi.fn()
  const letGo = onGrasp(surface, vi.fn())
  surface.addEventListener('click', order)
  const click = () => surface.dispatchEvent(new MouseEvent('click', { detail: 1 }))
  touch('pointerdown')
  touch('pointermove', 42)
  touch('pointerup')
  click()
  touch('pointerdown')
  touch('pointerdown', 20, 20, false)
  touch('pointerup')
  click()
  expect(order).not.toHaveBeenCalled()
  touch('pointerdown')
  touch('pointerup')
  click()
  expect(order).toHaveBeenCalledOnce()
  surface.removeEventListener('click', order)
  letGo()
})

import { afterEach, expect, test, vi } from 'vitest'
import { createJohnEnhancer } from './johnEnhancer'

afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

test('enhancement is opt-in and scoped to John', () => {
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  expect(createJohnEnhancer('john')).toBeUndefined()
  history.replaceState(null, '', '/?enhance=1')
  expect(createJohnEnhancer('jane')).toBeUndefined()
  expect(getContext).not.toHaveBeenCalled()
})

test('unsupported or blocked WebGL2 falls back to the source frame', () => {
  history.replaceState(null, '', '/?enhance=1')
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  expect(createJohnEnhancer('john')).toBeUndefined()
  expect(getContext).toHaveBeenCalledOnce()
  getContext.mockImplementation(() => {
    throw Error('Graphics blocked')
  })
  expect(createJohnEnhancer('john')).toBeUndefined()
})

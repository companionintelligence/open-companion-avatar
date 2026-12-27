import { act, renderHook } from '@testing-library/react'
import { Suspense, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePictures } from './pictures'

const wrapper = ({ children }: { children: ReactNode }) => <Suspense fallback={null}>{children}</Suspense>
const unpacked = { width: 4, height: 4, close: vi.fn() }
/** How each request for a picture ends, by its file. Whatever is not in here arrives. */
let lost: Record<string, number>
const asked: string[] = []
const unpack = vi.fn(async () => unpacked)

beforeEach(() => {
  vi.useFakeTimers()
  asked.length = 0
  lost = {}
  unpack.mockClear()
  vi.stubGlobal('createImageBitmap', unpack)
  vi.stubGlobal('fetch', async (file: string) => {
    asked.push(file)
    if ((lost[file] ?? 0) > 0) {
      lost[file]--
      throw new TypeError('Failed to fetch')
    }
    return { blob: async () => new Blob() }
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = async (files: string[], way?: 'upright' | 'as in models') => {
  const shown = renderHook(() => usePictures(files, way), { wrapper })
  await act(() => vi.advanceTimersByTimeAsync(100))
  return shown
}

it('has pictures unpacked away from the page, with v = 0 at the foot or in the first row', async () => {
  const upright = await show(['/a.webp'])
  expect(upright.result.current[0]).toMatchObject({ image: unpacked, flipY: false, version: 1 })
  expect(unpack).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  )
  await show(['/a.webp'], 'as in models')
  expect(unpack).toHaveBeenCalledTimes(2)
  expect(unpack.mock.lastCall).not.toContainEqual(expect.objectContaining({ imageOrientation: 'flipY' }))
})

it('asks a second time for one that did not come', async () => {
  lost['/b.webp'] = 1
  const shown = await show(['/b.webp', '/c.webp'])
  expect(shown.result.current).toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(2000))
  expect(shown.result.current.map(({ image }) => image)).toEqual([unpacked, unpacked])
  expect(asked).toEqual(['/b.webp', '/c.webp', '/b.webp'])
})

it('puts nothing in the place of one that is lost, and the others stay', async () => {
  lost['/d.webp'] = 2
  const shown = await show(['/d.webp', '/e.webp'])
  await act(() => vi.advanceTimersByTimeAsync(2000))
  const [gone, there] = shown.result.current
  expect(gone.image).toBeInstanceOf(HTMLCanvasElement)
  expect([gone.image.width, gone.image.height]).toEqual([1, 1])
  expect(there.image).toBe(unpacked)
})

it('gives its room on the graphics card back when nobody shows it any more', async () => {
  const shown = await show(['/f.webp'])
  const put = vi.fn()
  shown.result.current[0].addEventListener('dispose', put)
  shown.unmount()
  expect(put).toHaveBeenCalledOnce()
})

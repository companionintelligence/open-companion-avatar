import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { useHitTest } from './useHitTest'

test('a late hit test from a closed session cannot replace the new room’s source', async () => {
  let resolve!: (value: XRHitTestSource) => void
  const pending = new Promise<XRHitTestSource>((done) => (resolve = done))
  const late = { cancel: vi.fn() } as unknown as XRHitTestSource
  const live = { cancel: vi.fn() } as unknown as XRHitTestSource
  const session = (source: Promise<XRHitTestSource>) =>
    ({
      requestReferenceSpace: async () => ({}),
      requestHitTestSource: () => source
    }) as unknown as XRSession
  const { result, rerender, unmount } = renderHook((s: XRSession) => useHitTest(s), {
    initialProps: session(pending)
  })
  await Promise.resolve()
  rerender(session(Promise.resolve(live)))
  await Promise.resolve()
  resolve(late)
  await Promise.resolve()
  expect(late.cancel).toHaveBeenCalledOnce()
  const getHitTestResults = vi.fn(() => [])
  result.current({ getHitTestResults } as unknown as XRFrame, {} as XRReferenceSpace)
  expect(getHitTestResults).toHaveBeenCalledWith(live)
  unmount()
  expect(live.cancel).toHaveBeenCalledOnce()
})

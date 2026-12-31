import { afterEach, describe, expect, it, vi } from 'vitest'
import { portraitPhase } from './androidXR'

const glasses = 'Mozilla/5.0 (Linux; Android 14; Android XR SDK built for arm64; wv)'
const launch = '?studio=1&portrait=1&qa=sample'

function page(userAgent: string, search: string) {
  const entries = new Set<string>()
  const mark = vi.fn((name: string) => entries.add(name))
  vi.stubGlobal('window', {
    navigator: { userAgent },
    location: { search },
    performance: { mark, getEntriesByName: (name: string) => entries.has(name) ? [name] : [] }
  })
  return mark
}

afterEach(() => vi.unstubAllGlobals())

describe('Android XR portrait startup checkpoints', () => {
  it('records each phase once, without marking a surface as drawn', () => {
    const mark = page(glasses, launch)
    portraitPhase('body-decoded')
    portraitPhase('body-decoded')
    portraitPhase('animation-ready')
    portraitPhase('gpu-ready')
    expect(mark.mock.calls.flat()).toEqual([
      'studio:portrait-body-decoded',
      'studio:portrait-animation-ready',
      'studio:portrait-gpu-ready'
    ])
  })

  it('does not require browser globals or the User Timing API', () => {
    expect(() => portraitPhase('body-decoded')).not.toThrow()
    vi.stubGlobal('window', { navigator: { userAgent: glasses } })
    expect(() => portraitPhase('gpu-ready')).not.toThrow()
  })

  it.each([
    [glasses, '?studio=1'],
    [glasses, '?portrait=1'],
    ['Mozilla/5.0 (Linux; Android 15; SM-X900)', launch]
  ])('ignores other devices and routes', (agent, search) => {
    const mark = page(agent, search)
    portraitPhase('animation-ready')
    expect(mark).not.toHaveBeenCalled()
  })
})

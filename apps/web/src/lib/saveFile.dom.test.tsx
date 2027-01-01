import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cast } from '@ci-avatar/core'
import { CinemaExport } from '../cinema/CinemaExport'
import type { Display, Ensemble } from '../ensemble/ensemble'
import { Rehearsal } from '../ensemble/Rehearsal'
import { Review } from '../room-replay/Review'
import { CreateYourself } from '../studio/CreateYourself'
import { downloadFile } from '../studio/guides'
import { Workshop } from '../studio/Workshop'

// The 3D view needs WebGL or WebGPU. These pages work without it.
vi.mock('../../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0'
const phone = (platform: string) => vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => platform })
const desktop = (userAgent: string) => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
}
/** The iOS app, whose own code saves what Avatar Studio makes. */
const iPhone = (saved = true) => {
  const postMessage = vi.fn(async () => saved)
  phone('ios')
  vi.stubGlobal('location', new URL('capacitor://localhost/'))
  vi.stubGlobal('webkit', { messageHandlers: { studioFiles: { postMessage } } })
  return postMessage
}

const NOT_HERE = 'This app can’t save files. Open Companion Avatar in a web browser to do that.'
const NO_FILM = 'This app can’t save a video of the scene. Open Companion Avatar in a web browser to do that.'
let clicks: ReturnType<typeof vi.spyOn>
const mediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')

beforeEach(() => {
  clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:file', revokeObjectURL: vi.fn() }))
  vi.stubGlobal('MediaRecorder', Object.assign(class {}, { isTypeSupported: () => true }))
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (mediaDevices) Object.defineProperty(navigator, 'mediaDevices', mediaDevices)
  else Reflect.deleteProperty(navigator, 'mediaDevices')
})

describe('a file from Avatar Studio', () => {
  it.each([
    ['the Android app', () => phone('android')],
    ['the macOS app', () => desktop(MAC)]
  ])('is not said to be saved in %s, whose web view drops a download', async (_app, open) => {
    open()
    await expect(downloadFile('turntable-job.zip', new Blob(['zip']))).rejects.toThrow(NOT_HERE)
    expect(clicks).not.toHaveBeenCalled()
    // Known before two videos are recorded, and not only after them.
    render(<CreateYourself audition={vi.fn()} />)
    expect(screen.getByText(NOT_HERE)).toBeTruthy()
  })

  it.each([
    ['a browser', () => {}],
    ['the Windows app', () => desktop(WINDOWS)]
  ])('is downloaded in %s', async (_app, open) => {
    open()
    expect(await downloadFile('turntable-job.zip', new Blob(['zip']))).toBe(true)
    expect(clicks).toHaveBeenCalledTimes(1)
    render(<CreateYourself audition={vi.fn()} />)
    expect(screen.queryByText(NOT_HERE)).toBeNull()
  })

  it('reports a missing Files bridge on iOS without a download fallback', async () => {
    phone('ios')
    await expect(downloadFile('head-study.png', new Blob(['image']))).rejects.toThrow(NOT_HERE)
    expect(clicks).not.toHaveBeenCalled()
  })

  it('respects cancellation in Files without falling back to a download', async () => {
    const postMessage = iPhone(false)
    expect(await downloadFile('guide.companion.json', new Blob(['{}']))).toBe(false)
    expect(postMessage).toHaveBeenCalledWith({ op: 'save' })
    expect(clicks).not.toHaveBeenCalled()
  })

  it('goes to the app’s own code on an iPhone', async () => {
    const postMessage = iPhone()
    expect(await downloadFile('turntable-job.zip', new Blob(['zip']))).toBe(true)
    expect(postMessage).toHaveBeenCalledWith({ op: 'save' })
    render(<CreateYourself audition={vi.fn()} />)
    expect(screen.queryByText(NOT_HERE)).toBeNull()
  })
})

describe('preparing a private portrait archive', () => {
  it.each([
    ['the Android app', () => phone('android'), false],
    ['the Mac app', () => desktop(MAC), false],
    ['the iOS app without Files', () => phone('ios'), false],
    ['the iOS app with Files', () => void iPhone(), true],
    ['a browser', () => {}, true]
  ])('checks export support before handling a private source in %s', (_shell, open, supported) => {
    open()
    render(<Workshop onSelect={vi.fn()} />)
    fireEvent.click(screen.getByRole('checkbox', { name: /permission/ }))
    const source = screen.getByLabelText(/Choose source/) as HTMLInputElement
    const settings = screen.getByRole('button', { name: /Download worker settings/ }) as HTMLButtonElement
    const preview = screen.getByLabelText(/Preview a finished pair/) as HTMLInputElement
    expect(source.disabled).toBe(!supported)
    expect(settings.disabled).toBe(!supported)
    expect(preview.disabled).toBe(false)
    expect(!!screen.queryByText(NOT_HERE)).toBe(!supported)
  })
})

describe('recording oneself', () => {
  const record = () => screen.queryByRole('button', { name: 'Record Face video' })

  it.each([
    ['the Android app', () => phone('android')],
    ['the macOS app', () => desktop(MAC)]
  ])('is not offered in %s, which may not use the camera', (_app, open) => {
    open()
    render(<CreateYourself audition={vi.fn()} />)
    expect(record()).toBeNull()
    expect(screen.getByLabelText('Face video')).toBeTruthy()
  })

  it.each([
    ['a browser', () => {}],
    ['the iPhone app', () => void iPhone()]
  ])('is offered in %s', (_app, open) => {
    open()
    render(<CreateYourself audition={vi.fn()} />)
    expect(record()).toBeTruthy()
  })
})

describe('the film of a scene, the log of a rehearsal and a room comparison', () => {
  const canvas = Object.assign(document.createElement('canvas'), { captureStream: () => new MediaStream() })
  const show = () => {
    render(<CinemaExport canvas={canvas} mix={{} as GainNode} playing={false} onPlay={vi.fn()} onStop={vi.fn()} />)
    const company = { directions: { moves: [], inspect: [], follow: { run: vi.fn() } } } as unknown as Ensemble
    const person = { name: 'June', role: 'Host', personality: 'Calm' }
    render(<Rehearsal company={company} cast={{ people: [person, person] } as unknown as Cast} state={{} as Display} />)
    render(<Review />)
  }
  const film = () => screen.queryByRole('button', { name: 'Export video' })
  const log = () => screen.queryByRole('button', { name: 'Save rehearsal' })
  const room = () => screen.queryByRole('button', { name: 'Save .room.json' })

  // The iOS app saves the files of Avatar Studio, and no others.
  it.each([
    ['the Android app', () => phone('android')],
    ['the macOS app', () => desktop(MAC)],
    ['the iPhone app', () => void iPhone()]
  ])('are not offered in %s', (_app, open) => {
    open()
    show()
    expect([film(), log(), room()]).toEqual([null, null, null])
    expect(screen.getByText(NO_FILM)).toBeTruthy()
  })

  it('are offered in a browser', () => {
    show()
    expect([film(), log(), room()]).not.toContain(null)
    expect(screen.queryByText(NO_FILM)).toBeNull()
  })
})

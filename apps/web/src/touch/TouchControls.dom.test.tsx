import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { castFor, director, enterStage, fieldScene, sceneFor, TouchDrive } from '@ci-avatar/core'
import { aimed, leaveStage, onStageEvent, setStageStatus } from '../../../../packages/core/src/services/stage'
import { TouchControls } from './TouchControls'
import type { Ensemble } from '../ensemble/ensemble'

vi.mock('../../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({
  AvatarModel: () => null
}))

const kitchen = sceneFor('kitchen')
const drive = new TouchDrive({ since: 0, listeningTo: { x: 1, z: 0 }, guestAt: { x: 1, z: 3 } })
const button = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  enterStage(kitchen.stage)
  setStageStatus({ ready: true })
})
afterEach(() => {
  cleanup()
  leaveStage()
})

test('ground taps target the lead, another tap redirects, and the stop button cancels', () => {
  render(<TouchControls drive={drive} scene={kitchen} name="Maya" />)
  act(() => drive.walk!({ x: 1, z: 0 }))
  expect(aimed()).toEqual({ x: 1, z: 0 })
  expect(director.current?.do).toBe('there')
  act(() => drive.walk!({ x: -1, z: 0 }))
  expect(aimed()).toEqual({ x: -1, z: 0 })
  fireEvent.click(button('Stop Maya'))
  expect(director.current?.do).not.toBe('there')
})

test('a character tap opens a menu without walking and can cue a gesture or scene action', () => {
  render(<TouchControls drive={drive} scene={kitchen} name="Maya" cast={castFor('kitchen')} />)
  act(() => drive.select!(0))
  expect(screen.getByRole('dialog', { name: 'Actions for Maya' })).toBeTruthy()
  expect(director.current).toBeUndefined()
  const event = vi.fn()
  const unsubscribe = onStageEvent(event)
  fireEvent.click(button('Wave'))
  unsubscribe()
  expect(event).toHaveBeenCalledWith({ type: 'perform', move: 'wave' })
  fireEvent.click(button('Interact with Maya'))
  fireEvent.click(button('Scene actions'))
  fireEvent.click(button('Visit Herbs'))
  expect(director.current).toMatchObject({ do: 'show', what: 'herbs' })
})

test('switching cast moves only that actor, then story control and unmount release it', () => {
  const company = {
    show: drive.cast,
    guestCues: [],
    pause: vi.fn(),
    act: vi.fn(),
    directions: { follow: { run: vi.fn() } }
  } as unknown as Ensemble
  const { unmount } = render(
    <TouchControls
      drive={drive}
      scene={fieldScene('kitchen')}
      name="Maya"
      company={company}
      cast={castFor('kitchen')}
    />
  )
  act(() => drive.select!(1))
  fireEvent.click(button('Manual move'))
  expect(company.pause).toHaveBeenCalledOnce()
  const point = { x: 1.1, z: 2 }
  act(() => drive.walk!(point))
  expect(drive.cast.manual?.[1]?.target).toEqual(point)
  expect(director.current).toBeUndefined()
  act(() => drive.select!(2))
  expect(drive.cast.manual).toBeUndefined()
  fireEvent.click(button('Manual move'))
  expect(drive.cast.manual?.[2]).toBeDefined()
  act(() => company.releaseTouch!())
  expect(drive.cast.manual).toBeUndefined()
  act(() => drive.walk!(point))
  unmount()
  expect(drive.cast.manual).toBeUndefined()
  expect(drive.walk).toBeUndefined()
  expect(company.releaseTouch).toBeUndefined()
})

test('a joystick drag in a scripted scene switches into exploration once and cannot outlive Stop', () => {
  const explore = vi.fn()
  render(
    <TouchControls
      drive={drive}
      scene={sceneFor('aurora-post')}
      name="Oscar"
      explore={explore}
      cast={castFor('aurora-post')}
    />
  )
  act(() => drive.select!(1))
  fireEvent.click(button('Manual move'))
  const pad = screen.getByRole('group', { name: 'Move Bram' })
  pad.setPointerCapture = vi.fn()
  pad.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
  const press = { pointerId: 4, pointerType: 'touch', button: 0, clientX: 93, clientY: 50 }
  fireEvent.pointerDown(pad, press)
  expect(drive.manual?.right).toBe(1)
  fireEvent.click(button('Stop Bram'))
  fireEvent.pointerMove(pad, press)
  expect(drive.manual?.right).toBe(0)
  expect(explore).toHaveBeenCalledOnce()
})

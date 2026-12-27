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

test('plays a scene with the local cast, suspends a cancelled clue and resumes from the last visit', () => {
  const setDuet = vi.fn()
  const key = 'ci.scene.touch.1.kitchen'
  sessionStorage.removeItem(key)
  const controls = () =>
    render(<TouchControls drive={drive} scene={kitchen} name="Maya" cast={castFor('kitchen')} setDuet={setDuet} />)
  const view = controls()
  const choose = (label: string) => {
    fireEvent.click(button('Interact with Maya'))
    fireEvent.click(button('Play story'))
    fireEvent.click(button(label))
  }
  const walk = () =>
    act(() => {
      for (let i = 0; i < 600; i++) {
        director.tick(1 / 60, { viewer: { x: 0, z: 3 }, look: Math.PI, aim: aimed() })
        drive.tick(1 / 60)
      }
    })
  choose('Read the jar labels')
  expect(setDuet).toHaveBeenCalledWith(true)
  fireEvent.click(button('Stop Maya'))
  walk()
  expect(sessionStorage.getItem(key)).toBeNull()
  choose('Read the jar labels')
  walk()
  expect(screen.getByText('Nell')).toBeTruthy()
  expect(button('Continue story')).toBeTruthy()
  const pad = screen.getByRole('group', { name: 'Move Maya' })
  pad.setPointerCapture = vi.fn()
  const press = { pointerId: 1, pointerType: 'touch', button: 0, clientX: 40 }
  fireEvent.pointerDown(pad, press)
  expect(screen.queryByRole('button', { name: 'Continue story' })).toBeNull()
  fireEvent.pointerDown(pad, { ...press, pointerId: 2 })
  expect(pad.matches('.touch-stick[data-raised] [data-active]')).toBe(true)
  fireEvent.pointerUp(pad, press)
  expect(pad.hasAttribute('data-active')).toBe(false)
  fireEvent.pointerDown(pad, press)
  expect(pad.closest('[data-raised]')).toBeNull()
  fireEvent.pointerUp(pad, press)
  view.unmount()
  controls()
  choose('Count the ladles Continue')
  walk()
  expect(button('Explore another ending')).toBeTruthy()
  expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({ finished: 1 })
  const decisions = 'ci.scene.outcomes.1.kitchen'
  fireEvent.click(button('What happens next?'))
  fireEvent.click(button('Trust the neighbours'))
  walk()
  expect(button('Continue story')).toBeTruthy()
  expect(localStorage.getItem(decisions)).toBeNull()
  fireEvent.click(button('Continue story'))
  fireEvent.click(button('Stop Maya'))
  walk()
  expect(localStorage.getItem(decisions)).toBeNull()
  fireEvent.click(button('Interact with Maya'))
  fireEvent.click(button('Play story'))
  fireEvent.click(screen.getByRole('button', { name: /Continue ·/ }))
  walk()
  expect(JSON.parse(localStorage.getItem(decisions)!)).toEqual({ home: 0, latest: 'home' })
  fireEvent.click(button('Explore another ending'))
  expect(screen.getByText(/We left the key with the neighbours/)).toBeTruthy()
  fireEvent.click(button('Clear story decisions'))
  expect(localStorage.getItem(decisions)).toBeNull()
  expect(sessionStorage.getItem(key)).toBeNull()
  sessionStorage.removeItem(key)
})

test('keeps a supporting performer selected while recentering and disallows premature activation', () => {
  leaveStage()
  const outdoor = sceneFor('aurora-post')
  enterStage(outdoor.stage)
  setStageStatus({ ready: true })
  render(<TouchControls drive={drive} scene={outdoor} name="Oscar" cast={castFor('aurora-post')} />)
  act(() => drive.select!(1))
  fireEvent.click(button('Manual move'))
  const control = drive.manual
  const old = drive.recenter
  fireEvent.click(button('Recenter camera'))
  expect(drive.manual).toBe(control)
  expect(drive.recenter).toBe(old + 1)
  fireEvent.click(button('Interact with Bram'))
  fireEvent.click(button('Use a prop'))
  expect(screen.queryByRole('button', { name: 'Grow the ice' })).toBeNull()
  fireEvent.click(button('Start the searchlight'))
  expect(drive.manual?.target).toEqual(outdoor.stage.things.find((item) => item.id === 'searchlight')!.stand)
  expect(director.using).toEqual([])
})

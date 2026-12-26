import { act, advance, createRoot, extend } from '@react-three/fiber'
import { createRef } from 'react'
import { Group, Vector3 } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { director, onStageEvent, takeOrders } from '../../../services/stage'
import { sceneFor } from '../environment/scenes'
import { Onlooker } from './onlooker'
import { Stage } from './Stage'

// What draws and what is touched need a page around them. The director, the walk and the camera are the real ones.
vi.mock('@react-three/xr', () => ({ useXR: (pick: (state: object) => unknown) => pick({ mode: null }) }))
vi.mock('./StageMarks', () => ({ FootShadow: () => null, GoalMark: () => null, StudioFloor: () => null }))
vi.mock('./StageTouch', () => ({ AvatarTouch: () => null, StageTouch: () => null }))

extend({ Group })
/** What the visitor drags to turn the view. */
const picture = document.createElement('div')
const recenter = vi.fn()
let root: ReturnType<typeof createRoot>
let time = 0

beforeEach(async () => {
  recenter.mockReset()
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({
    gl: gl as never,
    frameloop: 'never',
    size: { width: 1280, height: 720, top: 0, left: 0 },
    camera: { position: [0, 1.6, 2.9] }
  })
  await open()
  frame()
})
afterEach(() => act(async () => root.unmount()))

/** The courtyard with the old gate, in a picture that is wide or high. */
const open = (portrait = false) => {
  const world = createRef<Group>()
  const view = { target: new Vector3(0, 1.4, 0), domElement: picture }
  const reach = { minPolarAngle: 0, maxPolarAngle: Math.PI, minDistance: 1, maxDistance: 9 }
  return act(async () =>
    root.render(
      <group ref={world}>
        <Stage
          scene={sceneFor('old-gate')!}
          life={1}
          inXR={false}
          portrait={portrait}
          world={world}
          controls={{ current: { ...view, ...reach } }}
          onlooker={new Onlooker()}
          recenter={recenter}
          headHeight={() => 1.6}
          light={createRef()}
          shadow={createRef()}
        >
          {null}
        </Stage>
      </group>
    )
  )
}
const frame = () => advance((time += 1 / 60))
/** Lets the scene run until something is so, for half a minute at most. */
const until = (so: () => boolean) => {
  for (let i = 0; i < 1800 && !so(); i++) frame()
  expect(so()).toBe(true)
}
const say = (words: string) => {
  expect(takeOrders(words)?.actions).toHaveLength(1)
  frame()
}
const drag = () => picture.dispatchEvent(new Event('wheel'))
const gateIs = (open: boolean) => () => director.using.includes('gate') === open
const done = () => !director.busy

it('goes back to the opening view with a host who has started what fills the scene', () => {
  say('Open the gate')
  until(gateIs(true))
  expect(recenter).not.toHaveBeenCalled()
  // The view goes first. The gate does not wait for anybody to be back.
  const beside = director.position
  until(() => recenter.mock.calls.length > 0)
  expect([recenter.mock.calls, director.position]).toEqual([[['ahead']], beside])
  until(done)
  expect(recenter.mock.calls).toEqual([['ahead'], ['or stay']])
})

it('leaves the view to a visitor who takes hold of it meanwhile, until the next order', () => {
  say('Open the gate')
  until(gateIs(true))
  drag()
  until(done)
  expect(recenter).not.toHaveBeenCalled()
  say('Close the gate')
  until(gateIs(false))
  until(done)
  expect(recenter.mock.calls).toEqual([['ahead'], ['or stay']])
})

it('waits in a high picture until the host is halfway, or nobody would be in it', async () => {
  await open(true)
  const left: number[] = []
  recenter.mockImplementation(() => left.push(Math.hypot(director.position.x, director.position.z)))
  say('Open the gate')
  until(gateIs(true))
  const whole = Math.hypot(director.position.x, director.position.z)
  until(done)
  expect(recenter.mock.calls).toEqual([['ahead'], ['or stay']])
  expect(left[0]).toBeGreaterThan(whole * 0.4)
  expect(left[0]).toBeLessThan(whole * 0.51)
})

it('does not go back with a host who is called away on the way', async () => {
  await open(true)
  let returning = false
  const unhear = onStageEvent(({ type }) => void (returning ||= type === 'return'))
  say('Open the gate')
  until(() => returning)
  unhear()
  // The visitor stands behind the start, so this way leads past it as well.
  say('Come here')
  until(done)
  expect(Math.hypot(director.position.x, director.position.z)).toBeLessThan(1.3)
  expect(recenter).not.toHaveBeenCalled()
})

it('leaves it to them when the same is asked for once more on the way back', () => {
  say('Open the gate')
  until(gateIs(true))
  drag()
  say('Open the gate')
  until(done)
  expect(director.position.z).toBeCloseTo(0, 1)
  expect(recenter).not.toHaveBeenCalled()
})

it('goes back with one who is asked to go back, whoever holds the view', () => {
  say('Go to the column')
  until(done)
  say('Go back')
  drag()
  until(done)
  expect(recenter.mock.calls).toEqual([[true]])
})

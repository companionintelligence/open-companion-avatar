import { act, createRoot, extend, type RootState } from '@react-three/fiber'
import { BoxGeometry, Group, Mesh, Raycaster, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hear } from '@ci-avatar/engine/walk'
import { aimed, director, sight } from '../../../services/stage'
import { SCENES, sceneFor } from '../environment/scenes'
import { StageTouch } from './StageTouch'

/** Over what the name of a thing hangs, in a headset. */
const tags = vi.hoisted(() => vi.fn())
vi.mock('@react-three/drei', () => ({ useCursor: () => {} }))
vi.mock('../xr/NameTag', () => ({
  NameTag: ({ thing }: { thing: { id: string; at: readonly number[] } }) => {
    tags(thing.id, [...thing.at])
    return null
  }
}))

extend({ BoxGeometry, Group, Mesh })
let root: ReturnType<typeof createRoot>
let state: RootState

beforeEach(async () => {
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
})
afterEach(() => act(async () => root.unmount()))

type Triple = readonly [number, number, number]

/** What a ray from these eyes to a place meets first, and where. */
async function met(id: Parameters<typeof sceneFor>[0], place: Triple, eyes: Triple = [0, 1.6, 2.9], inXR = false) {
  await act(
    async () =>
      void (state = root
        .render(<StageTouch key={id} stage={sceneFor(id).stage} inXR={inXR} headHeight={() => 1.6} />)
        .getState())
  )
  state.scene.updateMatrixWorld(true)
  const from = new Vector3(...eyes)
  const [{ object, point }] = new Raycaster(from, new Vector3(...place).sub(from).normalize()).intersectObject(state.scene)
  return { mesh: object as Mesh, point }
}

/** What a tap on a place is for, from where the visitor first stands. */
const tapped = async (scene: Parameters<typeof sceneFor>[0], place: Triple) =>
  (await met(scene, place)).mesh.name.replace(/^stage-(thing|foot)-/, '')

/** A pointer comes onto this, and moves on it. */
function point(mesh: Mesh, at = new Vector3(), pointerId = 1) {
  const { handlers } = (mesh as never as { __r3f: { handlers: Record<string, (event: object) => void> } }).__r3f
  return act(async () => {
    handlers.onPointerOver({ stopPropagation() {} })
    handlers.onPointerMove({ point: at, pointerId })
  })
}

describe('a tap on what the avatar tells a visitor to touch', () => {
  it.each([
    ['the bell', 'northern-lights', [-2.0, 1.5, -1.95], 'aurora'],
    ['the post it hangs on', 'northern-lights', [-2.15, 0.4, -1.9], 'aurora'],
    ['the camera’s legs', 'northern-lights', [-2, 0.5, -0.5], 'camera'],
    ['the sky itself', 'northern-lights', [-1.2, 3.6, -4.4], 'aurora'],
    ['the frosted post', 'northern-lights', [2.15, 1, -1.9], 'crystals'],
    ['the marker stone', 'old-gate', [-2.25, 0.7, -2.7], 'gate'],
    ['the fire bowl on the left', 'old-gate', [-1.18, 0.9, -2.6], 'fire'],
    ['the cord of the sign', 'record-shop', [0.95, 1.45, -2.55], 'neon']
  ] as const)('is for that thing: %s', async (_, scene, place, thing) => {
    expect(await tapped(scene, place)).toBe(thing)
  })

  it('does not take the records under the cord', async () => {
    expect(await tapped('record-shop', [0.6, 0.85, -2.7])).toBe('bins')
  })
})

it('hangs the name of a thing where a headset points at it', async () => {
  const lake = sceneFor('northern-lights').stage
  const [sky, bell] = [lake.things[0].at, lake.things[0].use!.hand!]
  expect(lake.things[0].id).toBe('aurora')
  await act(
    async () => void (state = root.render(<StageTouch stage={lake} inXR headHeight={() => 1.6} />).getState())
  )
  const all: Mesh[] = []
  state.scene.traverse((one) => void (one instanceof Mesh && all.push(one)))
  const [above, below] = all.filter(({ name }) => name === 'stage-thing-aurora')
  await point(above)
  expect(tags).toHaveBeenLastCalledWith('aurora', [...sky])
  await point(below)
  expect(tags).toHaveBeenLastCalledWith('aurora', [...bell])
  await point(above)
  await point(all.find(({ name }) => name === 'stage-foot-aurora')!)
  expect(tags).toHaveBeenLastCalledWith('aurora', [...bell])
})

describe('in a headset, “that” is the thing whose name shows', () => {
  let now = 0
  beforeEach(() => void vi.spyOn(performance, 'now').mockImplementation(() => now))
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['the smoke machine on the right', 'concert-stage', [2.86, 0.5, -2.2], [0.5, 1.6, -1.4], 'smoke', [2.86, 0.4, -2.2]],
    ['the one on the left', 'concert-stage', [-2.86, 0.5, -2.2], [0, 1.6, 0], 'smoke', [-2.86, 0.4, -2.2]],
    ['the fire bowl on the left', 'old-gate', [-1.18, 0.9, -2.6], [0, 1.6, 1], 'fire', [-1.18, 1.15, -2.9]],
    ['the marker stone', 'old-gate', [-2.25, 0.7, -2.7], [0, 1.6, 1], 'gate', 'hand'],
    ['the bell', 'northern-lights', [-2.0, 1.5, -1.95], [0, 1.6, 1], 'aurora', 'hand'],
    ['the post it hangs on', 'northern-lights', [-2.15, 0.4, -1.9], [0, 1.6, 1], 'aurora', 'hand'],
    ['the frosted post', 'northern-lights', [2.15, 1, -1.9], [0, 1.6, 1], 'crystals', 'hand'],
    ['the cord of the sign', 'record-shop', [0.95, 1.45, -2.55], [0, 1.6, 1], 'neon', 'hand']
  ] as const)('%s', async (_, scene, place, eyes, id, tag) => {
    const { stage } = sceneFor(scene)
    const thing = stage.things.find((one) => one.id === id)!
    director.enter(stage)
    sight.visitor = { x: eyes[0], y: eyes[1], z: eyes[2] }
    const { mesh, point: at } = await met(scene, place, eyes, true)
    await point(mesh, at)
    expect(tags).toHaveBeenLastCalledWith(id, [...(tag === 'hand' ? thing.use!.hand! : tag)])
    // It is held there for a moment.
    now += 500
    await point(mesh, at)
    director.tick(0.05, { viewer: { x: eyes[0], z: eyes[2] }, look: Math.PI, aim: aimed() })
    expect(hear('Turn that on', director.vocabulary())).toEqual({
      actions: [{ do: 'use', what: id, on: true }],
      question: ''
    })
  })
})

it('knows what one hand points at in a headset while the other rests on something else', async () => {
  let now = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const { stage } = sceneFor('star-deck')
  director.enter(stage)
  sight.visitor = { x: 0, y: 1.6, z: 1.8 }
  const { mesh: window } = await met('star-deck', [0, 2.4, -4], [0.4, 1.5, 1.4], true)
  const { mesh: table } = await met('star-deck', [-1.62, 1.05, -1.72], [0.4, 1.5, 1.4], true)
  expect([window.name, table.name]).toEqual(['stage-thing-hole', 'stage-thing-shield'])
  for (let frame = 0; frame < 60; frame++, now += 16) {
    await point(window, undefined, 1)
    if (frame > 20) await point(table, undefined, 2)
  }
  director.tick(0.05, { viewer: { x: 0, z: 1.8 }, look: Math.PI, aim: aimed() })
  expect(hear('Turn that on', director.vocabulary()).actions).toEqual([{ do: 'use', what: 'shield', on: true }])
  vi.restoreAllMocks()
})

it('knows by name what stands on every floor', () => {
  for (const { stage } of SCENES)
    for (const { of } of stage.floor.circles)
      if (of) expect(stage.things.map(({ id }) => id)).toContain(of)
})

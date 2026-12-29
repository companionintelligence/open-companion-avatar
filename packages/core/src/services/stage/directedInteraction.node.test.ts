import { afterEach, describe, expect, test } from 'vitest'
import { companionWalk } from '../../components/scene/environment/live/performance'
import { SCENES, type SceneSpec } from '../../components/scene/environment/scenes'
import { machineRoom } from '../../components/scene/environment/scenes/machineRoom'
import { museumScenes } from '../../components/scene/environment/scenes/museum'
import { createSceneInteraction, type SceneCompany, type SceneRequest } from './sceneInteraction'
import { leaveRealRoom, setRealRoom } from './realRoom'
import { aimAt, director, enterStage, leaveStage, setStageStatus } from './stageService'

const near = { id: 'guest-1', name: 'Bea', at: { x: 0, z: -1 } }
const far = { id: 'guest-2', name: 'Ada', at: { x: 0, z: 2.9 } }

/** Drive the same Director, feet, scene definitions and published status that Stage uses, without a renderer. */
function open(scene: SceneSpec = museumScenes[0]) {
  const stage = structuredClone(scene.stage)
  const company: SceneCompany = {
    actor: { id: 'host', name: 'June', body: 'june' },
    guests: [near, far],
    permits: () => true
  }
  enterStage(stage)
  setStageStatus({ ready: true })
  const api = createSceneInteraction(
    () => scene.id,
    () => company
  )
  let turn = 0
  function request(command: string, recipient = 'visitor'): SceneRequest {
    const { visit, revision, actor } = api.observe()
    return {
      actor,
      recipient,
      command,
      visit,
      revision,
      turnId: 'turn-' + ++turn,
      requestId: 'order-' + turn
    }
  }
  const viewer = { x: stage.start.x, z: stage.start.z + scene.look.cameraDistance }
  function run(until = () => !director.busy, onFrame?: () => void) {
    for (let i = 0; i < 1200 && !until(); i++) {
      director.tick(1 / 30, { viewer, look: Math.PI })
      onFrame?.()
      setStageStatus({
        busy: director.busy || director.steering,
        using: director.using,
        placements: director.placements,
        carrying: director.carrying
      })
    }
    expect(until(), scene.id + ' stalled at ' + director.status).toBe(true)
  }
  async function finish(command: string) {
    const req = request(command)
    const receipt = api.perform(req)
    run()
    const result = await receipt
    expect(result, scene.id + ' ' + command).toMatchObject({ ...req, status: 'completed', sceneId: scene.id })
    expect(api.recall('host')).toBe(result)
    return result!
  }
  return { stage, company, api, request, run, finish }
}

afterEach(() => {
  leaveRealRoom()
  leaveStage()
  aimAt(undefined)
})

describe('directed scene interaction', () => {
  test('contact is the boundary for activation, guest knowledge and duplicate delivery', async () => {
    const { api, request, run } = open()
    const req = request('use-tape', near.id)
    const first = api.perform(req)
    expect(api.perform({ ...req })).toBe(first)
    expect(api.perform({ ...req, command: 'show-tape' })).toBeUndefined()
    expect(api.perform({ ...req, turnId: 'different' })).toBeUndefined()
    run(() => !!director.touch)
    expect(director.using).toEqual([])
    expect(api.recall('host')).toBeUndefined()
    expect(api.recall(near.id)).toBeUndefined()
    run(() => director.using.includes('tape'))
    expect(director.busy).toBe(true)
    const receipt = await first
    expect(receipt).toMatchObject({
      ...req,
      status: 'completed',
      target: 'tape',
      witnesses: [near.id],
      line: director.item('tape')!.use!.line,
      fact: expect.stringContaining('June')
    })
    expect(Object.isFrozen(receipt)).toBe(true)
    expect(Object.isFrozen(receipt?.witnesses)).toBe(true)
    expect(api.recall(near.id)).toBe(receipt)
    expect(api.recall(far.id)).toBeUndefined()
    expect(api.recall('absent')).toBeUndefined()
    // Even an old observation can stop the explanation. The switch stays on.
    await expect(api.perform({ ...request('stop'), revision: req.revision })).resolves.toMatchObject({
      status: 'completed'
    })
    expect(director.busy).toBe(false)
    expect(api.perform(req)).toBe(first)
    expect(director.using).toEqual(['tape'])
    expect(api.recall(near.id)).toBe(receipt)
  })

  test('stop before contact cancels the only pending request and permits no replay', async () => {
    const { api, request, run } = open()
    const req = request('use-tape')
    const first = api.perform(req)
    run(() => !!director.touch)
    await expect(api.perform(request('stop'))).resolves.toMatchObject({ status: 'completed' })
    expect(await first).toMatchObject({ status: 'cancelled', witnesses: [] })
    expect(api.perform(req)).toBe(first)
    expect(director.busy).toBe(false)
    expect(director.paused).toBeUndefined()
    expect(director.using).toEqual([])
    expect(api.recall('host')).toBeUndefined()
  })

  test('a second request before the first frame and a flood of stale requests cannot take over the walk', async () => {
    const { api, request, run } = open()
    const req = request('use-tape')
    const first = api.perform(req)
    const other = api.perform(request('show-reader'))
    for (let i = 0; i < 140; i++) api.perform({ ...req, requestId: 'stale-' + i })
    expect(api.perform(req)).toBe(first)
    run()
    expect(await first).toMatchObject({ status: 'completed' })
    expect(await other).toMatchObject({ status: 'refused', witnesses: [] })
    expect(director.using).toEqual(['tape'])
  })

  test('a valid identity alone does not grant an operation, and only the offered vocabulary is executable', async () => {
    const { api, request, company } = open()
    company.permits = (cmd) => cmd !== 'use-tape'
    expect(api.observe().commands).not.toContain('use-tape')
    expect(api.perform({ ...request('show-tape'), coords: [0, 0, 0] })).toBeUndefined()
    expect(api.perform({ ...request('show-tape'), requestId: '' })).toBeUndefined()
    for (const input of [
      request('use-tape'),
      request('arbitrary'),
      request('show-tape', 'missing'),
      { ...request('show-tape'), actor: near.id },
      { ...request('show-tape'), visit: -1 }
    ]) {
      expect(await api.perform(input)).toMatchObject({ status: 'refused', witnesses: [] })
    }
    expect(director.busy).toBe(false)
    expect(api.recall('host')).toBeUndefined()
  })

  test.each(['recipient left', 'second identity', 'grant lost', 'body changed', 'entered AR'] as const)(
    '%s before contact leaves the tape and witness memory unchanged',
    async (failure) => {
      const { api, request, run, company } = open()
      const result = api.perform(request('use-tape', near.id))
      run(() => !!director.touch)
      if (failure === 'recipient left') company.guests = [far]
      if (failure === 'second identity') company.guests = [near, { ...near, name: 'Kim' }]
      if (failure === 'grant lost') company.permits = () => false
      if (failure === 'body changed') company.actor.body = 'other'
      if (failure === 'entered AR') setRealRoom({ state: 'here' })
      run()
      expect(await result).toMatchObject({ status: 'refused', witnesses: [] })
      expect(director.using).toEqual([])
      leaveRealRoom()
      expect(api.recall('host')).toBeUndefined()
    }
  )
  test('a guest moving into view only remembers the actions they saw', async () => {
    const { api, company, finish, run, request } = open()
    const shown = await finish('show-tape')
    expect(shown.fact).toMatch(/pointed/i)
    expect(api.recall(near.id)).toBe(shown)
    const next = api.perform(request('use-tape'))
    run(() => !!director.touch)
    company.guests = [
      { ...near, at: far.at },
      { ...far, at: near.at }
    ]
    run()
    const second = await next
    expect(api.recall(far.id)).toBe(second)
    expect(api.recall(near.id)).toBe(shown)
    company.guests = []
    expect(api.recall(far.id)).toBeUndefined()
    company.guests = [far]
    expect(api.recall(far.id)).toBe(second)
    api.forget()
    expect(api.recall(far.id)).toBeUndefined()
    expect(api.recall('host')).toBeUndefined()
  })

  test('a close bystander behind a partition gets no eyewitness credit', async () => {
    const { api, finish, stage, company } = open()
    company.guests = [{ ...near, at: { x: -1.3, z: -2.1 } }]
    stage.floor.objects.push([
      { x: -0.1, z: -2.6 },
      { x: 0.1, z: -2.6 },
      { x: 0.1, z: -1.7 },
      { x: -0.1, z: -1.7 }
    ])
    const receipt = await finish('use-tape')
    expect(receipt.witnesses).toEqual([])
    expect(api.recall(near.id)).toBeUndefined()
  })

  test('recall follows the person rather than a reused character model and stays private in AR', async () => {
    const { api, finish, company } = open()
    const result = await finish('show-tape')
    company.actor.body = 'hologram'
    expect(api.recall('host')).toBe(result)
    company.actor.id = 'another-host'
    expect(api.recall('another-host')).toBeUndefined()
    expect(api.recall('host')).toBeUndefined()
    setRealRoom({ state: 'lost' })
    expect(api.recall(near.id)).toBeUndefined()
    expect(api.observe()).toMatchObject({ actor: '', guests: [], objects: [], commands: ['stop'] })
  })

  test('forget aborts a pending transaction before erasing its journal', async () => {
    const { api, request, run } = open()
    const result = api.perform(request('use-tape'))
    run(() => !!director.touch)
    api.forget()
    expect(await result).toMatchObject({ status: 'cancelled' })
    expect(api.recall('host')).toBeUndefined()
    expect(director.busy).toBe(false)
    expect(director.using).toEqual([])
  })

  test('a new visit aborts pending work and clears the previous visit’s witness journal', async () => {
    const { api, request, run, finish, stage } = open()
    await finish('show-tape')
    const req = request('use-tape')
    const result = api.perform(req)
    run(() => !!director.touch)
    enterStage(stage)
    expect(await result).toMatchObject({ status: 'cancelled' })
    expect(api.recall(near.id)).toBeUndefined()
    expect(await api.perform(req)).toMatchObject({ status: 'refused', reason: 'stale' })
    expect(director.using).toEqual([])
  })

  test.each(['moved', 'blocked'] as const)('%s target fails without giving story credit', async (kind) => {
    const { api, request, stage, run } = open()
    const tape = stage.things.find((t) => t.id === 'tape')!
    const result = api.perform(request('use-tape'))
    run(() => !!director.touch)
    if (kind === 'moved') tape.at = [0, 1, 2]
    else stage.floor.circles.push({ ...director.position, radius: 0.4 })
    run()
    expect(await result).toMatchObject({ status: 'failed', witnesses: [] })
    expect(api.recall('host')).toBeUndefined()
    expect(director.using).toEqual([])
  })

  test('the spare reel leaves the desk before cards can be placed there', async () => {
    const { api, finish, request } = open(machineRoom)
    expect((await finish('grab-spare')).fact).toMatch(/picked up/i)
    expect(director.carrying).toBe('spare')
    expect(await api.perform(request('place-ramac'))).toMatchObject({ status: 'refused' })
    expect((await finish('place-tape')).fact).toMatch(/tape shelf/i)
    expect(director.placements.get('spare')).toBe('tape')
    await finish('grab-cards')
    const cards = await finish('place-cp500')
    expect(cards.fact).toMatch(/desk/i)
    expect(director.placements.get('cards')).toBe('cp500')
    expect(director.carrying).toBeUndefined()
  })
})

describe.each(SCENES.filter((s) => s.stage.things.length > 0))('$label directed walk', (scene) => {
  test('reaches each exhibit and operates its controls at their authored marks', async () => {
    const { finish, stage } = open(scene)
    for (const t of stage.things) {
      const show = await finish('show-' + t.id)
      expect(show.target).toBe(t.id)
      if (!t.use) continue
      if (t.id === 'receiver') {
        await finish('grab-parcel')
        await finish('place-receiver')
      }
      const on = director.using.includes(t.id)
      await finish('use-' + t.id)
      expect(director.using.includes(t.id)).toBe(!on)
    }
  })
})

describe.each(museumScenes)('a guest follows the guide in $label', (scene) => {
  test('the companion walker reaches a position that permits first-hand recall', async () => {
    const { stage, company, api, request, run } = open(scene)
    const guestWalk = companionWalk(stage.floor, stage.start, 1)!
    const follow = () => {
      company.guests = [{ ...near, at: guestWalk(director.position, 1 / 30) }]
    }
    follow()
    const exhibit = stage.things.find((t) => t.use)!
    const result = api.perform(request('use-' + exhibit.id, near.id))
    run(() => !director.busy, follow)
    const receipt = await result
    expect(receipt).toMatchObject({ status: 'completed', witnesses: [near.id] })
    expect(api.recall(near.id)).toBe(receipt)
  })
})

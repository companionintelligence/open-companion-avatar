import { describe, expect, test, vi } from 'vitest'
import { Director, emptyStage, type DirectedOrder, type Frame, type Stage, type Thing } from './director'

const start = { do: 'use', what: 'drive', on: true } as const

function setup() {
  const drive: Thing = {
    id: 'drive',
    label: 'Drive',
    words: ['drive'],
    at: [1, 1, -2],
    stand: { x: 1, z: -1.3 },
    use: { on: 'Start', off: 'Stop', line: 'It is running.' },
    line: 'Here it is.'
  }
  const tape: Thing = {
    id: 'tape',
    label: 'Tape',
    words: ['tape'],
    at: [-1, 1, -2],
    stand: { x: -1, z: -1.3 },
    portable: { home: 'shelf' }
  }
  const tray: Thing = {
    id: 'tray',
    label: 'Tray',
    words: ['tray'],
    at: [1, 1, 0],
    slot: { label: 'Tray', words: ['tray'], at: [1, 1, 0], stand: { x: 0.4, z: 0 } }
  }
  const stage: Stage = {
    ...emptyStage,
    floor: {
      bounds: [
        [
          { x: -4, z: -4 },
          { x: 4, z: -4 },
          { x: 4, z: 4 },
          { x: -4, z: 4 }
        ]
      ],
      circles: [],
      objects: []
    },
    things: [drive, tape, tray]
  }
  const frame: Frame = { viewer: { x: 0, z: 2 }, look: Math.PI }
  const said: string[] = []
  const actor = new Director(stage, {
    onEvent: (e) => {
      if (e.type === 'say') said.push(e.line)
    }
  })
  const settle = vi.fn<DirectedOrder['settle']>()
  const allow = vi.fn(() => true)
  const request = { allow, settle }
  function run(until = () => !actor.busy) {
    for (let count = 0; count < 500 && !until(); count++) actor.tick(0.05, frame)
    expect(until()).toBe(true)
  }
  return { actor, drive, tape, tray, frame, said, run, request, allow, settle }
}

describe('a directed order is settled once, by the body', () => {
  test('settles at contact, before speech, and keeps the change if speech is interrupted', () => {
    const { actor, said, run, request, settle } = setup()
    settle.mockImplementation((status) => {
      expect(status).toBe('completed')
      expect(actor.using).toEqual(['drive'])
      expect(said).toEqual([])
    })
    actor.order([start], request)
    run(() => !!actor.touch)
    expect(settle).not.toHaveBeenCalled()
    run(() => !!actor.using.length)
    expect(said).toEqual(['It is running.'])
    actor.order({ do: 'stop' })
    expect(actor.using).toEqual(['drive'])
    expect(settle).toHaveBeenCalledTimes(1)
  })
  test('a stop inside the contact callback wins over the pending line', () => {
    const { actor, said, run, request, settle } = setup()
    settle.mockImplementation(() => actor.order({ do: 'stop' }))
    actor.order(start, request)
    run()
    expect(settle).toHaveBeenCalledTimes(1)
    expect(actor.using).toEqual(['drive'])
    expect(said).toEqual([])
  })
  test.each(['stop', 'replace', 'enter', 'place', 'steer'] as const)('%s cancels before contact', (kind) => {
    const { actor, said, run, request, settle } = setup()
    actor.order(start, request)
    run(() => !!actor.touch)
    if (kind === 'stop') {
      const stop = vi.fn()
      actor.order({ do: 'stop' }, { allow: () => false, settle: stop })
      expect(stop.mock.calls.map(([status]) => status)).toEqual(['completed'])
      expect(actor.paused).toBeUndefined()
    } else if (kind === 'replace') actor.order({ do: 'go', to: 'tape' })
    else if (kind === 'enter') actor.enter(emptyStage)
    else if (kind === 'place') actor.place(actor.stage.start)
    else {
      actor.steer(1, 0, 0.05)
      actor.steer(0, 0, 0.05)
    }
    run()
    expect(settle.mock.calls.map(([status]) => status)).toEqual(['cancelled'])
    expect(actor.using).toEqual([])
    expect(said).toEqual([])
  })
  test.each(['move', 'replace', 'revoke', 'lose floor', 'lose mark', 'taken', 'obstruct'] as const)(
    '%s while reaching prevents a commit',
    (kind) => {
      const { actor, drive, frame, said, run, request, settle, allow } = setup()
      actor.order(start, request)
      run(() => !!actor.touch)
      if (kind === 'move') drive.stand!.x += 1
      if (kind === 'replace') actor.stage.things = [{ ...drive }]
      if (kind === 'revoke') allow.mockReturnValue(false)
      if (kind === 'lose floor') frame.area = emptyStage.floor
      if (kind === 'lose mark') actor.walker.position = { x: 0, z: 0 }
      if (kind === 'taken') actor.using = ['drive']
      if (kind === 'obstruct')
        frame.area = { ...actor.stage.floor, circles: [{ ...actor.position, radius: 0.5 }] }
      run()
      expect(settle.mock.calls.map(([status]) => status)).toEqual([
        kind === 'revoke' || kind === 'taken' ? 'refused' : 'failed'
      ])
      expect(actor.using).toEqual(kind === 'taken' ? ['drive'] : [])
      expect(said).toEqual([])
    }
  )
  test('loss of floor while walking releases ownership immediately', () => {
    const { actor, request, frame, settle } = setup()
    actor.order(start, request)
    actor.tick(0.05, frame)
    actor.tick(0.05, { ...frame, area: emptyStage.floor })
    expect(settle.mock.calls[0]).toEqual(['failed', 'floor'])
    expect(actor.busy).toBe(false)
  })
  test('rejects implicit toggles, ungranted actions and multiple commands', () => {
    const { actor, request, allow, settle } = setup()
    actor.order({ do: 'use', what: 'drive' }, request)
    actor.order([start, start], request)
    actor.order({ do: 'go', to: 'drive' }, request)
    allow.mockReturnValue(false)
    actor.order(start, request)
    expect(settle.mock.calls.map(([status]) => status)).toEqual(Array(4).fill('refused'))
    expect(actor.busy).toBe(false)
  })
  test('a revoked grant still reports the failed attempt without asking the UI to speak', () => {
    const { actor, request, settle, run, allow } = setup()
    const onEvent = vi.fn()
    actor.onEvent = onEvent
    actor.order(start, { ...request, silent: true })
    run(() => !!actor.touch)
    allow.mockImplementation(() => {
      throw new Error('no session')
    })
    run()
    expect(settle.mock.calls).toEqual([['refused', 'unknown']])
    expect(onEvent).toHaveBeenCalledWith({ type: 'refused', action: start, trouble: 'unknown', silent: true })
    expect(actor.using).toEqual([])
  })
  test('a pickup cannot turn into an ordinary pointing gesture after losing permission to pick it up', () => {
    const { actor, tape, request, settle, run } = setup()
    actor.order({ do: 'fetch', what: 'tape' }, request)
    tape.portable = undefined
    run()
    expect(settle.mock.calls).toEqual([['refused', 'carry']])
    expect(actor.carrying).toBeUndefined()
  })
  test('the caller cannot redirect an accepted operation by editing its action object', () => {
    const { actor, request, settle, run } = setup()
    const action = { ...start }
    actor.order(action, request)
    Object.assign(action, { what: 'tape' })
    run()
    expect(settle.mock.calls).toEqual([['completed']])
    expect(actor.using).toEqual(['drive'])
  })
  test('a moved target or bad hand mark cannot be reached by a longer arm', () => {
    const { actor, drive, request, settle, run, said } = setup()
    drive.use!.hand = [-2, 1.5, -1.3]
    actor.order(start, request)
    run()
    expect(settle.mock.calls[0]).toEqual(['failed', 'blocked'])
    expect(said).toEqual([])
  })
  test('show waits for a clear approach and points before the line', () => {
    const { actor, request, settle, run, said } = setup()
    const ask = { do: 'show', what: 'drive' } as const
    actor.order(ask, request)
    run(() => !!actor.point)
    expect(settle.mock.calls[0][0]).toBe('completed')
    expect(said).toEqual(['Here it is.'])
    run()
    actor.order(ask, { ...request, silent: true })
    run()
    expect(said).toEqual(['Here it is.'])
    expect(settle).toHaveBeenCalledTimes(2)
  })
  test('a blocked mark refuses the walk and skips the line', () => {
    const { actor, drive, request, settle, run, said } = setup()
    actor.stage.floor.circles = [{ ...drive.stand!, radius: 0.5 }]
    actor.order({ do: 'show', what: 'drive' }, request)
    run()
    expect(settle.mock.calls[0]).toEqual(['failed', 'blocked'])
    expect(said).toEqual([])
  })
  test('a pickup remains held after stop and cannot be dropped into a newly occupied slot', () => {
    const { actor, request, run, settle, tape } = setup()
    actor.order({ do: 'fetch', what: 'tape' }, request)
    run(() => actor.carrying === 'tape')
    actor.order({ do: 'stop' })
    expect(settle.mock.calls[0][0]).toBe('completed')
    const put = { do: 'fetch', what: 'tape', to: 'tray' } as const
    actor.order(put, request)
    run(() => !!actor.goal)
    actor.stage.things = [...actor.stage.things, { ...tape, id: 'other', portable: { home: 'tray' } }]
    run()
    expect(settle.mock.calls[1]).toEqual(['refused', 'occupied'])
    expect(actor.carrying).toBe('tape')
    actor.stage.things = actor.stage.things.slice(0, 3)
    actor.order(put, request)
    run()
    expect(settle.mock.calls[2][0]).toBe('completed')
    expect(actor.carrying).toBeUndefined()
    expect(actor.placements.get('tape')).toBe('tray')
  })
})

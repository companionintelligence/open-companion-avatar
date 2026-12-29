import { clear, distance, type Point, type Action } from '@ci-avatar/engine/walk'
import { director, StageState } from './stageService'
import type { StageCommand } from './stageCommands'
import type { SceneObservation } from './sceneInteraction'

/** Local host capabilities. Neither coordinates nor the policy come from a model or a request. */
export interface SceneCompany {
  actor: { id: string; body: string; name: string }
  guests: readonly { id: string; name: string; at: Point; pronoun?: 'him' | 'her' }[]
  permits: (command: string) => boolean
}
export const solo = (): SceneCompany => ({
  actor: { id: 'guide', name: 'Guide', body: 'guide' },
  guests: [],
  permits: () => true
})

export type SceneRequest = {
  visit: number
  revision: number
  command: string
  requestId: string
  turnId: string
  actor: string
  recipient: string
}
type Outcome = 'completed' | 'cancelled' | 'refused' | 'failed'
export type SceneReceipt = Readonly<
  SceneRequest & {
    sceneId: string
    status: Outcome
    target?: string
    reason?: string
    witnesses: readonly string[]
    /** Authored descriptions only. No visitor text, locations or model output. */
    fact?: string
    line?: string
  }
>

const fields = ['requestId', 'turnId', 'actor', 'recipient', 'command'] as const
function valid(value: unknown): value is SceneRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const input = value as Record<string, unknown>
  return (
    Object.keys(input).length === 7 &&
    ['visit', 'revision'].every((k) => Object.hasOwn(input, k) && Number.isSafeInteger(input[k])) &&
    fields.every(
      (k) =>
        Object.hasOwn(input, k) && typeof input[k] === 'string' && input[k].length > 0 && input[k].length <= 128
    )
  )
}

function effect(action: Action, name: string) {
  if (action.do === 'stop') return {}
  if (action.do !== 'show' && action.do !== 'use' && action.do !== 'fetch') return
  const t = director.stage.things.find((t) => t.id === action.what)
  if (!t) return
  const label = t.label.toLowerCase()
  if (action.do === 'use') {
    if (!t.use || action.on !== director.using.includes(t.id)) return
    const fact = name + (action.on ? ' started the ' : ' stopped the ') + label + '.'
    return { fact, line: action.on ? t.use.line : 'I stopped the ' + label + '.' }
  }
  if (action.do === 'show')
    return { fact: name + ' pointed out the ' + label + '.', line: t.line ?? 'This is the ' + label + '.' }
  if (!action.to && director.carrying === action.what)
    return { fact: name + ' picked up the ' + label + '.', line: 'I have the ' + label + '.' }
  const destination = director.stage.things.find((t) => t.id === action.to)
  if (destination?.slot && !director.carrying && director.placements.get(action.what) === action.to) {
    const placed = ' put the ' + label + ' on the ' + destination.slot.label.toLowerCase() + '.'
    return { fact: name + placed, line: 'I' + placed }
  }
}

/** A short, visit-local journal. Confirmed first-hand knowledge never becomes general conversation history. */
export function directedInteraction(
  sample: () => { snapshot: SceneObservation; offered: StageCommand[] },
  people: () => SceneCompany,
  consume: () => void
) {
  let visit = -1
  let pending: string | undefined
  const receipts = new Map<string, { signature: string; result: Promise<SceneReceipt> }>()
  const journal: SceneReceipt[] = []
  function sync() {
    if (visit === StageState.get().visit) return
    visit = StageState.get().visit
    receipts.clear()
    journal.length = 0
  }

  function recall(id: string) {
    sync()
    const { snapshot } = sample()
    if (!snapshot.ready || snapshot.tracking !== 'authored') return
    if (id !== snapshot.actor && !snapshot.guests.some((g) => g.id === id)) return
    return [...journal]
      .reverse()
      .find((e) => e.sceneId === snapshot.sceneId && (e.actor === id || e.witnesses.includes(id)))
  }

  function cancel() {
    if (pending !== undefined) director.order({ do: 'stop' })
  }
  function forget() {
    cancel()
    receipts.clear()
    journal.length = 0
    consume()
  }

  /** Invalid messages have no identity. Idempotent retries share the exact same promise, including in flight. */
  function perform(input: unknown): Promise<SceneReceipt> | undefined {
    if (!valid(input)) return
    sync()
    const req = Object.freeze({ ...input })
    const signature = JSON.stringify([req.visit, req.revision, ...fields.map((k) => req[k])])
    const existing = receipts.get(req.requestId)
    if (existing) return existing.signature === signature ? existing.result : undefined
    const { snapshot, offered } = sample()
    const stop = req.command === 'stop'
    const action = stop ? ({ do: 'stop' } as const) : offered.find((c) => c.id === req.command)?.actions[0]
    const sceneId = snapshot.sceneId
    const target = action && 'what' in action ? action.what : undefined
    const base = { ...req, sceneId, target }
    const { actor } = people()
    const { body, name } = actor
    const stage = director.stage
    const permit = () => {
      if (stop) return true
      const now = sample().snapshot
      const current = people()
      return (
        now.visit === req.visit &&
        now.ready &&
        now.sceneId === sceneId &&
        now.tracking === 'authored' &&
        stage === director.stage &&
        current.actor.id === req.actor &&
        current.actor.body === body &&
        now.objects.some((t) => t.id === target) &&
        current.permits(req.command) &&
        (req.recipient === 'visitor' || now.guests.filter((g) => g.id === req.recipient).length === 1)
      )
    }
    let resolve!: (value: SceneReceipt) => void
    const result = new Promise<SceneReceipt>((done) => {
      resolve = done
    })
    // Never evict the in-flight request to make room for rejected input.
    if (receipts.size >= 128) {
      for (const key of receipts.keys())
        if (key !== pending) {
          receipts.delete(key)
          break
        }
    }
    receipts.set(req.requestId, { signature, result })
    let settled = false
    function settle(status: Outcome, reason?: string) {
      if (settled) return
      settled = true
      if (pending === req.requestId) pending = undefined
      const confirmed = status === 'completed' && action ? effect(action, name) : undefined
      if (status === 'completed' && !confirmed) {
        status = 'failed'
        reason = 'unverified'
      }
      const witnesses = confirmed?.fact
        ? people()
            .guests.filter(
              ({ at }) =>
                distance(at, director.position) <= 4 &&
                clear(at, director.position, {
                  ...stage.floor,
                  circles: stage.floor.circles.filter((c) => distance(c, at) > 0.01)
                })
            )
            .map((g) => g.id)
        : []
      const receipt: SceneReceipt = Object.freeze({
        ...base,
        status,
        reason,
        ...confirmed,
        witnesses: Object.freeze([...new Set(witnesses)])
      })
      if (receipt.fact) {
        journal.push(receipt)
        if (journal.length > 48) journal.shift()
      }
      resolve(receipt)
    }
    if (!stop && (snapshot.visit !== req.visit || snapshot.revision !== req.revision))
      settle('refused', 'stale')
    else if (!snapshot.ready || !action || (!stop && (pending !== undefined || director.busy)) || !permit())
      settle('refused', 'unavailable')
    else {
      if (!stop) pending = req.requestId
      consume()
      director.order([action], { allow: permit, settle, silent: true })
    }
    return result
  }
  return { perform, recall, cancel, forget }
}

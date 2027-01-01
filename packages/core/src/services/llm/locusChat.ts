import { createSimpleStore } from '@hexafield/simple-store'
import { locusPersona } from '../../components/scene/environment/locus/personas'
import type { LocusId } from '../../components/gallery/locusScenes'
import {
  exchanges, isDialogue, maxQuestion, maxTurns, validTurn, type Exchange, type LocusTurn
} from '../../components/scene/environment/locus/dialogue'

export const LocusLive = createSimpleStore<{ session?: LocusChat }>({})

export function guideKey(id: LocusId, model: string, owner: string | null) {
  return 'oc.locus.v1.' + JSON.stringify([id, locusPersona(id, model).name, owner])
}

export function savedVisit(key: string): Exchange[] | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]')
    return exchanges(data) ? data.map(({ visitor, guide }) => ({ visitor, guide })) : []
  } catch {
    return undefined
  }
}

type Answer = { line?: string; notice?: string }

/** A fresh consent scope per visit. Never reuse the general LLM or transcript history. */
export class LocusChat {
  private recent: Exchange[]
  readonly key: string
  readonly id: LocusId
  readonly model: string
  readonly remember: boolean
  constructor(id: LocusId, model: string, owner: string | null, remember: boolean) {
    this.id = id
    this.model = model
    this.remember = remember
    this.key = guideKey(id, model, owner)
    this.recent = remember ? savedVisit(this.key) ?? [] : []
  }

  async ask(text: string, lit: boolean, signal: AbortSignal): Promise<Answer> {
    if (text.length > maxQuestion) return { notice: 'Please ask in 440 characters or fewer. Nothing was sent.' }
    const current = () => !signal.aborted && LocusLive.get().session === this
    if (!current()) return {}
    const packet: LocusTurn = { id: this.id, model: this.model, recent: this.recent, text, lit }
    if (!validTurn(packet)) return { notice: 'That question couldn’t be sent.' }
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal.addEventListener('abort', cancel, { once: true })
    const timeout = setTimeout(cancel, 20000)
    try {
      const response = await fetch('/api/locus-turn', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(packet), signal: controller.signal, cache: 'no-store',
        credentials: 'omit', redirect: 'error', referrerPolicy: 'origin'
      })
      if (response.status === 429) return { notice: 'The guides need a short break. Try again in a minute.' }
      if (!response.ok) throw Error()
      const { line } = await response.json()
      if (!current()) return {}
      if (!isDialogue(line)) throw Error()
      this.recent = [...this.recent, { visitor: text, guide: line }].slice(-maxTurns)
      if (this.remember) {
        try {
          localStorage.setItem(this.key, JSON.stringify(this.recent))
        } catch {
          return { line, notice: 'This browser couldn’t save the conversation for next time.' }
        }
      }
      return { line }
    } catch {
      return current() ? { notice: 'Live AI is unavailable. Try again or turn off AI for the scripted story.' } : {}
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
    }
  }
}

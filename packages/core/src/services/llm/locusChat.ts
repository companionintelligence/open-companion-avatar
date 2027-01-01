import { createSimpleStore } from '@hexafield/simple-store'
import { locusPersona } from '../../components/scene/environment/locus/personas'
import type { LocusId } from '../../components/gallery/locusScenes'
import {
  isDialogue, maxQuestion, plannedStop, validTurn, type LocusTurn
} from '../../components/scene/environment/locus/dialogue'
import { stories } from '../../components/scene/environment/locus/stories'
import { blank, readBook, recallFor, rememberExchange, type Notebook } from './locusNotebook'

export const LocusLive = createSimpleStore<{ session?: LocusChat }>({})

export function guideKey(id: LocusId, model: string, owner: string | null) {
  return 'oc.locus.v1.' + JSON.stringify([id, locusPersona(id, model).name, owner])
}

export function savedNotebook(key: string) {
  try {
    return readBook(localStorage.getItem(key))
  } catch {
    return undefined
  }
}

export function savedVisit(key: string) {
  return savedNotebook(key)?.recent
}

type Answer = { line?: string; notice?: string }

/** A fresh consent scope per visit. Never reuse the general LLM or transcript history. */
export class LocusChat {
  private book: Notebook = blank()
  private previous?: string | null
  readonly key: string
  readonly id: LocusId
  readonly model: string
  readonly remember: boolean
  constructor(id: LocusId, model: string, owner: string | null, remember: boolean) {
    this.id = id
    this.model = model
    this.remember = remember
    this.key = guideKey(id, model, owner)
    if (remember) {
      try {
        this.previous = localStorage.getItem(this.key)
        this.book = readBook(this.previous)
      } catch { /* Continue with an empty visit. */ }
    }
  }

  private save() {
    try {
      // A deletion or a newer visit in another tab wins even if the storage
      // event has not arrived yet. Do not recreate another visitor's notes.
      if (localStorage.getItem(this.key) !== this.previous) return false
      const value = JSON.stringify(this.book)
      localStorage.setItem(this.key, value)
      this.previous = value
      return true
    } catch {
      return false
    }
  }

  // Only the director emits these authored lines, on arrival or after contact.
  // A past lamp milestone is distinct from the lamp's current physical state.
  hear(line: string) {
    if (LocusLive.get().session !== this) return
    const story = stories[this.id]
    const beat = line === story.clue ? 'view' : line === story.response ? 'signal' : undefined
    if (!beat) return
    const remaining = this.book.notes.filter(note => plannedStop(note, story.sight) !== beat)
    if (this.book[beat] && remaining.length === this.book.notes.length) return
    this.book.notes = remaining
    this.book[beat] = true
    if (this.remember) this.save()
  }

  async ask(text: string, lit: boolean, signal: AbortSignal): Promise<Answer> {
    if (text.length > maxQuestion) return { notice: 'Please ask in 440 characters or fewer. Nothing was sent.' }
    const current = () => !signal.aborted && LocusLive.get().session === this
    if (!current()) return {}
    const packet: LocusTurn = { id: this.id, model: this.model, recent: this.book.recent, text, lit, memory: recallFor(this.book, text) }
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
      this.book = rememberExchange(this.book, { visitor: text, guide: line })
      if (this.remember && !this.save()) {
        return { line, notice: 'This chat couldn’t be saved. Reopen Live AI to check your notes.' }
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

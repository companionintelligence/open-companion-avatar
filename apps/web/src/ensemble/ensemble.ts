import {
  availableBeats,
  direct,
  onStageEvent,
  StageState,
  prepareTurn,
  recall,
  remember,
  keepTurns,
  resumeAudioGraph,
  type AgentService,
  type Cast,
  type CastPerformance,
  type Reason,
  type SceneSpec,
  type Role,
  type takeOrders
} from '@ci-avatar/core'
import { voice, warmVoices } from './voices'
import { generate, hosted, type Engine } from './inference'
import { delay, perform } from './speech'

export type Display = {
  phase: 'Thinking' | 'Speaking' | 'Listening' | 'Paused' | 'Retry'
  lines: { name: string; text: string }[]
  notes: [string, string]
  captionsOnly: boolean
  warming?: boolean
  limited?: boolean
  action: string
  remembered: boolean
  automatic: boolean
  watching: boolean
}

export class Ensemble {
  readonly show: CastPerformance
  private state: Display
  private memory: ReturnType<typeof recall>
  private stageEvent = ''
  private pending?: AbortController
  private next?: number
  private ended = false
  private sequence = 0
  private unsubscribe: () => void
  private scene: SceneSpec
  private cast: Cast
  private agent: AgentService
  private engine: Engine
  private publish: (state: Display) => void

  constructor(scene: SceneSpec, cast: Cast, agent: AgentService, engine: Engine, publish: (state: Display) => void) {
    this.scene = scene
    this.cast = cast
    this.agent = agent
    this.engine = engine
    this.publish = publish
    this.memory = recall(scene.id)
    this.show = { partner: cast.people[1].model, since: 0 }
    this.state = {
      notes: this.memory.notes,
      lines: [],
      watching: false,
      phase: 'Thinking',
      action: '',
      captionsOnly: false,
      remembered: this.memory.turns.length > 0,
      automatic: !matchMedia('(prefers-reduced-motion: reduce)').matches
    }
    this.unsubscribe = onStageEvent((event) => {
      if (event.type === 'say') this.stageEvent = event.line
      if (event.type === 'refused') this.stageEvent = 'Could not complete that movement. ' + event.trouble
      if (event.type === 'done') this.stageEvent = 'Finished ' + JSON.stringify(event.action)
    })
  }

  private update(changes: Partial<Display>) {
    if (this.ended) return
    this.state = { ...this.state, ...changes }
    this.publish(this.state)
  }

  private interrupt() {
    clearTimeout(this.next)
    this.pending?.abort()
    this.pending = undefined
    this.show.addressing = false
    this.show.speaking = undefined
    this.show.voice = undefined
  }

  start(watching = false) {
    void resumeAudioGraph()
    this.update({ watching })
    void this.act(watching ? 'continue' : 'join')
  }

  pause() {
    this.interrupt()
    if (StageState.get().busy || StageState.get().gesturing) direct({ do: 'stop' })
    this.update({ phase: 'Paused', action: '' })
  }

  close() {
    if (this.ended) return
    this.pause()
    this.unsubscribe()
    this.ended = true
  }

  forget() {
    this.pause()
    keepTurns(this.scene.id)
    this.memory = { turns: [], notes: ['', ''] }
    this.sequence = 0
    this.stageEvent = ''
    this.update({ lines: [], notes: this.memory.notes, remembered: false })
  }

  auto() {
    this.update({ automatic: !this.state.automatic })
    if (!this.state.automatic) clearTimeout(this.next)
    else if (this.state.phase === 'Listening') this.schedule()
  }

  private schedule() {
    if (!this.state.automatic || this.ended) return
    this.next = window.setTimeout(() => {
      const stage = StageState.get()
      if (document.hidden || this.state.phase !== 'Listening') return
      if (stage.busy || stage.gesturing || !stage.ready) this.schedule()
      else void this.act('continue')
    }, 5800)
  }

  get speaking() {
    return this.show.speaking !== undefined
  }

  hear(text: string, order: ReturnType<typeof takeOrders>, danger: boolean) {
    if (danger) {
      this.pause()
      return false
    }
    if (order && !order.question && order.actions.some((a) => ['stop', 'stay', 'quiet'].includes(a.do))) this.pause()
    else void this.act('visitor', text, !!order)
    return true
  }

  async act(reason: Reason, text = '', commanded = false) {
    if (this.ended) return
    this.interrupt()
    if (reason !== 'continue' && this.state.watching) this.update({ watching: false })
    this.show.addressing = reason !== 'continue'
    const controller = (this.pending = new AbortController())
    const { signal } = controller
    const lines = text ? [...this.state.lines.slice(-5), { name: 'You', text: text.slice(0, 440) }] : this.state.lines
    this.update({ phase: 'Thinking', warming: false, captionsOnly: false, action: '', lines })
    const timer = setTimeout(() => {
      if (this.pending !== controller) return
      this.interrupt()
      this.update({ phase: 'Retry', action: '' })
    }, 90000)
    try {
      const initial = StageState.get()
      const request = prepareTurn(
        this.scene,
        this.cast,
        initial,
        this.memory,
        text,
        reason,
        commanded,
        this.stageEvent,
        this.sequence
      )
      const online = hosted(this.engine)
      if (online) void warmVoices(this.cast).catch(() => {})
      const { using, placements, carrying, seated, busy, gesturing } = initial
      const { turn, clips } = await generate(
        request,
        text,
        this.engine,
        signal,
        online
          ? {
              id: this.scene.id,
              reason,
              text: text.slice(0, 440),
              commanded,
              event: this.stageEvent.slice(0, 240),
              sequence: this.sequence,
              memory: this.memory,
              stage: { using, placements: [...(placements ?? [])], carrying, seated, busy, gesturing }
            }
          : undefined
      )
      signal.throwIfAborted()
      this.sequence++
      const now = StageState.get()
      const beat = availableBeats(this.scene, now).find((b) => b.key === turn.action)
      let action = 'talk'
      // A newer user order or a changed fixture wins over a slow turn.
      if (beat?.actions.length && !now.busy && !commanded && initial === now && direct(beat.actions)) {
        action = beat.key
        this.update({ action: beat.label })
      }
      const parts: [Role, string][] = [
        [turn.first, turn.lead],
        [turn.first === 0 ? 1 : 0, turn.reply]
      ]
      // Render the reply in the voice worker while the first speaker is on the floor.
      const buffers = parts.map(([role, words], i) =>
        online ? voice(this.cast, role, words, signal).catch(() => undefined) : clips?.[i]
      )
      for (const [i, [who, words]] of parts.entries()) {
        if (online && !i) this.update({ warming: true })
        const clip = await buffers[i]
        signal.throwIfAborted()
        if (i) await delay(turn.lead.endsWith('?') ? 220 : 350, signal)
        signal.throwIfAborted()
        const person = this.cast.people[who]
        this.update({
          phase: 'Speaking',
          warming: false,
          lines: [...this.state.lines.slice(-5), { name: person.name, text: words }]
        })
        await perform(person, who, this.show, words, clip, this.agent, signal, () =>
          this.update({ captionsOnly: true })
        )
      }
      signal.throwIfAborted()
      this.memory = remember(this.memory, { ...turn, action }, this.cast)
      keepTurns(this.scene.id, this.memory)
      this.update({ phase: 'Listening', notes: this.memory.notes, remembered: true })
      this.schedule()
    } catch (error) {
      if (!signal.aborted)
        this.update({
          phase: 'Retry',
          limited: error instanceof Error && error.message === 'Cast rate limit',
          action: ''
        })
    } finally {
      clearTimeout(timer)
      if (this.pending === controller) this.pending = undefined
    }
  }
}

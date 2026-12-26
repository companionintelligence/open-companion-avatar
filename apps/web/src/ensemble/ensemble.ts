import {
  availableBeats,
  advance,
  beginning,
  validProgress,
  chapter,
  fieldScene,
  type Progress,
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
  type JourneyScene,
  type Role,
  type takeOrders
} from '@ci-avatar/core'
import { voice, warmVoices } from './voices'
import { generate, hosted, type Engine } from './inference'
import { delay, perform } from './speech'

export type Display = {
  progress: Progress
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
  inspection?: { label: string; text?: string }
}

export class Ensemble {
  readonly show: CastPerformance
  private state: Display
  private take: { location: string; step: number; actor: string; text: string }[] = []
  private memory: ReturnType<typeof recall>
  private stageEvent = ''
  private pending?: AbortController
  private next?: number
  private ended = false
  private finale = false
  private sequence = 0
  private unsubscribe: () => void
  private home: JourneyScene
  private scene: JourneyScene
  private journal: string
  private cast: Cast
  private agent: AgentService
  private engine: Engine
  private publish: (state: Display) => void

  constructor(scene: JourneyScene, cast: Cast, agent: AgentService, engine: Engine, publish: (state: Display) => void) {
    this.home = scene
    this.journal = 'ci.scene.journey.1.' + scene.id
    let progress = beginning()
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.journal) ?? 'null')
      if (validProgress(saved))
        progress = { step: saved.step, choice: saved.choice, plan: saved.plan, away: saved.away }
    } catch {
      /* storage is optional */
    }
    this.scene = progress.away ? fieldScene(scene.id) : scene
    this.cast = cast
    this.agent = agent
    this.engine = engine
    this.publish = publish
    this.memory = recall(scene.id)
    this.show = { partner: cast.people[1].model, since: 0 }
    this.state = {
      progress,
      notes: this.memory.notes,
      lines: [],
      watching: false,
      phase: 'Thinking',
      action: '',
      captionsOnly: false,
      remembered: this.memory.turns.length > 0,
      automatic: !matchMedia('(prefers-reduced-motion: reduce)').matches
    }
    this.assign(progress)
    this.unsubscribe = onStageEvent((event) => {
      if (event.type === 'say') this.stageEvent = event.line
      if (event.type === 'refused') this.stageEvent = 'Could not complete that movement. ' + event.trouble
      if (event.type === 'done') {
        this.stageEvent = 'Finished ' + JSON.stringify(event.action)
        const next = advance(this.scene.id, this.state.progress, event.action)
        if (next !== this.state.progress) {
          this.finale = next.step === 6
          this.record(next)
        }
      }
    })
  }

  get location() {
    return this.scene
  }
  get story() {
    return chapter(this.home.id, this.state.progress)
  }
  get objective() {
    const target = this.story.target
    if (!target) return
    const status = StageState.get()
    const beats = availableBeats(this.scene, status)
    const action =
      beats.find((b) => b.key === target) ??
      beats.find((b) => b.key === 'stand' || (b.key.startsWith('stop-') && target === 'start-' + b.key.slice(5)))
    return action?.label
  }

  private note(actor: string, text: string) {
    this.take.push({ location: this.scene.label, step: this.state.progress.step, actor, text })
    if (this.take.length > 160) this.take.shift()
  }

  rehearsal() {
    return {
      scene: this.home.id,
      title: this.story.episode.title,
      route: this.story.route,
      progress: { ...this.state.progress },
      discovery: this.story.discovery,
      cast: this.cast.people.map(({ name, role, voice }) => ({ name, role, voice })),
      events: this.take.slice()
    }
  }

  // Desktop, touch and headset controls all point into the same local action list.
  // Never dispatch a stale action after a location change or a completed use.
  get directions() {
    const state = StageState.get()
    const scene = this.scene
    const actors = this.cast.people
    const props = scene.stage.things.filter((t) => t.stand && !t.portable)
    const inspect = props.map((item) => ({
      id: 'inspect-' + item.id,
      label: item.label,
      run: () => {
        if (this.ended || this.scene !== scene || !item.stand) return
        clearTimeout(this.next)
        this.show.station = item.stand
        this.update({ inspection: { label: item.label }, automatic: false })
        this.note('Director', actors[1].name + ' to ' + item.label)
        this.show.reportPosition = (position) => {
          if (
            this.show.station !== item.stand ||
            !item.stand ||
            Math.hypot(position.x - item.stand.x, position.z - item.stand.z) > 0.34
          )
            return
          this.show.reportPosition = undefined
          const text = item.line || 'In position at ' + item.label + '.'
          this.stageEvent = actors[1].name + ' inspected ' + item.label + '. ' + text
          this.note(actors[1].name, text)
          this.update({ inspection: { label: item.label, text } })
        }
      }
    }))
    const moves = availableBeats(scene, state)
      .filter((b) => b.actions.length)
      .map((b) => ({
        id: 'perform-' + b.key,
        label: b.label,
        run: () => {
          if (this.ended || this.scene !== scene) return
          const current = availableBeats(scene, StageState.get()).find((v) => v.key === b.key)
          if (!current?.actions.length) return
          this.pause()
          if (direct(current.actions)) {
            this.note('Director', current.label)
            this.update({ action: current.label, automatic: false })
          }
        }
      }))
    const follow = {
      id: 'cast-follow',
      label: 'Regroup',
      run: () => {
        this.stopInspection()
        this.note('Director', 'Regroup')
      }
    }
    return { inspect, moves, follow }
  }

  get headset() {
    const { assignment, plans, episode, fork, travel } = this.story
    const { progress, phase, watching, inspection } = this.state
    const paused = phase === 'Paused' || phase === 'Retry'
    const tasks = travel
      ? [progress.away ? 'Return home' : 'Travel to ' + episode.place]
      : assignment
        ? plans
        : fork
          ? episode.routes.map((r) => r[0])
          : progress.step === 6
            ? ['Try the other path']
            : this.objective
              ? [this.objective]
              : []
    const { inspect, moves, follow } = this.directions
    const commands = (phase === 'Thinking' ? [] : tasks).map((label, i) => ({
      id: 'cast-step-' + progress.step + '-' + i,
      label: 'Story · ' + label,
      run: () => {
        if (this.state.progress === progress) this.pursue(tasks.length > 1 ? (i as 0 | 1) : undefined)
      }
    }))
    if (watching) commands.push({ id: 'cast-join', label: 'Join conversation', run: () => void this.act('join') })
    commands.push({
      id: 'cast-pause',
      label: paused ? 'Resume' : 'Pause cast',
      run: () => (paused ? void this.act('continue') : this.pause())
    })
    if (inspection) commands.push(follow)
    commands.push(
      ...inspect.map((item) => ({ ...item, label: this.cast.people[1].name + ' · ' + item.label })),
      ...moves
    )
    const line = this.state.lines.at(-1)
    const status =
      phase === 'Speaking' && line
        ? line.name + ' · ' + line.text
        : inspection?.text || this.state.action || episode.title + ' · ' + progress.step + '/6 · ' + phase
    return { status, commands }
  }

  private stopInspection() {
    this.show.station = undefined
    this.show.reportPosition = undefined
    if (this.state.inspection) this.update({ inspection: undefined })
  }

  // Dispatch the partner to the complementary workstation. The actor
  // steers there on the same floor graph and rejoins for the last action.
  private assign(progress: Progress) {
    if (this.state.inspection) {
      if (
        this.state.progress.away === progress.away &&
        progress.step !== 6 &&
        progress.plan === this.state.progress.plan
      )
        return
      this.stopInspection()
    }
    const id = progress.plan === 0 ? (progress.choice ? 'cargo' : 'radio-post') : 'desk'
    this.show.station =
      progress.away && progress.step === 4 && progress.plan !== undefined
        ? this.scene.stage.things.find((t) => t.id === id)?.stand
        : undefined
  }

  private record(progress: Progress) {
    this.assign(progress)
    try {
      if (!progress.step && !progress.away && progress.choice === undefined) sessionStorage.removeItem(this.journal)
      else sessionStorage.setItem(this.journal, JSON.stringify(progress))
    } catch {
      /* still playable without storage */
    }
    this.update({ progress })
  }

  travel(away: boolean) {
    this.pause()
    this.scene = away ? fieldScene(this.home.id) : this.home
    this.stageEvent = 'Arrived at ' + this.scene.label
    this.note('Travel', this.scene.label)
    this.record({ ...this.state.progress, away })
    this.update({ phase: 'Listening' })
    this.schedule()
  }

  pursue(choice?: 0 | 1) {
    if (this.ended) return
    if (choice !== undefined && this.story.assignment) {
      this.stageEvent = 'The visitor picked ' + this.story.plans[choice]
      this.record({ ...this.state.progress, plan: choice })
    } else if (choice !== undefined && this.story.fork) {
      this.record({ ...this.state.progress, choice })
      this.stageEvent = 'The visitor chose ' + this.story.route
    }
    if (choice !== undefined) this.note('Decision', this.stageEvent)
    if (this.story.travel) return this.travel(!this.state.progress.away)
    if (this.state.progress.step === 6) {
      this.pause()
      this.scene = this.home
      this.record(beginning())
      this.stageEvent = 'Revisit the story. Try another approach.'
      this.finale = false
      this.update({ phase: 'Listening', watching: false })
      this.schedule()
      return
    }
    void this.act('continue')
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

  /** `ordered` where the visitor's own words stop the host and go on, as "stop everything" does. A second stop drops the rest. */
  pause(ordered = false) {
    this.interrupt()
    if (!ordered && (StageState.get().busy || StageState.get().gesturing)) direct({ do: 'stop' })
    this.update({ phase: 'Paused', action: '' })
  }

  close() {
    if (this.ended) return
    this.pause()
    this.stopInspection()
    this.unsubscribe()
    this.ended = true
  }

  forget() {
    this.pause()
    this.stopInspection()
    this.take = []
    keepTurns(this.scene.id)
    this.scene = this.home
    this.record(beginning())
    this.memory = { turns: [], notes: ['', ''] }
    this.sequence = 0
    this.finale = false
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
      else if (this.story.travel) {
        if (this.state.watching) this.travel(!this.state.progress.away)
      } else if (this.finale) {
        this.finale = false
        void this.act('continue')
      } else if (this.state.progress.step < 6 && (!(this.story.fork || this.story.assignment) || this.state.watching))
        void this.act('continue')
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
    if (order && !order.question && order.actions.some((a) => ['stop', 'stay', 'quiet'].includes(a.do)))
      this.pause(order.actions.length > 1)
    else if (!order && (this.story.fork || this.story.assignment) && !this.story.travel) {
      const labels = this.story.assignment ? this.story.plans : this.story.episode.routes.map(([label]) => label)
      const option = labels.findIndex((label) => text.toLowerCase().includes(label.toLowerCase()))
      if (option === 0 || option === 1) this.pursue(option)
      else void this.act('visitor', text)
    } else void this.act('visitor', text, !!order)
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
        this.sequence,
        this.state.progress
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
              progress: this.state.progress,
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
      if (this.story.assignment && !commanded) {
        const plan = this.story.tasks.indexOf(turn.action)
        if (plan === 0 || plan === 1) this.record({ ...this.state.progress, plan })
      }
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
      if (text) this.note('You', text.slice(0, 440))
      for (const [who, words] of parts) this.note(this.cast.people[who].name, words)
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

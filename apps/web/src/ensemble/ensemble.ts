import {
  visitStop,
  visitIdea,
  visitingCast,
  finishVisit,
  prepareVisitTurn,
  type Gathering,
  type VisitCard,
  type VisitId,
  type VisitWay,
  exchangeFor,
  playExchange,
  type ExchangePhase,
  availableBeats,
  ally,
  chooseProject,
  completedKey,
  lendHand,
  projects,
  initialPlans,
  sharedPlan,
  progressReport,
  planStories,
  planPairs,
  planSlots,
  type Approach,
  newLife,
  periodAt,
  phaseOf,
  reportLine,
  projectMark,
  routineBeat,
  routinePoint,
  type Life,
  type Resident,
  advance,
  beginning,
  consequences,
  journeyLength,
  type Past,
  chapter,
  fieldScene,
  guestFor,
  turnCast,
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
import { invitations, writeVisit, clearVisits, visitMemory } from './visitBook'
import { keepLife, readLife } from './daybook'
import { outcomes, saveDecision, onOutcomes, clearDecisions } from './outcomes'
import { voice, warmVoices } from './voices'
import { generate, hosted, type Engine } from './inference'
import { delay, perform } from './speech'
import {
  castScope,
  clearContinuity,
  openContinuity,
  readContinuity,
  saveContinuity,
  tabProgress,
  type Continuity
} from './continuity'

type Errand = { owner: Resident; partner?: Resident; target: string; period: number }
export type Display = {
  work?: ExchangePhase
  life: Life
  daily: boolean
  visitPage?: boolean
  visits: VisitCard[]
  meeting?: Gathering
  exhibit?: Resident
  errand?: Errand
  progress: Progress
  past: Past
  phase: 'Thinking' | 'Speaking' | 'Listening' | 'Paused' | 'Retry'
  lines: { name: string; text: string }[]
  notes: [string, string]
  captionsOnly: boolean
  warming?: boolean
  limited?: boolean
  action: string
  guestNote?: string
  remembered: boolean
  rememberAcrossVisits: boolean
  memoryError: boolean
  otherSave: boolean
  automatic: boolean
  watching: boolean
  inspection?: { label: string; text?: string }
}

// Only a clear selection at a real fork should commit a branch. A mention
// inside a question or a refusal ("don't call the market") is not a vote.
function spokenChoice(text: string, labels: string[]) {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .trim()
      .replace(/[.!?]+$/, '')
  const choice = clean(text)
    .replace(/^(?:please |let['’]s |i(?:['’]d like to|['’]ll)? )/, '')
    .replace(/^(?:go with|choose|pick|try|take) (?:the )?/, '')
    .replace(/,? please$/, '')
  if (/^(?:first(?: one| option)?|option (?:one|1))$/.test(choice)) return 0
  if (/^(?:second(?: one| option)?|option (?:two|2))$/.test(choice)) return 1
  return labels.findIndex((label) => clean(label) === choice)
}

export class Ensemble {
  readonly preview: boolean
  readonly show: CastPerformance
  /** Story cues reclaim the camera and any actor held by the touch controls. */
  releaseTouch?: () => void
  private state: Display
  private take: { location: string; step: number; actor: string; text: string }[] = []
  private saved?: Continuity
  private memory: ReturnType<typeof recall>
  private guestMemory: ReturnType<typeof recall>
  private stageEvent = ''
  private proposed?: Resident
  private discussed?: number
  private discovery = ''
  private pending?: AbortController
  private next?: number
  private ended = false
  private finale = false
  private sequence = 0
  private unsubscribePast: () => void
  private unsubscribe: () => void
  private home: JourneyScene
  private scene: JourneyScene
  private journal: string
  private scope: string
  private cast: Cast
  private agent: AgentService
  private engine: Engine
  private publish: (state: Display) => void

  constructor(
    scene: JourneyScene,
    cast: Cast,
    agent: AgentService,
    engine: Engine,
    publish: (state: Display) => void,
    preview = false,
    remember = false
  ) {
    this.preview = preview
    this.home = scene
    this.scope = castScope(scene.id)
    this.journal = 'ci.scene.journey.1.' + this.scope
    this.saved = preview ? undefined : openContinuity(scene.id, remember)
    const progress = preview ? { ...beginning(), away: true } : (this.saved?.progress ?? tabProgress(scene.id))
    this.scene = progress.away ? fieldScene(scene.id) : scene
    this.cast = cast
    this.agent = agent
    this.engine = engine
    this.publish = publish
    this.memory = recall(this.scope)
    this.guestMemory = recall(this.scope + '.guest')
    if (this.saved) {
      this.memory.notes = this.saved.notes
      this.guestMemory.notes = this.saved.guestNotes
    }
    this.show = { partner: cast.people[1].model, since: 0 }
    const past = outcomes(scene.id)
    const life = readLife(scene.id, past)
    if (!preview) keepLife(scene.id, life)
    this.state = {
      progress,
      past,
      life,
      daily: false,
      visits: preview ? [] : invitations(scene.id, life, true),
      notes: this.memory.notes,
      guestNote: this.guestMemory.notes[1],
      lines: [],
      watching: false,
      phase: 'Thinking',
      action: '',
      captionsOnly: false,
      rememberAcrossVisits: !!this.saved,
      memoryError: remember && !this.saved,
      otherSave: !preview && !this.saved && !!readContinuity(scene.id),
      remembered: !!(
        this.saved ||
        this.memory.turns.length ||
        this.guestMemory.turns.length ||
        progress.guest !== undefined
      ),
      automatic: !preview && !matchMedia('(prefers-reduced-motion: reduce)').matches
    }
    this.unsubscribePast = onOutcomes(scene.id, () => {
      const past = outcomes(scene.id)
      const life = readLife(scene.id, past)
      if (this.state.exhibit !== undefined && !life.plans?.built[this.state.exhibit]) this.lookAt()
      this.update({ past, life })
    })
    this.assign(progress)
    this.unsubscribe = onStageEvent((event) => {
      if (this.preview) return
      if (this.state.meeting) return
      // Daily errands are separate from the main journey. A physical completion,
      // never a click or a generated promise, earns the relationship change.
      const errand = this.state.errand
      if (errand) {
        if (event.type === 'refused' || (event.type === 'done' && event.action.do === 'stop')) {
          this.show.routine = undefined
          this.update({ errand: undefined, action: event.type === 'refused' ? 'Couldn’t get there. Try again.' : '' })
          this.background()
          this.schedule()
        } else if (event.type === 'done' && completedKey(event.action) === errand.target) this.finishErrand(errand)
        return
      }
      if (event.type === 'say') this.stageEvent = event.line
      if (event.type === 'refused') {
        this.stageEvent = 'Could not complete that movement. ' + event.trouble
        if (this.state.action === this.story.encounter.action) this.update({ action: this.stageEvent })
      }
      if (event.type === 'done') {
        if (event.action.do === 'stop' && this.state.action === this.story.encounter.action) this.update({ action: '' })
        this.stageEvent = 'Finished ' + JSON.stringify(event.action)
        const next = advance(this.scene.id, this.state.progress, event.action)
        if (next !== this.state.progress) {
          const meeting = next.guest === 'asked' && this.state.progress.guest === undefined
          if (!meeting) this.finale = next.step === journeyLength
          this.record(next)
          if (meeting) {
            const { question, person } = this.story.encounter
            this.stageEvent = person.name + ' asked ' + question
            void this.guestLines(question)
          }
        }
      }
    })
  }

  get away() {
    const m = this.state.meeting
    return m ? visitStop(m.source, m.log.step, m.log.tie).away : this.state.progress.away
  }
  today() {
    this.update({ visitPage: false })
  }
  showVisits() {
    this.daily(true)
    this.update({ visitPage: true })
  }
  private closeStaleVisit() {
    this.leaveGathering()
    this.update({
      visits: invitations(this.home.id, this.state.life),
      daily: true,
      visitPage: true,
      action: 'That gathering ended. Check the next invitation.'
    })
  }
  joinVisit(card: VisitCard) {
    if (this.ended || this.pending || this.state.errand || this.state.meeting) return
    const { source, log } = card
    const { host, away, stop } = visitStop(source, log.step, log.tie)
    const current = invitations(this.home.id, this.state.life).find((i) => i.source === source)
    if (host !== this.home.id || !current || current.log.step !== log.step) {
      this.closeStaleVisit()
      return
    }
    this.releaseTouch?.()
    this.interrupt()
    this.stopInspection()
    this.scene = away ? fieldScene(host) : this.home
    this.show.station = undefined
    this.update({ daily: true, visitPage: true, meeting: current, watching: false, phase: 'Listening' })
    const way = visitIdea(current, this.state.life.plans)
    this.show.visitorMood = way === 1 ? 'cooperate' : 'contest'
    void this.sayLines([
      [1, stop.invite],
      [3, way === 1 ? stop.accept : stop.dare]
    ])
  }
  // One shared outcome even if the invitation is open in two windows.
  joinActivity(way: VisitWay) {
    const m = this.state.meeting
    if (!m || this.ended || this.pending || m.result !== undefined) return
    const { source, log } = m
    const life = readLife(this.home.id, this.state.past)
    const current = invitations(this.home.id, life).find((i) => i.source === source)
    if (
      !current ||
      current.log.step !== log.step ||
      current.log.tie !== log.tie ||
      current.log.history.join() !== log.history.join()
    )
      return this.closeStaleVisit()
    const finished = finishVisit(log, way, life.period)
    writeVisit(source, finished)
    const { stop, away } = visitStop(source, log.step, log.tie)
    const [, visitor] = visitingCast(m).people
    this.show.visitorMood = way === 1 ? 'cooperate' : 'contest'
    this.note('You', (way === 1 ? 'Joined forces with ' : 'Challenged ') + visitor.name + ' · ' + stop.title)
    this.update({ meeting: { ...m, result: way }, visits: invitations(this.home.id, life) })
    const reaction =
      way === 1
        ? log.tie < 0
          ? 'You two finally put the scorebook down. Can I come next time?'
          : log.tie >= 2
            ? 'You’re starting to finish each other’s sentences. Save me a seat next time.'
            : 'You made room for each other. Can we do this at your place next time?'
        : log.tie > 0
          ? 'We’ll call that a friendly match. Who gets to pick the next one?'
          : log.tie < 0
            ? 'I’m keeping the scorecard this time. You two need a referee.'
            : 'A rematch, then? I’ll ask the others to judge.'
    void this.sayLines([
      [1, way === 1 ? stop.together : stop.contest],
      [away ? 2 : 0, reaction]
    ])
  }
  leaveGathering() {
    if (!this.state.meeting) return
    this.interrupt()
    this.scene = this.state.progress.away ? fieldScene(this.home.id) : this.home
    this.show.visitorMood = undefined
    this.assign(this.state.progress)
    this.update({
      meeting: undefined,
      phase: 'Listening',
      action: '',
      visits: invitations(this.home.id, this.state.life)
    })
  }

  get people() {
    return [...this.cast.people, guestFor(this.home.id)]
  }
  get invitation() {
    const { life, progress } = this.state
    const owner = this.proposed
    if (owner !== undefined && (owner !== 2 || progress.away) && !((life.helped | life.deferred) & (1 << owner)))
      return owner
    return chooseProject(life, progress.away)
  }
  get ambitions() {
    return projects(this.home.id, this.state.life)
  }
  get arrangement() {
    return sharedPlan(this.home.id, this.state.life)
  }
  suggest(way: Approach) {
    if (this.ended || this.pending || this.state.errand) return
    const life = readLife(this.home.id, this.state.past)
    const p = life.plans ?? initialPlans()
    // An old button or tab cannot decide a different pair's next meeting.
    if (life.period !== this.state.life.period || p.rounds !== (this.state.life.plans?.rounds ?? 0)) {
      this.update({ life })
      return
    }
    if (p.suggestion === way) return
    this.storeLife({ ...life, plans: { ...p, suggestion: way } })
    this.note(
      'You',
      ['Left it to the cast', 'Suggested teamwork', 'Suggested a friendly contest'][way] +
        ' · ' +
        this.arrangement.story.title
    )
    this.stageEvent =
      'The visitor ' + ['left the plan to the pair.', 'suggested teamwork.', 'suggested a friendly contest.'][way]
  }
  discuss() {
    if (this.ended || this.pending || this.state.errand) return
    const { from, to, proposal, answer } = this.arrangement
    this.discussed = this.state.life.period
    void this.sayLines([
      [from, proposal],
      [to, answer]
    ])
  }
  lookAt(slot?: Resident) {
    if (this.ended || this.state.errand) return
    if (slot !== undefined) {
      if (!this.state.life.plans?.built[slot] || this.pending) return
      if (this.state.progress.away !== (slot === 2)) this.travel(slot === 2)
    }
    this.show.exhibit = slot
    this.update({ exhibit: slot })
  }
  private background() {
    if (this.state.meeting) return
    if (this.state.errand || (this.state.daily && this.state.life.recent.length && this.show.routine?.stand)) return
    this.show.routine = undefined
    if (
      this.ended ||
      this.state.inspection ||
      this.state.phase !== 'Listening' ||
      this.show.station ||
      (!this.state.automatic && !this.state.daily)
    )
      return
    const role = this.state.progress.away ? 2 : 1
    const at = routinePoint(this.scene, role, phaseOf(this.state.life))
    if (at) this.show.routine = { role, at }
  }
  // Local time only. Sleeping tabs do not run timers, move characters or contact AI.
  refreshLife() {
    if (this.preview || this.ended || this.state.errand || this.pending || document.hidden) return
    this.checkSave()
    const past = outcomes(this.home.id)
    const life = readLife(this.home.id, past)
    const visits = invitations(this.home.id, life)
    if (JSON.stringify(visits) !== JSON.stringify(this.state.visits)) {
      if (
        this.state.meeting &&
        visits.find((c) => c.source === this.state.meeting?.source)?.log.step !==
          this.state.meeting.log.step + (this.state.meeting.result ? 1 : 0)
      )
        this.leaveGathering()
      this.update({ visits })
    }
    if (
      JSON.stringify(this.state.life) === JSON.stringify(life) &&
      JSON.stringify(this.state.past) === JSON.stringify(past)
    )
      return
    const changed = life.period > this.state.life.period
    if (changed) this.proposed = undefined
    if (this.state.exhibit !== undefined && (changed || !life.plans?.built[this.state.exhibit])) this.lookAt()
    if (changed && this.state.phase !== 'Paused') keepLife(this.home.id, life)
    this.update({ life, past })
    this.background()
    if (
      changed &&
      !this.state.meeting &&
      this.state.automatic &&
      !this.state.daily &&
      this.state.phase === 'Listening' &&
      !this.state.watching &&
      !this.state.inspection &&
      !StageState.get().busy &&
      !StageState.get().gesturing &&
      this.state.progress.guest !== 'asked'
    ) {
      const who = this.invitation
      if (who !== undefined) void this.sayLines([[who, this.ambitions[who].request]])
    }
  }
  daily(open: boolean) {
    if (!open && this.state.meeting) this.leaveGathering()
    if (open === this.state.daily || this.ended) return
    if (!open && this.state.exhibit !== undefined) this.lookAt()
    this.refreshLife()
    clearTimeout(this.next)
    this.update({ daily: open, visitPage: false })
    this.background()
    if (!open && !this.state.errand && this.state.phase === 'Listening') this.schedule()
  }
  private storeLife(life: Life) {
    keepLife(this.home.id, life)
    this.update({ life })
  }
  defer(owner: Resident) {
    if (this.ended || this.state.errand) return
    const life = readLife(this.home.id, this.state.past)
    if (life.period !== this.state.life.period || life.helped & (1 << owner)) {
      this.update({ life })
      return
    }
    this.storeLife({ ...life, deferred: life.deferred | (1 << owner) })
  }
  // A rival can be invited explicitly, even when the preferred teammate
  // is someone else. As with other errands the truce is earned on arrival.
  reconcile(slot: Resident) {
    if (this.ended || this.pending || this.state.errand || (this.state.life.plans?.ties[slot] ?? 0) >= 0) return
    const [a, b] = planPairs[slot]
    if (slot !== 0 && !this.state.progress.away) {
      this.travel(true)
      return
    }
    const owner = this.state.life.helped & (1 << a) ? b : a
    this.help(owner, true, owner === a ? b : a)
  }
  help(owner: Resident, team = false, invited?: Resident) {
    if (this.ended || this.state.errand || this.pending || (owner === 2 && !this.state.progress.away)) return
    const life = readLife(this.home.id, this.state.past)
    if (life.period !== this.state.life.period || life.helped & (1 << owner)) {
      this.update({ life })
      return
    }
    const state = StageState.get()
    if (invited === owner || (invited === 2 && !this.state.progress.away)) return
    const partner = team ? (invited ?? ally(life, owner, this.state.progress.away)) : undefined
    // When the assigned fixture is running, the cast can reset it and
    // repeat the demonstration. No switch is credited for being on already.
    const target = routineBeat(this.home.id, this.state.progress.away, owner, phaseOf(life))
    const beats = availableBeats(this.scene, state)
    const beat = beats.find((b) => b.key === target)
    const reset = target.startsWith('start-') && beats.find((b) => b.key === 'stop-' + target.slice(6))
    const actions =
      beat?.actions ?? (reset ? [...reset.actions, { do: 'use' as const, what: target.slice(6), on: true }] : undefined)
    if (!actions?.length || !state.ready) {
      this.update({
        action: state.seated
          ? 'Stand up first.'
          : state.carrying
            ? 'Put down the item first.'
            : 'Finish the current action first.'
      })
      return
    }
    this.releaseTouch?.()
    this.interrupt()
    this.stopInspection()
    const label = this.ambitions[owner].label
    this.update({
      phase: 'Listening',
      watching: false,
      action: label,
      errand: { owner, partner, target, period: life.period }
    })
    // The lead is already approaching the instrument. Bring the host along
    // when their project involves them, even on a direct visit.
    const role = owner === 2 || partner === 2 ? 2 : partner !== undefined ? 1 : undefined
    const stand = routinePoint(this.scene, owner, phaseOf(life))
    if (role && stand) {
      const peer = role === 2 ? this.show.listeningTo : this.show.guestAt
      const at = projectMark(this.scene, stand, [peer, this.show.firstAt])
      if (at) this.show.routine = { role, at, stand }
    }
    if (!direct(actions)) {
      this.show.routine = undefined
      this.update({ errand: undefined, action: 'Wait for the scene to load.' })
      this.background()
    }
  }
  private finishErrand({ owner, partner, period }: Errand) {
    const meeting = this.show.routine
    this.show.routine = undefined
    const life = readLife(this.home.id, this.state.past)
    this.update({ errand: undefined, action: '' })
    if (life.period !== period || life.helped & (1 << owner)) {
      this.update({ life })
      return
    }
    const changed = lendHand(life, owner, partner)
    this.storeLife(changed)
    const task = this.ambitions[owner]
    const responder = partner ?? ally(changed, owner, this.state.progress.away)
    this.stageEvent =
      this.people[owner].name +
      ' and the visitor completed ' +
      task.label +
      (partner !== undefined ? ' with ' + this.people[partner].name : '') +
      '.'
    this.note('Project', this.stageEvent)
    void this.sayLines([[responder, task.answer]], meeting)
  }
  get location() {
    return this.scene
  }
  get story() {
    return chapter(this.home.id, this.state.progress)
  }
  get rememberedDecisions() {
    return consequences(this.home.id, this.state.past)
  }
  get storyChoices() {
    const arc = this.story
    return arc.homeFork
      ? arc.returnStory.options.map((o) => o.label)
      : arc.assignment
        ? arc.plans
        : arc.fork
          ? arc.episode.routes.map((r) => r[0])
          : undefined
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

  /** Completed touch discoveries can inform the next improvised exchange,
   * even when the pointing gesture finishes after the dialogue appears. */
  discovered(actor: string, line: string, reply?: { name: string; text: string }) {
    this.note(actor, line)
    if (reply) this.note(reply.name, reply.text)
    this.discovery = actor + ' said “' + line + '”' + (reply ? ' ' + reply.name + ' replied “' + reply.text + '”' : '')
  }

  rehearsal() {
    return {
      scene: this.home.id,
      title: this.story.episode.title,
      route: this.story.route,
      progress: { ...this.state.progress },
      discovery: this.story.discovery,
      guestOutcome: this.story.outcome,
      rememberedDecisions: this.rememberedDecisions,
      plans: this.arrangement,
      improvements: planSlots
        .filter((slot) => this.state.life.plans?.built[slot])
        .map((slot) => ({
          title: planStories[this.home.id][slot].title,
          account: progressReport(this.home.id, this.state.life.plans!, slot)
        })),
      developments: this.state.life.news.map((n) => ({
        name: this.people[n.owner].name,
        news: reportLine(this.home.id, n)
      })),
      cast: [...this.cast.people, guestFor(this.home.id)].map(({ name, role, voice }) => ({ name, role, voice })),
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
        this.releaseTouch?.()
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
        this.releaseTouch?.()
        this.stopInspection()
        this.note('Director', 'Regroup')
      }
    }
    return { inspect, moves, follow }
  }

  get workshop() {
    return exchangeFor(this.home.id)!
  }

  private asksForWork(text: string) {
    const { object, door, title } = this.workshop
    const ask = text
      .toLowerCase()
      .trim()
      .replace(/[.?!]+$/, '')
      .replace(/^(?:(?:can|would|could) you |please )/, '')
    return [
      'show me the handoff',
      'show me how you work together',
      'pass the ' + object,
      'pick up the ' + object,
      'open the ' + door,
      'show me ' + title.toLowerCase()
    ].includes(ask)
  }

  async workTogether() {
    if (this.ended || this.show.exchange) return
    const story = this.workshop
    if (!story) return
    if (!this.state.progress.away) this.travel(true)
    this.pause()
    this.stopInspection()
    const controller = (this.pending = new AbortController())
    const { signal } = controller
    const guest = guestFor(this.home.id)
    const partner = this.cast.people[1]
    const { run, done } = playExchange(
      story,
      signal,
      (work) => this.update({ work }),
      async (role, words) => {
        const person = role === 1 ? partner : guest
        const pair: Cast = { people: [this.cast.people[0], person], plot: this.cast.plot }
        const clip =
          !this.preview && hosted(this.engine) ? await voice(pair, 1, words, signal).catch(() => undefined) : undefined
        signal.throwIfAborted()
        this.note(person.name, words)
        this.update({ phase: 'Speaking', lines: [...this.state.lines.slice(-5), { name: person.name, text: words }] })
        await perform(person, role, this.show, words, clip, this.agent, signal, () =>
          this.update({ captionsOnly: true })
        )
        signal.throwIfAborted()
        this.update({ phase: 'Listening' })
      }
    )
    this.show.exchange = run
    this.update({ phase: 'Listening', work: 'walk', warming: false, action: '', captionsOnly: false })
    const completed = await done
    if (this.pending !== controller || signal.aborted) return
    this.pending = undefined
    this.show.exchange = undefined
    controller.abort()
    if (completed) {
      this.stageEvent = partner.name + ' passed the ' + story.object + ' to ' + guest.name + '. ' + story.finish
      this.note('Stage', this.stageEvent)
    }
    this.update({
      phase: 'Listening',
      work: undefined,
      action: completed ? story.title + ' · Complete' : 'The pair stopped. Clear the work area to try again.'
    })
    this.schedule()
  }

  get guestCues() {
    const progress = this.state.progress
    if (!progress.away || this.ended) return []
    const { encounter } = this.story
    if (progress.guest === 'asked')
      return encounter.options.map(([label], i) => ({
        id: 'guest-answer-' + i,
        label,
        run: () => {
          if (this.ended || this.state.progress !== progress) return
          const [, answer, response, outcome] = encounter.options[i]
          this.note('Decision', label)
          this.stageEvent = outcome
          this.record({ ...progress, guest: i as 0 | 1 })
          void this.guestLines(answer, response).then(() => {
            if (
              this.show.workReady &&
              this.state.phase === 'Listening' &&
              !this.pending &&
              this.state.progress.away &&
              this.state.progress.guest === i
            )
              void this.workTogether()
          })
        }
      }))
    if (progress.guest !== undefined) return []
    return [
      {
        id: 'meet-guest',
        label: encounter.action,
        run: () => {
          if (this.ended || this.state.progress !== progress) return
          const beat = availableBeats(this.scene, StageState.get()).find((b) => b.key === 'start-guest')
          if (!beat) {
            this.update({ action: 'Finish the current action first.' })
            return
          }
          this.pause()
          this.stopInspection()
          if (direct(beat.actions)) {
            this.note('Director', beat.label)
            this.update({ action: beat.label, phase: 'Listening', automatic: false })
          }
        }
      }
    ]
  }

  private async guestLines(question: string, response?: string) {
    this.update({ automatic: false })
    await this.sayLines(
      response
        ? [
            [2, question],
            [1, response]
          ]
        : [[2, question]]
    )
  }
  private async sayLines(lines: [Resident | 3, string][], meeting?: CastPerformance['routine']) {
    this.releaseTouch?.()
    this.interrupt()
    this.show.routine = meeting
    const controller = (this.pending = new AbortController())
    const { signal } = controller
    this.update({
      action: '',
      warming: false,
      captionsOnly: false,
      watching: false,
      remembered: true
    })
    try {
      for (const [role, text] of lines) {
        const person = role === 3 ? visitingCast(this.state.meeting!).people[1] : this.people[role]
        const pair: Cast = role >= 2 ? { people: [this.cast.people[0], person], plot: this.cast.plot } : this.cast
        this.note(person.name, text)
        this.update({ phase: 'Speaking', lines: [...this.state.lines.slice(-5), { name: person.name, text }] })
        const clip = hosted(this.engine)
          ? await voice(pair, role === 0 ? 0 : 1, text, signal).catch(() => undefined)
          : undefined
        signal.throwIfAborted()
        await perform(person, role, this.show, text, clip, this.agent, signal, () =>
          this.update({ captionsOnly: true })
        )
        signal.throwIfAborted()
      }
      this.update({ phase: 'Listening' })
    } catch {
      if (!signal.aborted) this.update({ phase: 'Listening', captionsOnly: true })
    } finally {
      if (this.pending === controller) {
        this.pending = undefined
        this.background()
        this.schedule()
      }
    }
  }

  get headset() {
    const work = {
      id: 'cast-work',
      label: this.show.exchange ? 'Stop scene' : 'Watch · ' + this.workshop.title,
      run: () => (this.show.exchange ? this.pause() : void this.workTogether())
    }
    if (this.preview) return { status: this.state.lines.at(-1)?.text ?? this.workshop.title, commands: [work] }
    const m = this.state.meeting
    if (m) {
      const stop = visitStop(m.source, m.log.step, m.log.tie).stop
      const commands = [{ id: 'leave-visit', label: 'Leave gathering', run: () => this.daily(false) }]
      if (!m.result && !this.pending)
        for (const way of [1, 2] as const)
          commands.unshift({
            id: 'join-' + way,
            label: way === 1 ? 'Work together' : 'Make it a contest',
            run: () => {
              if (this.state.meeting === m) this.joinActivity(way)
            }
          })
      return {
        status: this.state.phase === 'Speaking' ? (this.state.lines.at(-1)?.text ?? stop.title) : stop.title,
        commands
      }
    }
    const { episode, travel } = this.story
    const { progress, phase, watching, inspection } = this.state
    const paused = phase === 'Paused' || phase === 'Retry'
    const tasks = travel
      ? [progress.away ? 'Return home' : 'Travel to ' + episode.place]
      : (this.storyChoices ??
        (progress.step === journeyLength ? ['Try the other path'] : this.objective ? [this.objective] : []))
    const { inspect, moves, follow } = this.directions
    const commands = (phase === 'Thinking' ? [] : tasks).map((label, i) => ({
      id: 'cast-step-' + progress.step + '-' + i,
      label: 'Story · ' + label,
      run: () => {
        if (this.state.progress === progress) this.pursue(tasks.length > 1 ? (i as 0 | 1) : undefined)
      }
    }))
    const owner = this.invitation
    const stamp = this.state.life
    if (!this.state.errand && phase === 'Listening') {
      commands.push({
        id: 'cast-plan',
        label: 'Hear the plan · ' + this.arrangement.story.title,
        run: () => {
          if (this.state.life === stamp) this.discuss()
        }
      })
      for (const way of [1, 2, 0] as const)
        commands.push({
          id: 'cast-plan-' + way,
          label: ['Let them decide', 'Suggest teamwork', 'Suggest a contest'][way],
          run: () => {
            if (this.state.life === stamp) this.suggest(way)
          }
        })
    }
    const localVisit = this.state.visits.find((c) => visitStop(c.source, c.log.step, c.log.tie).host === this.home.id)
    if (localVisit && !this.state.errand && phase === 'Listening')
      commands.push({
        id: 'cast-gathering',
        label: 'Join · ' + visitStop(localVisit.source, localVisit.log.step, localVisit.log.tie).stop.title,
        run: () => this.joinVisit(localVisit)
      })
    if (owner !== undefined && !this.state.errand && phase === 'Listening') {
      for (const team of [false, true])
        commands.push({
          id: team ? 'life-team' : 'life-help',
          label: (team ? 'Team up' : 'Help ' + this.people[owner].name) + ' · ' + this.ambitions[owner].label,
          run: () => {
            if (this.state.life === stamp && this.state.progress === progress) this.help(owner, team)
          }
        })
    }
    commands.push(work)
    if (watching) commands.push({ id: 'cast-join', label: 'Join conversation', run: () => void this.act('join') })
    commands.push({
      id: 'cast-pause',
      label: paused ? 'Resume' : 'Pause cast',
      run: () => (paused ? void this.act('continue') : this.pause())
    })
    if (inspection) commands.push(follow)
    commands.push(...this.guestCues)
    commands.push(
      ...inspect.map((item) => ({ ...item, label: this.cast.people[1].name + ' · ' + item.label })),
      ...moves
    )
    const line = this.state.lines.at(-1)
    const status =
      phase === 'Speaking' && line
        ? line.name + ' · ' + line.text
        : inspection?.text ||
          this.state.action ||
          episode.title + ' · ' + progress.step + '/' + journeyLength + ' · ' + phase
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
        progress.step !== journeyLength &&
        progress.plan === this.state.progress.plan
      )
        return
      this.stopInspection()
    }
    const id = progress.plan === 0 ? (progress.choice ? 'cargo' : 'radio-post') : 'desk'
    // While the lead gets the first clue, the partner goes ahead to the last
    // station. Rejoin before the lead uses it to avoid competing for a mark.
    const pledge = chapter(this.home.id, progress).promise
    const partnerMark = !progress.away && progress.step === 6 && pledge?.last.match(/^(?:show|start)-(.+)$/)?.[1]
    this.show.station = partnerMark
      ? this.scene.stage.things.find((t) => t.id === partnerMark)?.stand
      : progress.away && progress.step === 4 && progress.plan !== undefined
        ? this.scene.stage.things.find((t) => t.id === id)?.stand
        : undefined
  }

  private record(progress: Progress) {
    const previous = this.state.progress
    if (progress.guest !== previous.guest && (progress.guest === 0 || progress.guest === 1))
      saveDecision(this.home.id, 'guest', progress.guest)
    if (previous.step === 5 && progress.step === 6 && progress.choice !== undefined) {
      if (progress.plan !== undefined) saveDecision(this.home.id, 'plan', progress.plan)
      saveDecision(this.home.id, 'route', progress.choice)
    }
    if (previous.step !== journeyLength && progress.step === journeyLength && progress.resolution !== undefined) {
      saveDecision(this.home.id, 'home', progress.resolution)
      this.note('Consequence', chapter(this.home.id, progress).promise!.result)
    }
    this.assign(progress)
    try {
      if (!progress.step && !progress.away && progress.choice === undefined && progress.guest === undefined)
        sessionStorage.removeItem(this.journal)
      else sessionStorage.setItem(this.journal, JSON.stringify(progress))
    } catch {
      /* still playable without storage */
    }
    this.update({ progress })
    if (this.saved) this.rememberAcrossVisits(true)
  }

  travel(away: boolean) {
    this.leaveGathering()
    this.pause()
    this.scene = away ? fieldScene(this.home.id) : this.home
    this.stageEvent = 'Arrived at ' + this.scene.label
    this.note('Travel', this.scene.label)
    this.record({ ...this.state.progress, away })
    this.update({ phase: 'Listening' })
    this.background()
    this.schedule()
  }

  pursue(choice?: 0 | 1) {
    if (this.ended) return
    if (choice !== undefined && this.story.homeFork) {
      this.stageEvent = 'The visitor promised to ' + this.story.returnStory.options[choice].label
      this.record({ ...this.state.progress, resolution: choice })
    } else if (choice !== undefined && this.story.assignment) {
      this.stageEvent = 'The visitor picked ' + this.story.plans[choice]
      this.record({ ...this.state.progress, plan: choice })
    } else if (choice !== undefined && this.story.fork) {
      this.record({ ...this.state.progress, choice })
      this.stageEvent = 'The visitor chose ' + this.story.route
    }
    if (choice !== undefined) this.note('Decision', this.stageEvent)
    if (this.story.travel) return this.travel(!this.state.progress.away)
    if (this.state.progress.step === journeyLength) {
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

  private interrupt(replaced = false) {
    if (this.state.exhibit !== undefined) this.lookAt()
    clearTimeout(this.next)
    this.pending?.abort()
    this.pending = undefined
    if (this.show.exchange) {
      this.show.exchange = undefined
      this.update({ work: undefined, action: '' })
    }
    this.show.routine = undefined
    if (this.state.errand) {
      this.update({ errand: undefined, action: '' })
      if (!replaced) direct({ do: 'stop' })
    }
    this.show.addressing = false
    this.show.speaking = undefined
    this.show.guestSpeaking = false
    this.show.visitorSpeaking = false
    this.show.voice = undefined
  }

  start(watching = false, arrival?: { source: VisitId; step: number }) {
    void resumeAudioGraph()
    if (this.preview) {
      void this.workTogether()
      return
    }
    if (arrival) {
      const invite = this.state.visits.find((c) => c.source === arrival.source && c.log.step === arrival.step)
      if (invite) {
        this.joinVisit(invite)
        return
      }
    }
    this.update({ watching })
    void this.act(watching ? 'continue' : 'join')
  }

  /** `ordered` where the visitor's own words stop the host and go on, as "stop everything" does. A second stop drops the rest. */
  pause(ordered = false) {
    this.releaseTouch?.()
    const helping = !!this.state.errand
    this.interrupt(ordered)
    if (!helping && !ordered && (StageState.get().busy || StageState.get().gesturing)) direct({ do: 'stop' })
    this.update({ phase: 'Paused', action: '' })
  }

  close() {
    if (this.ended) return
    this.pause()
    this.stopInspection()
    this.unsubscribe()
    this.unsubscribePast()
    this.ended = true
  }

  // Revoke a loaded copy on expiry, deletion or another tab’s replacement.
  // The current visit stays playable without sending the old notes again.
  private checkSave() {
    if (!this.saved) return true
    const current = readContinuity(this.home.id)
    if (this.saved.revision === current?.revision) return true
    this.saved = undefined
    openContinuity(this.home.id, false)
    this.memory = { turns: [], notes: ['', ''] }
    this.guestMemory = { turns: [], notes: ['', ''] }
    this.take = []
    this.update({
      rememberAcrossVisits: false,
      otherSave: !!current,
      notes: this.memory.notes,
      guestNote: '',
      lines: []
    })
    return false
  }

  rememberAcrossVisits(enabled: boolean) {
    if (this.preview || this.ended || this.scope !== castScope(this.home.id) || !this.checkSave()) return
    if (!enabled) {
      if (!this.saved) return
      const ok = clearContinuity(this.home.id)
      this.saved = undefined
      this.update({ rememberAcrossVisits: false, memoryError: !ok })
      return
    }
    this.saved = saveContinuity(this.home.id, this.saved, {
      progress: this.state.progress,
      notes: this.memory.notes,
      guestNotes: this.guestMemory.notes
    })
    this.update({ rememberAcrossVisits: !!this.saved, memoryError: !this.saved })
  }

  forget() {
    this.rememberAcrossVisits(false)
    this.leaveGathering()
    clearVisits(this.home.id)
    this.discovery = ''
    this.pause()
    this.stopInspection()
    this.take = []
    clearDecisions(this.home.id)
    keepTurns(this.scope)
    keepTurns(this.scope + '.guest')
    this.guestMemory = { turns: [], notes: ['', ''] }
    this.scene = this.home
    this.record(beginning())
    this.memory = { turns: [], notes: ['', ''] }
    this.sequence = 0
    this.proposed = undefined
    this.discussed = undefined
    this.finale = false
    this.stageEvent = ''
    this.update({
      lines: [],
      notes: this.memory.notes,
      guestNote: '',
      remembered: false,
      daily: false,
      visitPage: false,
      visits: invitations(this.home.id, newLife(periodAt(new Date()))),
      life: newLife(periodAt(new Date()))
    })
  }

  auto() {
    this.update({ automatic: !this.state.automatic })
    this.background()
    if (!this.state.automatic) clearTimeout(this.next)
    else if (this.state.phase === 'Listening') this.schedule()
  }

  private schedule() {
    if (this.show.exchange || this.preview) return
    if (!this.state.automatic || this.ended || this.state.daily || this.state.errand) return
    clearTimeout(this.next)
    this.next = window.setTimeout(() => {
      const stage = StageState.get()
      if (document.hidden || this.state.phase !== 'Listening') return
      if (stage.busy || stage.gesturing || !stage.ready) this.schedule()
      else if (this.story.travel) {
        if (this.state.watching) {
          if (this.state.progress.away) this.travel(false)
          else void this.workTogether()
        }
      } else if (this.finale) {
        this.finale = false
        void this.act('continue')
      } else if (this.state.progress.step < journeyLength && (!this.storyChoices || this.state.watching))
        void this.act('continue')
      else if (
        !this.state.watching &&
        this.discussed !== this.state.life.period &&
        this.state.progress.guest !== 'asked' &&
        (this.arrangement.slot === 0 || this.state.progress.away)
      )
        this.discuss()
    }, 5800)
  }

  get speaking() {
    return this.show.speaking !== undefined || !!this.show.guestSpeaking || !!this.show.visitorSpeaking
  }

  hear(text: string, order: ReturnType<typeof takeOrders>, danger: boolean) {
    if (danger) {
      this.pause()
      return false
    }
    if (!order && !this.state.meeting && !this.state.errand && this.asksForWork(text)) {
      this.note('You', text)
      void this.workTogether()
      return true
    }
    if (this.preview) {
      this.pause()
      return false
    }
    if (order && !order.question && order.actions.some((a) => ['stop', 'stay', 'quiet'].includes(a.do)))
      this.pause(order.actions.length > 1)
    else if (this.state.meeting) {
      if (/^(?:leave (?:the )?gathering|back to (?:the )?story)[.!]?$/i.test(text.trim())) this.daily(false)
      else if (
        !this.state.meeting.result &&
        /^(?:(?:let['’]s )?team up|work together|count me in|make it a contest|compete)[.!]?$/i.test(text.trim())
      ) {
        if (this.pending) {
          this.interrupt()
          this.update({ phase: 'Listening' })
        }
        this.joinActivity(/compete|contest/i.test(text) ? 2 : 1)
      } else void this.act('visitor', text)
    } else if (
      !order &&
      !this.state.errand &&
      /^(?:any invitations|who['’]s visiting|show (?:my )?invitations)[?!.]?$/i.test(text.trim())
    )
      this.showVisits()
    else if (
      !order &&
      /^(?:what are you (?:two |both )?planning together|what are you two planning|let me hear (?:the|your) plan|discuss the plan)[?!.]?$/i.test(
        text.trim()
      )
    )
      this.discuss()
    else if (
      !order &&
      /^(?:make it a (?:contest|competition)|build it together|let them decide)[.!]?$/i.test(text.trim())
    ) {
      this.suggest(/^make/i.test(text.trim()) ? 2 : /^build/i.test(text.trim()) ? 1 : 0)
      this.discuss()
    } else if (
      !order &&
      this.state.progress.away &&
      this.state.progress.guest === 'asked' &&
      this.guestCues.some((c) => c.label.toLowerCase() === text.toLowerCase().trim())
    ) {
      this.guestCues.find((c) => c.label.toLowerCase() === text.toLowerCase().trim())!.run()
    } else if (
      !order &&
      this.invitation !== undefined &&
      /^(?:i(?:'|’)ll help|let's team up|let’s team up|count me in|work together)[.!]?$/i.test(text.trim())
    ) {
      this.help(this.invitation, /team|together/i.test(text))
    } else if (!order && this.storyChoices && !this.story.travel) {
      const option = spokenChoice(text, this.storyChoices)
      if (option === 0 || option === 1) this.pursue(option)
      else void this.act('visitor', text)
    } else void this.act('visitor', text, !!order)
    return true
  }

  async act(reason: Reason, text = '', commanded = false) {
    if (this.ended || this.preview || this.scope !== castScope(this.home.id)) return
    this.checkSave()
    this.releaseTouch?.()
    this.interrupt(commanded)
    if (reason !== 'continue' && this.state.watching) this.update({ watching: false })
    this.show.addressing = reason !== 'continue'
    const controller = (this.pending = new AbortController())
    const { signal } = controller
    const lines = text ? [...this.state.lines.slice(-5), { name: 'You', text: text.slice(0, 440) }] : this.state.lines
    this.update({ phase: 'Thinking', warming: false, captionsOnly: false, action: '', lines })
    // Only transmit the phase, never the local calendar or clock.
    const life = { ...this.state.life, period: phaseOf(this.state.life) }
    const m = this.state.meeting
    const meeting = m ? { ...m, log: { ...m.log, at: 0 } } : undefined
    const cast = m ? visitingCast(m) : turnCast(this.home.id, this.cast, this.state.progress.away, reason, text, life)
    const withGuest = !m && cast !== this.cast
    const memory = m ? visitMemory(m.source, this.home.id) : withGuest ? this.guestMemory : this.memory
    const timer = setTimeout(() => {
      if (this.pending !== controller) return
      this.interrupt()
      this.update({ phase: 'Retry', action: '' })
    }, 90000)
    try {
      const initial = StageState.get()
      const event = [this.discovery, this.stageEvent].filter(Boolean).join(' ')
      const request = meeting
        ? prepareVisitTurn(this.scene, this.away, meeting, memory, text, this.sequence)
        : prepareTurn(
            this.scene,
            cast,
            initial,
            memory,
            text,
            reason,
            commanded,
            event,
            this.sequence,
            this.state.progress,
            this.state.past,
            life
          )
      const online = hosted(this.engine)
      if (online) void warmVoices(cast).catch(() => {})
      const { using, placements, carrying, seated, busy, gesturing } = initial
      const { turn, clips } = await generate(
        request,
        text,
        this.engine,
        signal,
        online
          ? {
              id: this.scene.id,
              progress: meeting ? { ...beginning(), away: this.away } : this.state.progress,
              ...(meeting ? { meeting } : { past: this.state.past, life }),
              reason,
              text: text.slice(0, 440),
              commanded,
              event: event.slice(0, 240),
              sequence: this.sequence,
              memory,
              stage: { using, placements: [...(placements ?? [])], carrying, seated, busy, gesturing }
            }
          : undefined
      )
      signal.throwIfAborted()
      this.discovery = ''
      this.sequence++
      if (!m && request.anchor) {
        const speaker = withGuest && turn.first === 1 ? 2 : turn.first
        if (request.anchor === this.ambitions[speaker].request) this.proposed = speaker
      }
      const now = StageState.get()
      if (!m && this.story.assignment && !commanded) {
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
        online ? voice(cast, role, words, signal).catch(() => undefined) : clips?.[i]
      )
      for (const [i, [who, words]] of parts.entries()) {
        if (online && !i) this.update({ warming: true })
        const clip = await buffers[i]
        signal.throwIfAborted()
        if (i) await delay(turn.lead.endsWith('?') ? 220 : 350, signal)
        signal.throwIfAborted()
        const person = cast.people[who]
        this.update({
          phase: 'Speaking',
          warming: false,
          lines: [...this.state.lines.slice(-5), { name: person.name, text: words }]
        })
        await perform(
          person,
          m ? (who === 1 ? 3 : 1) : who === 1 && withGuest ? 2 : who,
          this.show,
          words,
          clip,
          this.agent,
          signal,
          () => this.update({ captionsOnly: true })
        )
      }
      signal.throwIfAborted()
      if (!this.checkSave()) {
        this.pause()
        return
      }
      if (text) this.note('You', text.slice(0, 440))
      for (const [who, words] of parts) this.note(cast.people[who].name, words)
      const saved = remember(memory, { ...turn, action }, cast)
      if (m) visitMemory(m.source, this.home.id, saved)
      else {
        if (withGuest) this.guestMemory = saved
        else this.memory = saved
        keepTurns(this.scope + (withGuest ? '.guest' : ''), saved)
        if (this.saved) this.rememberAcrossVisits(true)
      }
      this.update({
        phase: 'Listening',
        notes: this.memory.notes,
        guestNote: this.guestMemory.notes[1],
        remembered: true
      })
      this.show.addressing = false
      this.background()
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

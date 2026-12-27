import { Binoculars, ChevronRight, Handshake, Swords, Volume2 } from 'lucide-react'
import {
  initialPlans,
  planPairs,
  planSlots,
  planStories,
  tieName,
  progressReport,
  timesOfDay,
  type Resident
} from '@ci-avatar/core'
import type { Display, Ensemble } from './ensemble'

type Props = { company: Ensemble; state: Display }
function due(period: number, wait: number) {
  const offset = (period % 3) + wait
  const part = timesOfDay[offset % 3].toLowerCase()
  return offset >= 3 ? 'Tomorrow ' + part : 'This ' + part
}
export function Exhibit({ company, state, slot }: Props & { slot: Resident }) {
  const id = company.location.id
  const [a, b] = planPairs[slot]
  const p = state.life.plans!
  return (
    <section className="cast-life cast-exhibit" aria-label="Finished project">
      <button type="button" onClick={() => company.lookAt()}>
        Back to plans
      </button>
      <div className="life-role">
        {[company.people[a].name, company.people[b].name].join(' & ')} · {tieName(p, slot)}
      </div>
      <strong>{planStories[id][slot].title}</strong>
      <p>“{progressReport(id, p, slot)}”</p>
    </section>
  )
}
export function Plans({ state, company }: Props) {
  const { life, phase } = state
  const p = life.plans ?? initialPlans()
  const { from, to, proposal, answer, way, standing, story, slot, recurring } = company.arrangement
  const cast = company.people
  const id = company.location.id
  const busy = phase === 'Thinking' || phase === 'Speaking'
  const Icon = way === 1 ? Handshake : Swords
  const past = planSlots.filter((i) => p.built[i]).sort((a, b) => ((p.rounds + 2 - a) % 3) - ((p.rounds + 2 - b) % 3))
  const place = (i: Resident) => (i === 2 ? company.story.episode.place : 'Home base')
  const pair = (i: Resident) => planPairs[i].map((r) => cast[r].name).join(' & ')
  return (
    <div className="life-plans" data-plan={slot}>
      {past.length > 0 && (
        <section className="life-builds">
          <strong>What they built</strong>
          {past.map((i) => (
            <button key={i} type="button" data-exhibit={i} disabled={busy} onClick={() => company.lookAt(i)}>
              <Binoculars size={17} aria-hidden />
              <span>
                <b>{planStories[id][i].title}</b>
                <small>
                  {place(i)} · {p.built[i] === 1 ? 'Team effort' : 'Contest'}
                </small>
              </span>
              <ChevronRight size={15} aria-hidden />
            </button>
          ))}
        </section>
      )}
      <div className="life-project-head">
        <b>{recurring ? 'Next gathering' : 'Next build'}</b>
        <span>{due(life.period, p.due)}</span>
      </div>
      <strong className="life-plan-title">{story.title}</strong>
      <div className="life-role">
        {place(slot)} · {standing}
      </div>
      <div className="life-proposal">
        <p>
          <b>{cast[from].name}</b> {proposal}
        </p>
        <p>
          <b>{cast[to].name}</b> {answer}
        </p>
      </div>
      <button type="button" className="life-listen" disabled={busy} onClick={() => company.discuss()}>
        <Volume2 size={15} aria-hidden />{' '}
        {slot !== 0 && !state.progress.away ? 'Play voice messages' : 'Hear them plan'}
      </button>
      <div role="status" className="life-choice">
        <Icon size={16} aria-hidden />
        {p.suggestion ? 'You suggested ' : 'They chose '}
        {way === 1 ? 'teamwork' : 'a friendly contest'}
      </div>
      <div role="group" aria-label="Influence this plan" className="life-options">
        {([0, 1, 2] as const).map((i) => (
          <button
            key={i}
            data-approach={i}
            type="button"
            disabled={busy}
            aria-pressed={p.suggestion === i}
            onClick={() => company.suggest(i)}
          >
            {['Their call', 'Team up', 'Compete'][i]}
          </button>
        ))}
      </div>
      <p className="life-explain">
        {recurring
          ? 'They keep meeting to use what they built.'
          : 'They’ll finish it while you’re away. Their choice changes the design.'}{' '}
        Teaming up can mend a rivalry.
      </p>
      <strong>Relationships</strong>
      {planSlots.map((i) => (
        <div key={i}>
          <div className="life-row" data-pair={i}>
            <b>{pair(i)}</b>
            <span>
              {tieName(p, i)}
              {p.latest[i] ? (
                <small>{p.latest[i] === 2 ? 'Last meeting was a contest' : 'Last worked together'}</small>
              ) : null}
            </span>
          </div>
          {p.ties[i] < 0 && planPairs[i].some((r) => !(life.helped & (1 << r))) && (
            <button type="button" disabled={busy} data-reconcile={i} onClick={() => company.reconcile(i)}>
              {i !== 0 && !state.progress.away ? 'Visit ' + company.story.episode.place : 'Work together for a truce'}
            </button>
          )}
        </div>
      ))}
      {state.progress.away && (
        <button type="button" disabled={busy} onClick={() => company.travel(false)}>
          Return home
        </button>
      )}
    </div>
  )
}

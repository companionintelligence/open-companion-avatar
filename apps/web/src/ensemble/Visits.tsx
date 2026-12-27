import { ArrowRight, MapPin, MailOpen, Users } from 'lucide-react'
import {
  visitingCast,
  visitStop,
  visitIdea,
  visitBond,
  pastVisits,
  sceneFor,
  episodes,
  type VisitCard
} from '@ci-avatar/core'
import type { Display, Ensemble } from './ensemble'
import { visitLink } from './visitBook'

type Props = { state: Display; company: Ensemble }
const venue = ({ source, log }: VisitCard) => {
  const { host, away } = visitStop(source, log.step, log.tie)
  return away ? episodes[host].place : sceneFor(host).label
}
export function Invitation({ company, state }: Props) {
  const here =
    state.visits.find((c) => visitStop(c.source, c.log.step, c.log.tie).host === company.location.id) ?? state.visits[0]
  const [host, guest] = visitingCast(here).people
  return (
    <button type="button" className="visit-teaser" onClick={() => company.showVisits()}>
      <MailOpen size={17} aria-hidden />
      <span>
        {host.name} invites you · {guest.name} is visiting
      </span>
      <ArrowRight size={15} aria-hidden />
    </button>
  )
}
export function Visits({ company, state }: Props) {
  const busy = state.phase === 'Speaking' || state.phase === 'Thinking'
  const m = state.meeting
  if (m) {
    const { stop, visitor } = visitStop(m.source, m.log.step, m.log.tie)
    const [host, traveller] = visitingCast(m).people
    const next = state.visits.find((c) => c.source === m.source)!
    const then = visitStop(next.source, next.log.step, next.log.tie)
    const way = visitIdea(m, state.life.plans)
    const bond = visitBond(next.log.tie, next.log.step)
    return (
      <section className="cast-life gathering" aria-label="Gathering" data-meeting={m.source} data-step={m.log.step}>
        <div className="visit-place">
          <MapPin size={14} aria-hidden />
          {venue(m)} · {(m.log.step % 4) + 1}/4
        </div>
        <strong>{stop.title}</strong>
        <div className="life-role" data-visit-bond="">
          {traveller.name} from {sceneFor(visitor).label} · {bond}
        </div>
        {m.result ? (
          <>
            <p role="status" data-visit-result={m.result}>
              <b>{host.name}</b> {m.result === 1 ? stop.together : stop.contest}
            </p>
            <div className="visit-place">Next · {then.stop.title}</div>
            <a className="visit-link" href={visitLink(next)} data-visit-next="">
              <span>
                Join {traveller.name} at {venue(next)}
              </span>
              <ArrowRight size={16} aria-hidden />
            </a>
          </>
        ) : (
          <>
            <p>
              <b>{host.name}</b> {stop.invite}
            </p>
            <p>
              <b>{traveller.name}</b> {way === 1 ? stop.accept : stop.dare}
            </p>
            <div className="life-pair">
              <button
                className="life-help"
                type="button"
                data-visit-way="1"
                disabled={busy}
                onClick={() => company.joinActivity(1)}
              >
                {m.log.tie < 0 ? 'Make peace' : 'Work together'}
              </button>
              <button type="button" data-visit-way="2" disabled={busy} onClick={() => company.joinActivity(2)}>
                {m.log.tie < 0 ? 'Rematch' : 'Compete'}
              </button>
            </div>
          </>
        )}
        <button type="button" className="visit-leave" data-visit-leave="" onClick={() => company.leaveGathering()}>
          Leave gathering
        </button>
      </section>
    )
  }
  return (
    <div className="life-plans visits">
      {state.visits.map((c) => {
        const { source, log } = c
        const { stop, host, visitor } = visitStop(source, log.step, log.tie)
        const here = host === company.location.id
        const [local, guest] = visitingCast(c).people
        const earlier = pastVisits(c)
        return (
          <section key={source} data-route={source}>
            <div className="life-project-head">
              <span>
                <Users size={15} aria-hidden /> {local.name} & {guest.name}
              </span>
              <span>{visitBond(log.tie, log.step)}</span>
            </div>
            <strong className="life-plan-title">{stop.title}</strong>
            <div className="life-role">
              {guest.name} from {sceneFor(visitor).label} · {(log.step % 4) + 1}/4
            </div>
            <p>
              <b>{local.name}</b> {stop.invite}
            </p>
            {here ? (
              <button
                type="button"
                className="life-help"
                disabled={busy}
                data-invite-here=""
                onClick={() => company.joinVisit(c)}
              >
                Join at {venue(c)}
              </button>
            ) : (
              <a className="visit-link" data-invite-away="" href={visitLink(c)}>
                Travel to {venue(c)}
                <ArrowRight size={16} aria-hidden />
              </a>
            )}
            {earlier.length > 0 && (
              <details>
                <summary>
                  {earlier[0].attended ? 'Last time' : 'While you were away'} · {earlier[0].stop.title}
                </summary>
                {earlier.map((e) => (
                  <p key={e.step}>
                    <b>
                      {e.stop.title} · {e.way === 1 ? 'Together' : 'Contest'}
                    </b>
                    <br />
                    {e.account}
                  </p>
                ))}
              </details>
            )}
          </section>
        )
      })}
      <p className="life-explain">
        Hosts trade places after each gathering. If you miss one, they meet on their own after a day.
      </p>
    </div>
  )
}

import { Visits } from './Visits'
import { Plans, Exhibit } from './Plans'
import { useState } from 'react'
import { Check, Sunrise, Sun, Moon, UsersRound } from 'lucide-react'
import {
  ally,
  tieName,
  pairSlot,
  bondNames,
  connection,
  edge,
  phaseOf,
  projectStages,
  reportLine,
  residents,
  timesOfDay,
  trustNames,
  type Resident
} from '@ci-avatar/core'
import type { Display, Ensemble } from './ensemble'

export function DailyLife({ company, state }: { company: Ensemble; state: Display }) {
  const { life, progress, errand } = state
  const [planning, setPlanning] = useState(false)
  const [selection, select] = useState<Resident>()
  const offer = company.invitation
  const index = errand?.owner ?? selection ?? offer ?? life.recent[0]?.owner ?? 0
  const cast = company.people
  const person = cast[index]
  const task = company.ambitions[index]
  const partner = ally(life, index, progress.away)
  const team = cast[partner]
  const phase = phaseOf(life)
  const Clock = [Sunrise, Sun, Moon][phase]
  const done = !!(life.helped & (1 << index))
  const deferred = !!(life.deferred & (1 << index))
  const elsewhere = index === 2 && !progress.away
  const latest = life.news[0]
  if (state.meeting) return <Visits company={company} state={state} />
  if (state.exhibit !== undefined) return <Exhibit state={state} company={company} slot={state.exhibit} />
  if (errand)
    return (
      <section className="cast-life life-errand" aria-label="Daily life">
        <p role="status">
          {errand.partner === undefined ? person.name : person.name + ' & ' + cast[errand.partner].name} · {task.goal}
        </p>
        <button type="button" onClick={() => company.pause()}>
          Stop activity
        </button>
      </section>
    )
  const busy = state.phase === 'Thinking' || state.phase === 'Speaking'
  const news = (entry: typeof latest) => (
    <p>
      <b>{cast[entry.owner].name}</b> “{reportLine(company.location.id, entry)}”
    </p>
  )
  return (
    <section className="cast-life" aria-label="Daily life">
      <header>
        <Clock size={16} aria-hidden />
        <b>{timesOfDay[phase]}</b>
        <span>Local time</span>
      </header>
      <div className="life-tabs" role="group" aria-label="Daily life views">
        <button
          type="button"
          aria-pressed={!planning && !state.visitPage}
          onClick={() => {
            company.today()
            setPlanning(false)
          }}
        >
          Today
        </button>
        <button
          type="button"
          aria-pressed={planning && !state.visitPage}
          onClick={() => {
            company.today()
            setPlanning(true)
          }}
        >
          Plans
        </button>
        <button type="button" aria-pressed={!!state.visitPage} onClick={() => company.showVisits()}>
          Visits
        </button>
      </div>
      {state.visitPage ? (
        <Visits company={company} state={state} />
      ) : planning ? (
        <Plans state={state} company={company} />
      ) : (
        <>
          {latest && (
            <div className="life-news" data-life-news="">
              <strong>Since your last visit</strong>
              {news(latest)}
              {life.news.length > 1 && (
                <details>
                  <summary>Earlier news</summary>
                  {life.news.slice(1).map((entry) => (
                    <div key={entry.owner + '-' + entry.kind + (entry.follow ? '-follow' : '')}>{news(entry)}</div>
                  ))}
                </details>
              )}
            </div>
          )}
          <div className="life-people" role="group" aria-label="Choose a companion">
            {residents.map((r) => (
              <button key={r} type="button" aria-pressed={index === r} onClick={() => select(r)}>
                {cast[r].name}
                {!!(life.helped & (1 << r)) && <Check size={14} aria-label="Helped" />}
              </button>
            ))}
          </div>
          <div className="life-project" data-life-chapter={life.established & (1 << index) ? 2 : 1}>
            <div className="life-role">
              {person.role} · {trustNames[connection(life.trust[index])]}
            </div>
            {!!(life.established & (1 << index)) && <div className="life-next">Follow-up project</div>}
            <strong>{task.goal}</strong>
            <div className="life-progress">
              <progress aria-label="Project progress" value={life.work[index] + 1} max={4} />
              {projectStages[life.work[index]]}
            </div>
            <p>{task.routine[phase]}</p>
            {elsewhere ? (
              <button type="button" onClick={() => company.travel(true)} disabled={busy}>
                Visit {person.name} · {company.story.episode.place}
              </button>
            ) : done ? (
              <div role="status" data-life-done="">
                <strong>You helped {person.name}</strong>
                <p>{task.answer}</p>
                <p>
                  {life.established & (1 << index)
                    ? 'Check back next period to hear how it went.'
                    : 'A new project opens ' + ['this afternoon', 'this evening', 'tomorrow morning'][phase] + '.'}
                </p>
                {offer !== undefined && (
                  <button type="button" onClick={() => select(offer)}>
                    Hear from {cast[offer].name}
                  </button>
                )}
              </div>
            ) : (
              <>
                {deferred && <p role="status">Saved for later. You can still help when you’re ready.</p>}
                <p className="life-question">“{task.request}”</p>
                <button
                  type="button"
                  data-life-help={index}
                  className="life-help"
                  disabled={busy}
                  onClick={() => {
                    select(index)
                    company.help(index)
                  }}
                >
                  {task.label}
                </button>
                <div className="life-pair">
                  <button
                    type="button"
                    data-life-team={index}
                    disabled={busy}
                    onClick={() => {
                      select(index)
                      company.help(index, true)
                    }}
                  >
                    <UsersRound size={15} aria-hidden /> Team up with {team.name}
                  </button>
                  {!deferred && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        company.defer(index)
                        select(undefined)
                      }}
                    >
                      Later
                    </button>
                  )}
                </div>
              </>
            )}
            <details>
              <summary>Schedule &amp; relationships</summary>
              {residents.map((slot) => (
                <div key={slot} className="life-row" aria-current={phase === slot ? 'time' : undefined}>
                  <b>{timesOfDay[slot]}</b>
                  <span>{task.routine[slot]}</span>
                </div>
              ))}
              {residents
                .filter((r) => r !== index)
                .map((r) => (
                  <div key={r} className="life-row">
                    <b>{cast[r].name}</b>
                    <span>
                      {life.plans
                        ? tieName(life.plans, pairSlot(index, r))
                        : bondNames[connection(life.bonds[edge(index, r)])]}
                    </span>
                  </div>
                ))}
              <p>
                Help directly to advance a project faster. Team up to strengthen their bond and move both projects
                forward.
              </p>
              <p>
                New routines start at 5 am, noon and 6 pm. When you return, their news reflects time passed and what you
                helped with.
              </p>
            </details>
            {progress.away && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  select(undefined)
                  company.travel(false)
                }}
              >
                Return home
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}

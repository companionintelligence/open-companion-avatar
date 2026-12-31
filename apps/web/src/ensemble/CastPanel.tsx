import { useEffect, useState } from 'react'
import { browserReady } from './inference'
import { ChevronDown, ChevronUp, Pause, Play, Sparkles, Trash2, X } from 'lucide-react'
import {
  isNativeShell,
  journeyLength,
  useBack,
  visitingCast,
  visitStop,
  type VisitId,
  type Cast
} from '@ci-avatar/core'
import type { Display, Ensemble } from './ensemble'
import { Invitation } from './Visits'
import { arrivalFor, visitMemory } from './visitBook'
import { DailyLife } from './DailyLife'
import { Rehearsal } from './Rehearsal'
import './cast.css'

export function CastPanel({
  id,
  xr,
  cast,
  source,
  loading,
  company,
  state,
  start,
  leave,
  room
}: {
  id?: string
  xr?: import('@react-three/xr').XRStore | null
  cast: Cast
  source?: string
  loading: boolean
  company?: Ensemble
  state?: Display
  start: (watching: boolean | 'handoff', arrival?: { source: VisitId; step: number }) => void
  leave: () => void
  room: boolean
}) {
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const portrait = window.matchMedia('(max-width: 640px) and (orientation: portrait)')
    const sync = () => setCompact(portrait.matches)
    sync()
    portrait.addEventListener('change', sync)
    return () => portrait.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    if (!company) return
    const refresh = () => company.refreshLife()
    const clock = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.clearInterval(clock)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [company])
  const [intro, setIntro] = useState(false)
  const [directing, direct] = useState(false)
  const [folded, fold] = useState(false)
  const [history, setHistory] = useState(false)
  const [supported, setSupported] = useState<boolean>()
  useBack(!!company || intro, company ? leave : () => setIntro(false))
  useEffect(() => {
    if (!intro) return
    window.speechSynthesis?.getVoices()
    if (source !== 'Browser AI') return
    let closed = false
    void browserReady().then((ready) => {
      if (!closed) setSupported(ready)
    })
    return () => {
      closed = true
    }
  }, [intro, source])
  useEffect(() => {
    if (!company) {
      direct(false)
      setHistory(false)
      fold(false)
    }
  }, [company])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !company ||
        company.preview ||
        e.defaultPrevented ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest('input,textarea,select,[role=textbox]')))
      )
        return
      if (e.key === 'Escape') {
        company.daily(false)
        direct(false)
        setHistory(false)
      }
      if (e.key.toLowerCase() === 'd' && e.shiftKey) {
        e.preventDefault()
        company.daily(false)
        direct((v) => !v)
        setHistory(false)
        fold(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [company])
  const arrival = id && !company ? arrivalFor(id, window.location.search) : undefined
  const names = (state?.meeting ? visitingCast(state.meeting) : cast).people.map((p) => p.name).join(' & ')
  if (!company || !state)
    return (
      <div className={'cast-invite' + (room ? ' cast-room' : '')}>
        {arrival && source && !intro && (
          <section className="cast-intro visit-arrival">
            <strong>{visitStop(arrival.source, arrival.step, arrival.tie).stop.title}</strong>
            <p>
              {cast.people[1].name} is hosting.{' '}
              {source === 'Online cast'
                ? 'Chat sends dialogue and shared visit history to Cloudflare Workers AI. '
                : ''}
              Visits are saved on this device.
            </p>
            <button
              className="cast-enter"
              type="button"
              data-visit-arrive=""
              disabled={loading}
              onClick={() => start(false, arrival)}
            >
              Join gathering
            </button>
          </section>
        )}
        <button className="cast-pill" aria-expanded={intro} onClick={() => setIntro(!intro)}>
          <Sparkles size={16} aria-hidden /> Live cast
        </button>
        {intro && (
          <section className="cast-intro" aria-label="Live cast">
            <strong>{names}</strong>
            <p>{cast.plot}</p>
            <button
              type="button"
              data-preview=""
              className="cast-watch cast-preview"
              disabled={loading}
              onClick={() => {
                setIntro(false)
                start('handoff')
              }}
            >
              <Play size={16} aria-hidden /> Watch the handoff
            </button>
            {source === 'Browser AI' && supported === undefined ? (
              <p role="status">Checking browser support…</p>
            ) : source && (source !== 'Browser AI' || supported) ? (
              <>
                {source === 'Online cast' ? (
                  <>
                    <p>
                      Joining or watching sends this scene’s dialogue, notes, decisions, daily activities, shared plans,
                      relationships, gatherings and actions to Cloudflare Workers AI. Replies may be inaccurate.
                    </p>
                    <p>
                      Voices play on this device after a one-time download of about 70 MB. Your tab keeps six exchanges
                      per pairing and their notes. Clear them with Forget.
                    </p>
                  </>
                ) : (
                  <p>
                    {source} generates both roles. Replies can be wrong. This tab keeps six exchanges per pairing and
                    their notes. Clear them with Forget.
                  </p>
                )}
                <p>
                  Choices, projects, relationships and changes to buildings stay on this device across visits. Use
                  Forget this scene to clear them, including visits shared with other worlds.
                </p>
                {source === 'Browser AI' && <p>Your browser may need to download its on-device model.</p>}
                <button
                  className="cast-enter"
                  disabled={loading}
                  onClick={() => {
                    setIntro(false)
                    start(false)
                  }}
                >
                  {loading ? 'Loading cast…' : 'Join live scene'}
                </button>
                <button
                  className="cast-watch"
                  disabled={loading}
                  onClick={() => {
                    setIntro(false)
                    start(true)
                  }}
                >
                  Watch them improvise
                </button>
              </>
            ) : (
              // The apps have no such model to choose in Settings.
              !isNativeShell() && (
                <p role="status">
                  {loading
                    ? 'Loading the on-device model…'
                    : 'Live dialogue needs a local model. In Settings, choose On-device (WebLLM) and restart, or open the local voice studio. The regular scene is still available.'}
                </p>
              )
            )}
          </section>
        )}
      </div>
    )

  const activeCast = state.meeting ? visitingCast(state.meeting) : cast
  const notes = state.meeting ? visitMemory(state.meeting.source, company.location.id).notes : state.notes
  const choices = company.storyChoices
  const { episode, route, narrative, homeFork, returnStory, travel, promise, discovery } = company.story
  const { step, away } = state.progress
  const { encounter, outcome } = company.story
  const guest = encounter.person
  if (company.preview) {
    const line = state.lines.at(-1)
    return (
      <>
        <section className="cast-bar" data-work-phase={state.work ?? 'idle'} aria-label="Handoff controls">
          <div className="cast-row">
            <strong>
              {cast.people[1].name} &amp; {guest.name}
            </strong>
            <button type="button" aria-label="Leave handoff" onClick={leave}>
              <X size={18} />
            </button>
          </div>
          <small>
            {state.action || company.workshop.title}
            {state.captionsOnly && ' · Captions only'}
          </small>
          <button
            type="button"
            className="cast-replay"
            onClick={() => (state.work ? company.pause() : void company.workTogether())}
          >
            {state.work ? 'Stop scene' : 'Replay handoff'}
          </button>
        </section>
        <aside className="cast-line" aria-label="Live dialogue" aria-live="polite">
          {!state.work && state.phase === 'Paused' ? (
            <p>Scene stopped.</p>
          ) : !line || state.work === 'walk' ? (
            <p>Meeting at {episode.place}</p>
          ) : (
            <>
              <b>{line.name}</b>
              <p>{line.text}</p>
            </>
          )}
        </aside>
      </>
    )
  }
  const guestCues = company.guestCues
  const objective = company.objective
  const guestPanel = away && !folded && !state.work && (
    <div className="cast-guest">
      <strong>
        {guest.name} · {guest.role}
      </strong>
      <p>
        {outcome ||
          (state.progress.guest === 'asked'
            ? encounter.question
            : 'Say “' + guest.name + '” in chat or visit the ' + encounter.object.toLowerCase() + '.')}
      </p>
      {!!guestCues.length && (
        <div className="cast-choices">
          {guestCues.map((cue) => (
            <button
              key={cue.id}
              disabled={state.phase === 'Thinking' || (cue.id === 'meet-guest' && state.action === cue.label)}
              onClick={cue.run}
            >
              {cue.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
  const questionInPanel =
    !state.daily &&
    compact &&
    !folded &&
    away &&
    state.progress.guest === 'asked' &&
    state.lines.at(-1)?.text === encounter.question
  const paused = state.phase === 'Paused' || state.phase === 'Retry'
  return (
    <>
      <section
        className={'cast-bar' + (directing || state.daily ? ' cast-open' : '')}
        data-work-phase={state.work ?? 'idle'}
        aria-label="Live cast controls"
      >
        <div className="cast-row">
          <strong>{state.work ? cast.people[1].name + ' & ' + guest.name : names}</strong>
          <button
            aria-label={paused ? 'Resume improvising' : 'Pause improvising'}
            onClick={() => (paused ? void company.act('continue') : company.pause())}
          >
            {paused ? <Play size={17} /> : <Pause size={17} />}
          </button>
          <button
            aria-label="Cast memory"
            aria-expanded={history}
            onClick={() => {
              if (!state.meeting) company.daily(false)
              direct(false)
              fold(false)
              setHistory(!history)
            }}
          >
            {history ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
          <button aria-label="Leave live scene" title="Leave live scene" onClick={leave}>
            <X size={18} />
          </button>
        </div>
        <small>
          {source} · {state.phase}
          {state.work &&
            ' · ' +
              {
                walk: 'Meeting at the ' + company.workshop.furniture,
                open: 'Opening the ' + company.workshop.door,
                lift: 'Lifting the ' + company.workshop.object,
                pass: 'Passing the ' + company.workshop.object,
                pair: 'Checking it together',
                place: 'Setting it down',
                close: 'Closing the ' + company.workshop.door,
                return: 'Heading back'
              }[state.work]}
          {state.captionsOnly && ' · Captions only'}
          {state.action ? ' · ' + state.action : ''}
        </small>
        {!history && (
          <div className={'cast-tools-row' + (!directing && !state.daily ? ' cast-tools-three' : '')}>
            {!directing && (
              <button
                type="button"
                aria-expanded={state.daily}
                aria-label={state.daily ? 'Back to story' : 'Daily life'}
                className="cast-daily"
                data-offer={company.invitation !== undefined && !state.daily ? 'yes' : undefined}
                onClick={() => {
                  company.daily(!state.daily)
                  fold(false)
                }}
              >
                {state.daily ? 'Back to story' : 'Daily life'}
              </button>
            )}
            <button
              aria-expanded={directing}
              aria-keyshortcuts="Shift+D"
              title="Director (Shift+D)"
              onClick={() => {
                company.daily(false)
                direct(!directing)
                fold(false)
              }}
            >
              {directing ? 'Back to story' : 'Director'}
            </button>
            {!directing && !state.daily && (
              <button aria-expanded={!folded} onClick={() => fold(!folded)}>
                {folded ? 'Show story' : 'Collapse'}
              </button>
            )}
          </div>
        )}
        {directing && <Rehearsal xr={xr} company={company} state={state} cast={cast} />}
        {state.daily && !history && !directing && <DailyLife key={state.life.period} state={state} company={company} />}
        {!state.daily && !history && !directing && !folded && (
          <div className={'cast-chapter' + (away ? ' cast-away' : '')} hidden={questionInPanel}>
            <button
              type="button"
              className="cast-exchange"
              data-exchange=""
              onClick={() => (state.work ? company.pause() : void company.workTogether())}
            >
              <span>{state.work ? 'Stop scene' : away ? 'Watch the handoff' : 'Watch at ' + episode.place}</span>
              <b>{company.workshop.title}</b>
            </button>
            <div className="cast-title">
              <b>{episode.title}</b>
              <span>
                {step} / {journeyLength}
              </span>
            </div>
            <progress max={journeyLength} value={step} aria-label="Story progress" />
            {route && (
              <span>
                {route} · {company.location.label}
              </span>
            )}
            {step === 6 && discovery && <p>{discovery}</p>}
            {narrative && <p>{narrative}</p>}
            {homeFork && (
              <p>
                <b>{returnStory.question}</b>
              </p>
            )}
            {promise && step < journeyLength && (
              <p>
                {promise.label} · {step === 7 ? promise.reply : returnStory.question}
              </p>
            )}
            {travel ? (
              <button onClick={() => company.travel(!away)}>
                {away ? 'Return to the start' : 'Travel to ' + episode.place}
              </button>
            ) : choices ? (
              <div className="cast-choices">
                {choices.map((label, i) => (
                  <button key={label} disabled={state.phase === 'Thinking'} onClick={() => company.pursue(i as 0 | 1)}>
                    {label}
                  </button>
                ))}
              </div>
            ) : step === journeyLength ? (
              <button onClick={() => company.pursue()}>Try the other path</button>
            ) : (
              objective && (
                <button disabled={state.phase === 'Thinking'} onClick={() => company.pursue()}>
                  {objective}
                </button>
              )
            )}
            <Invitation company={company} state={state} />
            {!away && step < 3 && (
              <button
                className="cast-detour"
                disabled={state.phase === 'Thinking'}
                onClick={() => company.travel(true)}
              >
                Meet {guest.name} · {episode.place}
              </button>
            )}
            {!compact && guestPanel}
          </div>
        )}
        {state.watching && <button onClick={() => void company.act('join')}>Join conversation</button>}
        {history && (
          <div className="cast-history">
            <p>{activeCast.people.map((p) => p.name + ' · ' + p.role).join(' / ')}</p>
            {notes.map(
              (note, i) =>
                note && (
                  <p key={i}>
                    <b>{activeCast.people[i].name} remembers</b> {note}
                  </p>
                )
            )}
            {!state.meeting && (away || state.progress.guest !== undefined) && (
              <p>
                <b>
                  {guest.name} · {guest.role}
                </b>{' '}
                {outcome || guest.personality}
              </p>
            )}
            {!state.meeting && state.guestNote && (
              <p>
                <b>{guest.name} remembers</b> {state.guestNote}
              </p>
            )}
            {state.lines.map((l, i) => (
              <p key={i}>
                <b>{l.name}</b> {l.text}
              </p>
            ))}
            {state.meeting ? (
              <button type="button" onClick={() => setHistory(false)}>
                Back to gathering
              </button>
            ) : (
              <>
                <label>
                  <input type="checkbox" checked={state.automatic} onChange={() => company.auto()} /> Keep improvising
                  between questions
                </label>
                <button
                  onClick={() => {
                    company.travel(!away)
                    setHistory(false)
                  }}
                >
                  {away ? 'Return to the start' : 'Explore ' + episode.place}
                </button>
              </>
            )}
            {!state.meeting && state.past.latest && (
              <>
                <strong>What changed</strong>
                {Object.entries(company.rememberedDecisions).map(([kind, text]) => (
                  <p key={kind}>{text}</p>
                ))}
                <button
                  disabled={state.phase === 'Thinking'}
                  onClick={() => {
                    setHistory(false)
                    void company.act('visitor', 'What did we decide last time?')
                  }}
                >
                  Ask about last time
                </button>
              </>
            )}
            <p>
              Notes and dialogue stay in this tab. This device keeps your decisions, projects, relationships and
              finished installations. Forget clears this scene and both of its shared visit histories. Say “Remember
              that…” to leave a note.
            </p>
            <button
              disabled={
                !state.visits.some((v) => v.log.step) &&
                !state.life.plans?.rounds &&
                !state.life.plans?.suggestion &&
                !state.life.deferred &&
                !state.life.helped &&
                !state.life.news.length &&
                !state.past.latest &&
                !state.remembered &&
                !state.lines.length &&
                !step &&
                !away
              }
              onClick={() => company.forget()}
            >
              <Trash2 size={15} /> Forget this scene
            </button>
          </div>
        )}
      </section>
      {!history && !directing && (
        <aside className="cast-line" aria-label="Live dialogue" aria-live="polite" aria-atomic="true">
          {state.work === 'walk' ? (
            <p>
              {cast.people[1].name} and {guest.name} are meeting at the {company.workshop.furniture}.
            </p>
          ) : questionInPanel && !paused && state.phase !== 'Thinking' ? null : state.phase === 'Retry' ? (
            <p>
              {state.limited
                ? 'Give the cast a minute before resuming.'
                : 'Couldn’t finish that exchange. Press play to try again.'}
            </p>
          ) : paused ? (
            <p>Paused. Say something or press play to continue.</p>
          ) : state.phase === 'Thinking' ? (
            <p>
              {state.warming
                ? 'Preparing voices…'
                : state.lines.at(-1)?.name === 'You'
                  ? state.lines.at(-1)?.text
                  : names + ' are thinking…'}
            </p>
          ) : (
            <>
              <b>{state.lines.at(-1)?.name}</b>
              <p>{state.lines.at(-1)?.text}</p>
            </>
          )}
          {!state.daily && compact && guestPanel}
        </aside>
      )}
    </>
  )
}

import { useEffect, useState } from 'react'
import { browserReady } from './inference'
import { ChevronDown, ChevronUp, Pause, Play, Sparkles, Trash2, X } from 'lucide-react'
import type { Cast } from '@ci-avatar/core'
import type { Display, Ensemble } from './ensemble'
import { Rehearsal } from './Rehearsal'
import './cast.css'

export function CastPanel({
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
  xr?: import('@react-three/xr').XRStore | null
  cast: Cast
  source?: string
  loading: boolean
  company?: Ensemble
  state?: Display
  start: (watching: boolean) => void
  leave: () => void
  room: boolean
}) {
  const [intro, setIntro] = useState(false)
  const [directing, direct] = useState(false)
  const [folded, fold] = useState(false)
  const [history, setHistory] = useState(false)
  const [supported, setSupported] = useState<boolean>()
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
        direct(false)
        setHistory(false)
      }
      if (e.key.toLowerCase() === 'd' && e.shiftKey) {
        e.preventDefault()
        direct((v) => !v)
        setHistory(false)
        fold(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [company])
  const names = cast.people.map((p) => p.name).join(' & ')
  if (!company || !state)
    return (
      <div className={'cast-invite' + (room ? ' cast-room' : '')}>
        <button className="cast-pill" aria-expanded={intro} onClick={() => setIntro(!intro)}>
          <Sparkles size={16} aria-hidden /> Live cast
        </button>
        {intro && (
          <section className="cast-intro" aria-label="Live cast">
            <strong>{names}</strong>
            <p>{cast.plot}</p>
            {source === 'Browser AI' && supported === undefined ? (
              <p role="status">Checking browser support…</p>
            ) : source && (source !== 'Browser AI' || supported) ? (
              <>
                {source === 'Online cast' ? (
                  <>
                    <p>
                      Joining or watching sends this scene’s dialogue, notes and actions to Cloudflare Workers AI.
                      Replies may be inaccurate.
                    </p>
                    <p>
                      Voices play on this device after a one-time download of about 70 MB. Your tab keeps six exchanges
                      and a note per person. Clear them with Forget.
                    </p>
                  </>
                ) : (
                  <p>
                    {source} generates both roles. Replies can be wrong. This tab keeps six exchanges and one note per
                    person for this scene. Clear them with Forget.
                  </p>
                )}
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
              <p role="status">
                {loading
                  ? 'Loading the on-device model…'
                  : 'Live dialogue needs a local model. In Settings, choose On-device (WebLLM) and restart, or open the local voice studio. The regular scene is still available.'}
              </p>
            )}
          </section>
        )}
      </div>
    )

  const { episode, route, narrative, fork, travel, assignment, plans, discovery } = company.story
  const { step, away } = state.progress
  const objective = company.objective
  const paused = state.phase === 'Paused' || state.phase === 'Retry'
  return (
    <>
      <section className={'cast-bar' + (directing ? ' cast-open' : '')} aria-label="Live cast controls">
        <div className="cast-row">
          <strong>{names}</strong>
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
          {state.captionsOnly && ' · Captions only'}
          {state.action ? ' · ' + state.action : ''}
        </small>
        {!history && (
          <div className="cast-tools-row">
            <button
              aria-expanded={directing}
              aria-keyshortcuts="Shift+D"
              title="Director (Shift+D)"
              onClick={() => {
                direct(!directing)
                fold(false)
              }}
            >
              {directing ? 'Back to story' : 'Director'}
            </button>
            {!directing && (
              <button aria-expanded={!folded} onClick={() => fold(!folded)}>
                {folded ? 'Show story' : 'Collapse'}
              </button>
            )}
          </div>
        )}
        {directing && <Rehearsal xr={xr} company={company} state={state} cast={cast} />}
        {!history && !directing && !folded && (
          <div className="cast-chapter">
            <div className="cast-title">
              <b>{episode.title}</b>
              <span>{step} / 6</span>
            </div>
            <progress max={6} value={step} aria-label="Story progress" />
            {route && (
              <span>
                {route} · {company.location.label}
              </span>
            )}
            {step === 6 && discovery && <p>{discovery}</p>}
            {narrative && <p>{narrative}</p>}
            {travel ? (
              <button onClick={() => company.travel(!away)}>
                {away ? 'Return to the start' : 'Travel to ' + episode.place}
              </button>
            ) : fork || assignment ? (
              <div className="cast-choices">
                {(assignment ? plans : episode.routes.map(([label]) => label)).map((label, i) => (
                  <button key={label} disabled={state.phase === 'Thinking'} onClick={() => company.pursue(i as 0 | 1)}>
                    {label}
                  </button>
                ))}
              </div>
            ) : step === 6 ? (
              <button onClick={() => company.pursue()}>Try the other path</button>
            ) : (
              objective && (
                <button disabled={state.phase === 'Thinking'} onClick={() => company.pursue()}>
                  {objective}
                </button>
              )
            )}
          </div>
        )}
        {state.watching && <button onClick={() => void company.act('join')}>Join conversation</button>}
        {history && (
          <div className="cast-history">
            <p>{cast.people.map((p) => p.name + ' · ' + p.role).join(' / ')}</p>
            {state.notes.map(
              (note, i) =>
                note && (
                  <p key={i}>
                    <b>{cast.people[i].name} remembers</b> {note}
                  </p>
                )
            )}
            {state.lines.map((l, i) => (
              <p key={i}>
                <b>{l.name}</b> {l.text}
              </p>
            ))}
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
            <p>Memory stays in this tab, separately for each scene. Say “Remember that…” to leave a note.</p>
            <button
              disabled={!state.remembered && !state.lines.length && !step && !away}
              onClick={() => company.forget()}
            >
              <Trash2 size={15} /> Forget this scene
            </button>
          </div>
        )}
      </section>
      {!history && !directing && (
        <aside className="cast-line" aria-label="Live dialogue" aria-live="polite" aria-atomic="true">
          {state.phase === 'Retry' ? (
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
        </aside>
      )}
    </>
  )
}

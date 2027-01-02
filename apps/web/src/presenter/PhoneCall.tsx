import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  AudioLines,
  LoaderCircle,
  Mic,
  PhoneOff,
  RotateCcw,
  ShieldCheck,
  LayoutGrid,
  Square,
  X,
} from 'lucide-react'
import { endPhoneVisit, PresenterSession, type CallActor, type State } from './session'
import { CallPicker, Portrait } from './CallPicker'
import { callFeatures, cast, names, preset, preview, type Profile } from './callProfiles'
import './phone.css'

const rapidTapMs = 110
const initial: State = { phase: 'Connecting', error: '', caption: '', idle: false, video: false }

export function PhoneCall() {
  const [profile, setProfile] = useState<Profile>(() => {
    const params = new URLSearchParams(location.search)
    const actor = cast.find((key) => key === params.get('presenter')) ?? 'jane'
    if (params.get('renderer') === 'flash' && callFeatures().flash?.includes(actor)) {
      return { actor, prefs: { flash: true } }
    }
    return preset(actor)
  })
  const [connection, setConnection] = useState({ key: 0, tapped: -Infinity, settle: false })
  const [picker, setPicker] = useState(false)
  const { actor, prefs } = profile
  const name = prefs.displayName ?? names[actor]
  const custom = !!(prefs.photo || profile.id)
  const canvas = useRef<HTMLCanvasElement>(null)
  const session = useRef<PresenterSession<CallActor> | undefined>(undefined)
  const [state, setState] = useState(initial)
  const [text, setText] = useState('')
  const [ended, setEnded] = useState(false)

  // This lifetime spans preset switches, including the wait before a new
  // socket starts. A hangup or page exit revokes it even during that wait.
  useEffect(() => endPhoneVisit, [])
  const endCall = useCallback(() => {
    endPhoneVisit()
    session.current?.close()
    setEnded(true)
  }, [])

  function choose(next: Profile, presetTap = false) {
    // The first selection is immediate. Coalesce only rapid taps replacing
    // an unfinished preset. The poster and selection always change together.
    const tapped = presetTap ? performance.now() : -Infinity
    const unfinished = state.phase === 'Connecting' || (state.phase === 'Ready' && !state.idle)
    const settle = presetTap && !ended && unfinished && tapped - connection.tapped < rapidTapMs
    session.current?.park()
    // Profiles and the Mara preset share an actor. Give every connection its
    // own canvas so even a late decode cannot draw into the next call.
    setConnection((previous) => ({ key: previous.key + 1, tapped, settle }))
    setPicker(false)
    setEnded(false)
    setText('')
    setState(initial)
    setProfile(next)
    // Only the public preset enters history. Personal settings are
    // reselected in the picker, including after a full page reload.
    const route = '/call?presenter=' + next.actor
    const timing = new URLSearchParams(location.search).get('timing') === '1'
    history.replaceState(null, '', route + (next.prefs.flash ? '&renderer=flash' : '') + (timing ? '&timing=1' : ''))
  }

  useEffect(() => {
    document.title = prefs.photo || prefs.displayName ? 'Companion call' : names[actor] + ' · Companion call'
    if (ended) return
    const target = canvas.current!
    let stopped = false
    let pending: number | undefined
    const stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(pending)
      session.current?.close()
      session.current = undefined
    }
    const end = () => {
      stop()
      if (prefs.photo) setPicker(false)
      endCall()
    }
    const hide = () => {
      if (document.hidden) end()
    }
    const connect = () => {
      if (stopped || canvas.current !== target) return
      if (document.hidden) return end()
      const update = (next: State) => {
        if (!stopped && canvas.current === target) setState(next)
      }
      try {
        session.current = new PresenterSession(actor, target, update, undefined, false, prefs)
      } catch {
        endPhoneVisit()
        update({ ...initial, phase: 'Offline', error: 'Check your browser’s audio settings and reconnect.' })
      }
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', end)
    if (connection.settle) pending = window.setTimeout(connect, rapidTapMs)
    else connect()
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', end)
      stop()
    }
  }, [actor, prefs, connection, ended, endCall])

  const { phase, idle, handsFree, caption, error } = state
  const ready = phase === 'Ready'
  const offline = phase === 'Offline' || ended
  // Retain the selection for an explicit reconnect, but unmount every
  // private image, including the last decoded frame and picker thumbnail.
  const redact = offline && !!prefs.photo
  const replying = phase === 'Thinking' || phase === 'Speaking'
  const preparingFace = prefs.photo && !idle && !offline && (ready || phase === 'Listening' || replying)
  const instructions = {
    Connecting: 'Connecting to your host…',
    Ready: 'Ask one question or start a hands-free call.',
    'Opening mic': 'Waiting for microphone access…',
    Listening: handsFree ? 'Pause to send. Speak again to interrupt.' : 'Tap Send when you finish speaking.',
    Thinking: 'Listening back…',
    Speaking: name + ' is speaking…',
    Offline: 'Call disconnected.',
  }
  return (
    <main className="phone-call" data-phase={ended ? 'Offline' : phase}>
      <header>
        <img src="/assets/ci-logo-white-banner.svg" alt="Companion Intelligence" />
        <span>
          <ShieldCheck size={16} /> Private host
        </span>
        {!offline && (
          <button type="button" aria-label="End call" onClick={endCall}>
            <PhoneOff size={18} />
          </button>
        )}
      </header>
      <nav aria-label="Presenters" className="pc-grid">
        {cast.map((id) => (
          <button
            key={id}
            aria-current={actor === id && !custom ? 'true' : undefined}
            onClick={() => {
              if (actor !== id || custom) choose(preset(id), true)
              else if (offline) choose(profile)
            }}
          >
            <Portrait profile={preset(id)} />
            {names[id]}
          </button>
        ))}
        <button
          className="pc-edit"
          aria-current={custom || undefined}
          aria-haspopup="dialog"
          aria-label="All avatars and settings"
          onClick={() => {
            if (!ready && !offline) endCall()
            setPicker(true)
          }}
        >
          {custom && !redact ? (
            <Portrait profile={profile} />
          ) : (
            <span className="pc-thumb">
              <LayoutGrid size={19} />
            </span>
          )}
          All
        </button>
      </nav>
      {picker && <CallPicker current={profile} choose={choose} cancel={() => setPicker(false)} />}
      <div className="pc-picture" data-pocket={actor === 'mara'} data-live={idle && !redact}>
        {/* Keep the same five small images mounted, even with a no-store gateway.
            A private photo, on the other hand, disappears with its connection. */}
        {cast.map((key) => {
          const image = preview(preset(key))
          return image && <img key={key} src={image} hidden={actor !== key || !!prefs.photo} alt="" />
        })}
        {!redact && prefs.photo && <img key={'photo-' + connection.key} src={preview(profile)} alt="" />}
        {!redact && (
          <canvas key={connection.key} ref={canvas} aria-label={name + ' portrait'} width={448} height={448} />
        )}
        <strong>{redact ? 'Private guest' : name}</strong>
        {!offline && (prefs.flash || state.replyMs !== undefined) && (
          <small className="pc-engine">
            {prefs.flash &&
              (state.engine === 'pocket' ? 'Pocket backup' : state.engine === 'flash' ? 'FlashHead' : 'FlashHead…')}
            {state.replyMs !== undefined && (
              <>{prefs.flash && ' · '}Reply {state.replyMs} ms</>
            )}
          </small>
        )}
        {preparingFace && (
          <small className="pc-preparing" aria-live="polite">
            <LoaderCircle className="pc-spinner" size={14} aria-hidden="true" />
            You can talk while the face loads.
          </small>
        )}
        <span role="status">
          {!idle && !offline && !preparingFace && (
            <LoaderCircle className="pc-spinner" size={14} aria-label="Loading portrait" />
          )}
          {handsFree && !offline && <Mic size={16} />}
          {ended ? 'Disconnected' : phase}
        </span>
      </div>
      <p aria-live="polite" className="pc-line">
        {ended ? 'Call ended.' : error || (!redact && caption) || instructions[phase]}
      </p>
      <div className="pc-buttons">
        {offline ? (
          <button className="pc-primary" onClick={() => choose(profile)}>
            <RotateCcw />
            Reconnect
          </button>
        ) : replying ? (
          <button className="pc-primary" onClick={() => session.current?.interrupt()}>
            <Square />
            {handsFree ? 'Stop hands free' : 'Stop reply'}
          </button>
        ) : phase === 'Opening mic' || phase === 'Listening' ? (
          <>
            <button onClick={() => session.current?.discard()}>
              <X />
              {handsFree ? 'Stop hands free' : 'Discard'}
            </button>
            {!handsFree && (
              <button
                className="pc-primary"
                disabled={phase !== 'Listening'}
                onClick={() => session.current?.sendMic()}
              >
                <ArrowUp />
                Send
              </button>
            )}
          </>
        ) : (
          <>
            <button
              className="pc-primary"
              disabled={!ready}
              onClick={() => void session.current?.listen(true)}
            >
              <AudioLines />
              Hands free
            </button>
            <button disabled={!ready} onClick={() => void session.current?.listen()}>
              <Mic />
              Ask once
            </button>
          </>
        )}
      </div>
      {!offline && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!ready || !text.trim()) return
            session.current?.ask(text)
            setText('')
            event.currentTarget.querySelector('input')?.blur()
          }}
        >
          <input
            maxLength={500}
            aria-label={'Message ' + name}
            placeholder={'Message ' + name + '…'}
            enterKeyHint="send"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button disabled={!ready || !text.trim()} aria-label="Send message">
            <ArrowUp size={21} />
          </button>
        </form>
      )}
      <footer>
        Hands free lets your host draft during pauses. Speak to discard a draft. Calls end after 3 idle
        minutes.
        {actor === 'mara' && (
          <>
            {' '}
            <a href="/credits/pocket-notices.txt">Pocket Avatar by Steve Darlow</a>
          </>
        )}
      </footer>
    </main>
  )
}

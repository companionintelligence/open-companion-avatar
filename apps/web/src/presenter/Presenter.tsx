import { useEffect, useRef, useState, Suspense, lazy } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, ArrowUp, Mic, Square, X, Columns2, ScanFace } from 'lucide-react'
import { PresenterSession, presenterRoute, type Phase } from './session'
import { actors, actorName } from './turn'
import './presenter.css'

const PresenterRoom = lazy(() => import('./PresenterRoom'))

const title = (id: string) => id[0].toUpperCase() + id.slice(1)
const voices = { john: 'George', jane: 'Heart', jack: 'Michael', sasha: 'Emma' }

function fadeToPortrait(live: HTMLCanvasElement | null, layer: HTMLCanvasElement | null) {
  if (!live || !layer || !layer.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    return
  // Dissolve the final displayed image into the neutral portrait. Keep this
  // layer separate from the live canvas and never advance its speech clock.
  try {
    layer.width = live.width
    layer.height = live.height
    layer.getContext('2d')?.drawImage(live, 0, 0)
    layer.animate([{ opacity: 1 }, { opacity: 0 }], 100)
  } catch {
    // Returning to idle should also work when the transition is unavailable.
  }
}

export function Presenter({ actor }: { actor: string }) {
  const id = actorName(actor)
  const source = 'orb:' + id
  const route = presenterRoute()
  const worker = document.head.querySelector('meta[name="avatar-recognition"][content="private-worker"]')
  const live = useRef<HTMLCanvasElement>(null)
  const portrait = useRef<HTMLCanvasElement>(null)
  const ending = useRef<HTMLCanvasElement>(null)
  const [session, setSession] = useState<PresenterSession>()
  const [compare, setCompare] = useState(false)
  const [{ phase, caption, error, video, idle }, setState] = useState({
    phase: 'Connecting' as Phase,
    caption: '',
    video: false,
    idle: false,
    error: '',
  })
  useEffect(() => {
    let stream: PresenterSession
    let showingLive = false
    try {
      stream = new PresenterSession(
        id,
        live.current!,
        (next) => {
          if (showingLive && !next.video && next.phase === 'Ready' && next.idle)
            fadeToPortrait(live.current, ending.current)
          showingLive = next.video
          // Commit the opening canvas before the audio thread gets a start time.
          if (next.phase === 'Thinking' && next.video) flushSync(() => setState(next))
          else setState(next)
        },
        portrait.current!,
      )
    } catch {
      setState({
        phase: 'Offline',
        caption: '',
        error: 'Audio is unavailable. Check your browser settings.',
        video: false,
        idle: false,
      })
      return
    }
    setSession(stream)
    const hide = () => {
      if (document.hidden) stream.discard()
    }
    const leave = () => stream.close()
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [id])
  // Give the socket, AudioContext and the first tap a clear main thread.
  // Once joined, keep the room mounted through all subsequent turns.
  const [room, setRoom] = useState<PresenterSession>()
  const connected = phase !== 'Connecting' && phase !== 'Offline'
  useEffect(() => {
    if (!session || !connected) return
    const timer = window.setTimeout(() => setRoom(session), 550)
    return () => window.clearTimeout(timer)
  }, [session, connected])
  const listening = phase === 'Listening'
  const cancellable = listening || phase === 'Opening mic'
  const interrupt = phase === 'Speaking' || phase === 'Thinking'
  const ready = phase === 'Ready'
  const name = title(id)
  const resting = idle && connected && phase !== 'Speaking' && !video
  return (
    <main
      className="presenter"
      data-phase={phase}
      data-renderer={video ? 'both' : 'gaussian'}
      data-idle={resting}
    >
      <header>
        <a aria-label="Back to Avatar" href="/">
          <ArrowLeft size={21} />
          <img src="/assets/ci-logo-white-banner.svg" alt="Companion Intelligence" />
        </a>
        <nav aria-label="Presenters">
          {actors.map((key) => (
            <a key={key} aria-current={key === id ? 'page' : undefined} href={'/?presenter=' + key}>
              {title(key)}
            </a>
          ))}
        </nav>
        <button aria-pressed={compare} onClick={() => setCompare(!compare)}>
          <Columns2 size={18} /> Compare
        </button>
      </header>
      <div className={'pr-views' + (compare ? ' pr-split' : '')}>
        <div className="pr-local" data-visible={(!video && !resting) || compare}>
          {session && room === session && (
            <Suspense fallback={null}>
              <PresenterRoom source={source} session={session} />
            </Suspense>
          )}
          <span>Gaussian · Local</span>
        </div>
        <div className="pr-video" data-visible={video || resting || compare}>
          <canvas ref={live} hidden={!video} aria-label="FlashHead video" />
          <canvas
            ref={portrait}
            className="pr-portrait"
            hidden={!resting && !video}
            aria-hidden={!resting}
            aria-label="FlashHead idle portrait"
          />
          <canvas ref={ending} className="pr-ending" hidden={!resting} aria-hidden="true" />
          {resting && <span>FlashHead · Idle portrait</span>}
          {!video && !resting && compare && (
            <div className="pr-standby">
              <ScanFace size={44} strokeWidth={1.4} />
              <strong>FlashHead</strong>
              <p>
                {phase === 'Speaking'
                  ? 'This reply is playing locally.'
                  : 'Live video joins when a reply is ready.'}
              </p>
            </div>
          )}
          {video && <span>FlashHead · Live</span>}
        </div>
      </div>
      <footer>
        <div className="pr-caption">
          <small>
            <i aria-hidden /> {name} · {voices[id]} voice <b> / </b> {phase}
          </small>
          <div role="status" aria-live="polite">
            {error ||
              caption ||
              (listening ? 'Listening…' : 'Ask ' + name + ' about Companion Intelligence.')}
          </div>
        </div>
        <div className="pr-controls">
          {cancellable && (
            <button onClick={() => session?.discard()}>
              <X size={18} /> Discard
            </button>
          )}
          {interrupt || phase === 'Offline' ? (
            <button
              onClick={() => {
                session?.close()
                location.reload()
              }}
            >
              <Square size={16} />
              {interrupt ? 'Stop and reset' : 'Reconnect'}
            </button>
          ) : (
            <button
              className="pr-mic"
              disabled={!ready && !listening}
              onClick={() => (listening ? session?.sendMic() : void session?.listen())}
            >
              {listening ? <ArrowUp size={20} /> : <Mic size={20} />}{' '}
              {listening ? 'Send question' : ready ? 'Ask a question' : phase}
            </button>
          )}
        </div>
        <p>
          AI presenter · Your microphone opens only when you ask. Unsent recordings expire after 19 seconds.{' '}
          {worker
            ? 'Send shares your recording with your private speech server.'
            : 'Send shares your recording with the local speech service.'}{' '}
          {route === 'dedicated' ? 'The dedicated worker' : 'The Hub'} receives text and the video renderer
          receives the AI voice.
        </p>
      </footer>
    </main>
  )
}

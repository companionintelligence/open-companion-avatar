import { useEffect, useRef, useState, Suspense, lazy } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, ArrowUp, Mic, Square, X, Columns2, ScanFace } from 'lucide-react'
import { PresenterSession, presenterRoute, type Phase, type State } from './session'
import { actors, actorName } from './turn'
import './presenter.css'

const loadRoom = () => import('./PresenterRoom')
const PresenterRoom = lazy(loadRoom)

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
  const halo = Boolean(document.head.querySelector('meta[name="avatar-strix-halo"][content="sasha"]'))
  const id = actorName(halo ? 'sasha' : actor)
  const neural = halo && Boolean(document.head.querySelector('meta[name="avatar-neural"][content="rocm"]'))
  const voiceFirst = (halo && !neural) || new URLSearchParams(location.search).get('latency') === 'voice'
  const source = 'orb:' + id
  const route = presenterRoute()
  const worker = document.head.querySelector('meta[name="avatar-recognition"][content="private-worker"]')
  const live = useRef<HTMLCanvasElement>(null)
  const portrait = useRef<HTMLCanvasElement>(null)
  const ending = useRef<HTMLCanvasElement>(null)
  const [session, setSession] = useState<PresenterSession>()
  const [compare, setCompare] = useState(neural)
  const [moving, setMoving] = useState<PresenterSession>()
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(motion.matches)
    motion.addEventListener('change', change)
    return () => motion.removeEventListener('change', change)
  }, [])
  const [{ phase, caption, error, video, idle, handsFree }, setState] = useState<State>({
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
        voiceFirst,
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
    // Fetch the room while the private voice socket negotiates. Leave
    // WebGL initialization behind the existing Ready and mic gates.
    if (halo) void loadRoom().catch(() => {})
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
  }, [id, voiceFirst, halo])
  // Let Ready paint and mic setup finish before mounting the heavy Three scene.
  // The private Halo profile starts the room sooner after its voice handshake.
  // Once joined, keep the room mounted through all subsequent turns.
  const [room, setRoom] = useState<PresenterSession>()
  const connected = phase !== 'Connecting' && phase !== 'Offline'
  const canMount = connected && (!halo || phase !== 'Opening mic')
  useEffect(() => {
    if (!session || room === session || !canMount) return
    const timer = window.setTimeout(() => setRoom(session), halo ? 175 : 550)
    return () => window.clearTimeout(timer)
  }, [session, room, canMount, halo])
  const listening = phase === 'Listening'
  const cancellable = listening || phase === 'Opening mic'
  const interrupt = phase === 'Speaking' || phase === 'Thinking'
  const ready = phase === 'Ready'
  const name = title(id)
  const atRest = idle && connected && phase !== 'Speaking' && !video
  const resting = atRest && (reduced || compare || !moving || moving !== session)
  const auto = Boolean(handsFree)
  return (
    <main
      className="presenter"
      data-neural={neural || undefined}
      data-phase={phase}
      data-priority={voiceFirst ? 'voice' : 'picture'}
      data-renderer={video ? 'both' : 'gaussian'}
      data-idle={atRest}
      data-hands-free={auto}
    >
      <header>
        <a aria-label="Back to Avatar" href="/">
          <ArrowLeft size={21} />
          <img src="/assets/ci-logo-white-banner.svg" alt="Companion Intelligence" />
        </a>
        {halo ? (
          <>
            <div className="pr-halo">Strix Halo <span>Qwen4 · Kokoro</span></div>
            {neural && (
              <button aria-pressed={compare} onClick={() => setCompare(!compare)}>
                <Columns2 size={18} /> Compare
              </button>
            )}
          </>
        ) : (
          <>
            <nav aria-label="Presenters">
              {actors.map((key) => (
                <a key={key} aria-current={key === id ? 'page' : undefined} href={'/?presenter=' + key + (voiceFirst ? '&latency=voice' : '')}>
                  {title(key)}
                </a>
              ))}
            </nav>
            <button aria-pressed={compare} onClick={() => setCompare(!compare)}>
              <Columns2 size={18} /> Compare
            </button>
          </>
        )}
      </header>
      <div className={'pr-views' + (compare ? ' pr-split' : '')}>
        <div className="pr-local" data-visible={(!video && !resting) || compare}>
          {session && room === session && (
            <Suspense fallback={null}>
              <PresenterRoom source={source} session={session} onReady={setMoving} />
            </Suspense>
          )}
          <span>{halo && !neural ? 'Sasha · AI presenter' : 'Gaussian · Local'}</span>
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
          {video && <span>{neural ? 'FlashHead Lite · ROCm' : 'FlashHead · Live'}</span>}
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
              (listening
                ? auto
                  ? 'Listening… Pause to send.'
                  : 'Listening…'
                : 'Ask ' + name + ' about Companion Intelligence.')}
          </div>
        </div>
        <div className="pr-controls">
          {auto && (
            <button onClick={() => session?.discard()}>
              <Mic size={17} /> Mic off
            </button>
          )}
          {!auto && cancellable && (
            <button onClick={() => session?.discard()}>
              <X size={18} /> Discard
            </button>
          )}
          {ready && !auto && (
            <button aria-describedby="pr-permission" onClick={() => void session?.listen(true)}>
              <Mic size={16} /> Hands free
            </button>
          )}
          {phase === 'Offline' ? (
            <button onClick={() => location.reload()}>Reconnect</button>
          ) : interrupt ? (
            <>
              <button onClick={() => session?.interrupt()}>
                <Square size={15} /> Stop reply
              </button>
              {!auto && (
                <button
                  className="pr-mic"
                  onClick={() => {
                    session?.interrupt()
                    void session?.listen()
                  }}
                >
                  <Mic size={17} /> Interrupt and ask
                </button>
              )}
            </>
          ) : (
            !auto && (
              <button
                className="pr-mic"
                disabled={!ready && !listening}
                onClick={() => (listening ? session?.sendMic() : void session?.listen())}
              >
                {listening ? <ArrowUp size={20} /> : <Mic size={20} />}{' '}
                {listening ? 'Send question' : ready ? 'Ask a question' : phase}
              </button>
            )
          )}
        </div>
        <p id="pr-permission">
          AI presenter ·{' '}
          {auto
            ? 'Mic on. Hands free sends speech automatically and listens during replies. Use headphones.'
            : 'Ask to record and send manually. Hands free keeps the mic open and sends speech automatically, including during replies.'}{' '}
          Unsent recordings expire after 19 seconds.{' '}
          {worker ? 'Audio goes to your private speech server.' : 'Audio goes to the local speech service.'}{' '}
          {neural
            ? 'Qwen4, speech and FlashHead Lite run on the Strix Halo. The local avatar can speak while video loads.'
            : halo
              ? 'Speech and Qwen4 run on the Strix Halo. Your browser animates Sasha.'
              : (route === 'dedicated' ? 'The dedicated worker' : 'The Hub') +
                ' receives text and the video renderer receives the AI voice.'}
        </p>
      </footer>
    </main>
  )
}

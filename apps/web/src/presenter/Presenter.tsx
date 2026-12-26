import { useEffect, useRef, useState, Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { ArrowLeft, ArrowUp, Mic, Square, X, Columns2, ScanFace } from 'lucide-react'
import { DatacenterDiorama, MachineRoomLight } from '@ci-avatar/core'
import { neuralBodyFor } from '@ci-avatar/core/components/duet'
import { Actor } from '../duet/Stage'
import { PresenterSession, type Phase } from './session'
import { actors, actorName } from './turn'
import './presenter.css'

const title = (id: string) => id[0].toUpperCase() + id.slice(1)
const voices = { john: 'George', jane: 'Heart', jack: 'Michael', sasha: 'Emma' }

export function Presenter({ actor }: { actor: string }) {
  const id = actorName(actor)
  const source = 'orb:' + id
  const female = neuralBodyFor(source)!.includes('Female_')
  const live = useRef<HTMLCanvasElement>(null)
  const [session, setSession] = useState<PresenterSession>()
  const [compare, setCompare] = useState(false)
  const [{ phase, caption, error, video }, setState] = useState({
    phase: 'Connecting' as Phase,
    caption: '',
    video: false,
    error: '',
  })
  useEffect(() => {
    useGLTF.preload(neuralBodyFor(source)!, false)
    useGLTF.preload(
      '/assets/animations/rocketbox/rocketbox-anims-' + (female ? 'female' : 'male') + '.glb',
      false,
    )
    useGLTF.preload('/assets/environments/machine-room-02.small.glb', false)
    let stream: PresenterSession
    try {
      stream = new PresenterSession(id, live.current!, setState)
    } catch {
      setState({
        phase: 'Offline',
        caption: '',
        error: 'Audio is unavailable. Check your browser settings.',
        video: false,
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
  }, [id, female, source])
  const listening = phase === 'Listening'
  const cancellable = listening || phase === 'Opening mic'
  const interrupt = phase === 'Speaking' || phase === 'Thinking'
  const ready = phase === 'Ready'
  const name = title(id)
  return (
    <main className="presenter" data-phase={phase} data-renderer={video ? 'both' : 'gaussian'}>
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
        <div className="pr-local" data-visible={!video || compare}>
          {session && (
            <Canvas
              dpr={[1, 1.5]}
              camera={{
                position: [0, female ? 1.575 : 1.604, 2.4],
                rotation: [0, 0, 0],
                fov: 13,
                near: 0.1,
                far: 60,
              }}
              gl={{ antialias: true, alpha: false }}
            >
              <color attach="background" args={['#113d40']} />
              <MachineRoomLight castShadow={false} mapSize={512} figure={1} toon={false} />
              <Suspense fallback={null}>
                <DatacenterDiorama small />
              </Suspense>
              <Suspense fallback={null}>
                <Actor part={0} player={session} source={source} solo />
              </Suspense>
            </Canvas>
          )}
          <span>Gaussian · Local</span>
        </div>
        <div className="pr-video" data-visible={video || compare}>
          <canvas ref={live} hidden={!video} aria-label="FlashHead video" />
          {!video && compare && (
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
          AI presenter · Your microphone opens only when you ask. Unsent recordings expire after 19 seconds.
          Send shares your recording with the local speech service. The Hub receives text and the video
          renderer receives the AI voice.
        </p>
      </footer>
    </main>
  )
}

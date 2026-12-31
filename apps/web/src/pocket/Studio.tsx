import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Camera,
  CameraOff,
  FlipHorizontal2,
  MessageCircle,
  Mic,
  RotateCcw,
  Scan,
  Search,
  Square,
  X
} from 'lucide-react'
import '@fontsource/manrope/400.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
import type { OfflineSpeech } from '../../../../packages/core/src/services/memory/offlineSpeech'
import { Preview } from './camera'
import { PocketSession, people, picture, type Person } from './client'
import { canCapture, mirrored, packed, textOnly } from './policy'
import './studio.css'

type Job = 'portrait' | 'model' | 'talk' | 'speech' | 'mic' | 'listen'
type Entry = { q: string; a: string; frame: boolean }
export function Studio() {
  const [catalog, setCatalog] = useState<Person[]>([])
  const [person, select] = useState<Person>()
  const [query, filter] = useState('')
  const [message, status] = useState('')
  const [error, fail] = useState('')
  const [active, show] = useState(false)
  const [silent, quiet] = useState(false)
  const [local, enable] = useState(false)
  const [consent, agree] = useState(false)
  const [custom, personal] = useState(false)
  const [job, setJob] = useState<Job>()
  const [camera, on] = useState(false)
  const [waiting, wait] = useState(false)
  const [front, mirror] = useState(true)
  const [records, log] = useState<Entry[]>([])
  const [text, write] = useState('')
  const [mic, ready] = useState(false)
  const session = useRef<PocketSession | null>(null)
  const preview = useRef<Preview | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const chat = useRef<HTMLDivElement>(null)
  const cameraRequest = useRef(0)
  const operation = useRef<AbortController | null>(null)
  const loading = useRef(false)
  const microphone = useRef<OfflineSpeech | null>(null)
  const lifetime = useRef(new AbortController())

  function close() {
    agree(false)
    cameraRequest.current++
    wait(false)
    preview.current?.stop()
  }
  const stop = useCallback(() => {
    operation.current?.abort()
    operation.current = null
    session.current?.cancel()
    setJob(undefined)
    status('')
  }, [])
  const reset = useCallback(() => {
    stop()
    session.current?.dispose()
    session.current = null
    lifetime.current.abort()
    lifetime.current = new AbortController()
    microphone.current = null
    ready(false)
    host.current?.replaceChildren()
    enable(false)
    show(false)
    quiet(false)
    personal(false)
    agree(false)
    log([])
    write('')
    fail('')
  }, [stop])
  useEffect(() => {
    if (canCapture && video.current)
      preview.current = new Preview(video.current, (value) => {
        on(value)
        if (!value) agree(false)
      })
    void people()
      .then((all) => {
        setCatalog(all)
        select(all[0])
      })
      .catch(() => fail('Could not load the portrait list. Reload to try again.'))
    const hide = () => {
      if (document.hidden) {
        close()
        if (operation.current) {
          if (loading.current) reset()
          else stop()
        }
      }
    }
    const leave = () => {
      close()
      reset()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      leave()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
    }
  }, [reset, stop])
  useEffect(() => {
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight
  }, [records])

  async function open(selfie: boolean) {
    if (!canCapture) return
    const id = ++cameraRequest.current
    agree(false)
    fail('')
    wait(true)
    mirror(selfie)
    try {
      await preview.current!.start(selfie)
    } catch {
      if (id === cameraRequest.current)
        fail('Camera unavailable. Allow camera access on HTTPS or localhost, then try again.')
    } finally {
      if (id === cameraRequest.current) wait(false)
    }
  }
  async function run(kind: Job, action: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return
    const task = new AbortController()
    loading.current = kind === 'portrait' || kind === 'model' || kind === 'mic'
    operation.current = task
    setJob(kind)
    fail('')
    status('')
    try {
      await action(task.signal)
    } catch (e) {
      if (task.signal.aborted) return
      if (kind === 'portrait' || kind === 'model') {
        close()
        reset()
      }
      fail(
        e instanceof Error && e.message === 'webgpu'
          ? 'This device needs WebGPU with shader-f16 and browser storage. You can still browse portraits or return to Companion Avatar.'
          : kind === 'mic' || kind === 'listen'
            ? 'Speech input unavailable. Check microphone permission and try again, or type your question.'
            : kind === 'talk' || kind === 'speech'
              ? 'The reply stopped. Try a shorter question or reset the session.'
              : packed
                ? 'Could not open the bundled model. Check free storage and graphics memory, then reopen the app.'
                : 'Could not load the model. Check your connection, storage and graphics memory, then try again.'
      )
    } finally {
      if (operation.current === task) {
        operation.current = null
        setJob(undefined)
        status('')
      }
    }
  }
  function startText() {
    if (!person) return
    void run('model', async (signal) => {
      const s = (session.current = new PocketSession(status))
      await s.startText(person)
      signal.throwIfAborted()
      quiet(true)
      show(true)
      enable(true)
    })
  }
  function clearChat() {
    stop()
    session.current?.clear()
    close()
    log([])
    write('')
    fail('')
  }
  function load(photo = false) {
    if (textOnly || !person || !host.current || (photo && (!canCapture || !consent))) return
    void run('portrait', async (signal) => {
      let blob: Blob | undefined
      if (photo) {
        const canvas = preview.current!.capture(1280)
        close()
        blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(Error())), 'image/jpeg', 0.95))
        signal.throwIfAborted()
      }
      session.current?.dispose()
      enable(false)
      show(false)
      quiet(false)
      personal(false)
      log([])
      write('')
      agree(false)
      const stage = document.createElement('div')
      host.current!.replaceChildren(stage)
      const s = (session.current = new PocketSession(status))
      await s.start(stage, person, blob)
      signal.throwIfAborted()
      show(true)
      personal(photo)
    })
  }
  function ask(withFrame: boolean) {
    const q = text.trim() || (withFrame ? 'What do you see?' : '')
    if (!local || !q || (withFrame && (!camera || !canCapture))) return
    void run('talk', async (signal) => {
      const frame = withFrame ? preview.current!.capture(512) : undefined
      const history = records.slice(-7)
      write('')
      log([...history, { q, a: '', frame: false }])
      await session.current!.ask(q, frame, (a, used) => {
        if (!signal.aborted) log([...history, { q, a, frame: used }])
      })
    })
  }
  function dictate() {
    if (!canCapture) return
    if (!mic) {
      void run('mic', async (signal) => {
        const { loadOfflineSpeech } = await import('../../../../packages/core/src/services/memory/offlineSpeech')
        signal.throwIfAborted()
        const handle = await loadOfflineSpeech(lifetime.current.signal, (s) => {
          if (!signal.aborted) status(s)
        })
        if (!signal.aborted) {
          microphone.current = handle
          ready(true)
        }
      })
    } else
      void run('listen', async (signal) => {
        status('Listening for one question…')
        const phrase = await microphone.current!.listen(signal, { onProcessing: () => status('Transcribing…') })
        if (!signal.aborted) write(phrase)
      })
  }
  const matches = catalog.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
  const name = custom ? 'Your portrait' : person?.name
  const busy = !!job
  const source = packed
    ? 'bundled with this app'
    : mirrored
      ? 'from this site'
      : 'from Hugging Face and an inference runtime from jsDelivr'
  return (
    <main>
      <header>
        <a href="/">
          <ArrowLeft />
          Companion Avatar
        </a>
        <span className="tag">On this device</span>
      </header>
      <h1>Pocket portraits</h1>
      <div className={silent ? 'workspace silent' : 'workspace'}>
        <section className="portrait" aria-label="Portrait">
          {person && (!active || silent) && <img src={picture(person.id)} alt={person.name} />}
          <div className="host" ref={host} />
          {(!active || silent) && (
            <div className="card">
              <small>{silent ? 'Local text chat' : job === 'portrait' ? 'Preparing' : 'Portrait'}</small>
              <span className="name">{name}</span>
            </div>
          )}
          {canCapture && (
            <video
              aria-label="Camera preview"
              hidden={!camera}
              className={front ? 'mirror' : ''}
              playsInline
              muted
              autoPlay
              ref={video}
            />
          )}
        </section>
        <section className="panel" aria-label="Studio controls">
          <div className="row">
            <h2>{active ? name : textOnly ? 'Local text chat' : 'Choose how to start'}</h2>
            {local && (
              <button className="clear" disabled={!records.length && !text} onClick={clearChat}>
                <RotateCcw /> Clear chat
              </button>
            )}
            {(active || busy) && (
              <button
                className="icon"
                title="Reset session"
                aria-label="Reset session"
                onClick={() => {
                  close()
                  reset()
                }}
              >
                <X />
              </button>
            )}
          </div>
          {!active ? (
            <>
              <button className="primary" disabled={!person || busy} onClick={startText}>
                <MessageCircle /> Start text chat
              </button>
              <p className="fine">
                Type to {person?.name || 'your guide'} without loading animation or speech. Uses a 319 MB Liquid AI
                model {source}.
              </p>
              {!textOnly && (
                <>
                  <button disabled={!person || busy} onClick={() => load()}>
                    <AudioLines />
                    Load {person?.name}
                  </button>
                  <p className="fine">
                    Try a talking portrait with lip sync, then add chat.{' '}
                    {packed
                      ? 'Voice and animation files are bundled with this app.'
                      : 'The first load can download hundreds of MB ' +
                        (mirrored ? 'from this site.' : 'from Hugging Face and jsDelivr.')}
                  </p>
                </>
              )}
              <p className="fine">
                Requires WebGPU. Replies run on this device. Model files can stay in browser storage after reset.
              </p>
            </>
          ) : !local ? (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  void run('speech', async () => {
                    await session.current!.play('Welcome to the museum. Shall we explore the computer room together?')
                  })
                }
              >
                <AudioLines />
                Preview voice
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run('model', async (signal) => {
                    await session.current!.prepare()
                    signal.throwIfAborted()
                    enable(true)
                  })
                }
              >
                {canCapture ? 'Enable local chat & vision' : 'Enable local chat'}
              </button>
              <p className="fine">
                Uses a 319 MB{' '}
                <a href="https://huggingface.co/LiquidAI/LFM2.5-VL-450M" target="_blank" rel="noreferrer">
                  Liquid AI model
                </a>{' '}
                {source}. Check important answers.
              </p>
            </>
          ) : (
            <>
              <small>{silent ? 'Text replies' : 'Spoken replies'} · Local AI can make mistakes.</small>
              <div className="history" ref={chat} role="log" aria-label="Local conversation">
                {!records.length && <p>Ask a question, then follow up. Try “How did early computers store data?”</p>}
                {records.map(({ q, a, frame }, i) => (
                  <div key={i}>
                    <p>
                      <strong>You{frame ? ' + frame' : ''}</strong> {q}
                    </p>
                    <p>
                      <strong>{name}</strong> {a || (job === 'talk' ? '…' : 'Stopped')}
                    </p>
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  ask(false)
                }}
              >
                <input
                  aria-label="Message"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={400}
                  placeholder="Ask a question"
                  value={text}
                  onChange={(e) => write(e.target.value)}
                />
                <button className="icon primary" aria-label="Send text only" disabled={busy || !text.trim()}>
                  <ArrowUp />
                </button>
              </form>
              <small>
                The last four completed turns give context. Clear chat removes messages and context
                {canCapture ? ' and closes the camera' : ''}. Reset session also unloads the model.
              </small>
              {canCapture && (
                <>
                  <button disabled={busy} onClick={dictate}>
                    <Mic />
                    {mic ? 'Dictate one question' : 'Load dictation · 44 MB'}
                  </button>
                  {!mic && <small>English Whisper from Hugging Face. Tap again to use the mic.</small>}
                </>
              )}
            </>
          )}
          <div role="status">
            {message ||
              (job
                ? {
                    portrait: 'Preparing portrait…',
                    model: 'Loading model…',
                    talk: 'Replying…',
                    speech: 'Speaking…',
                    mic: 'Preparing speech input…',
                    listen: 'Listening…'
                  }[job]
                : '')}
          </div>
          {error && <p role="alert">{error}</p>}
          {busy && (
            <button
              onClick={() => {
                if (loading.current) {
                  close()
                  reset()
                } else stop()
              }}
            >
              <Square />
              Stop
            </button>
          )}
          {canCapture && (
            <>
              <div className="devices">
                {camera || waiting ? (
                  <>
                    <button onClick={close}>
                      <CameraOff />
                      {waiting ? 'Cancel camera' : 'Camera off'}
                    </button>
                    {camera && (
                      <button
                        title="Switch camera"
                        aria-label="Switch camera"
                        className="icon"
                        onClick={() => open(!front)}
                      >
                        <FlipHorizontal2 />
                      </button>
                    )}
                  </>
                ) : (
                  <button disabled={busy} onClick={() => open(true)}>
                    <Camera />
                    Camera on
                  </button>
                )}
                {camera && local && (
                  <button className="primary" disabled={busy} onClick={() => ask(true)}>
                    <Scan />
                    Ask with frame
                  </button>
                )}
              </div>
              <p className="fine">
                Preview only until you choose a frame. Text sends without a picture. Camera and microphone stay on this
                device.
              </p>
              {camera && (
                <details>
                  <summary>Make a portrait from this camera</summary>
                  <label>
                    <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} /> I’m in view or
                    have permission from the person shown.
                  </label>
                  <button disabled={!consent || busy || !person} onClick={() => load(true)}>
                    Capture &amp; load portrait
                  </button>
                  <small>
                    Face the camera in even light. Uses the selected voice. Replaces this chat without saving the photo.
                  </small>
                </details>
              )}
            </>
          )}
        </section>
      </div>
      <section className="collection" aria-label="Portrait collection">
        <div className="row">
          <h2>
            Cast <span>{matches.length}</span>
          </h2>
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label="Find a portrait"
              value={query}
              onChange={(e) => filter(e.target.value)}
              placeholder="Find a portrait"
            />
          </label>
        </div>
        <div className="strip">
          {matches.map((p) => (
            <button
              key={p.id}
              aria-pressed={!custom && p.id === person?.id}
              disabled={busy}
              onClick={() => {
                if (p.id === person?.id && !custom) return
                close()
                select(p)
                if (active && !custom && session.current) {
                  log([])
                  write('')
                  void run('portrait', async () => {
                    await session.current!.change(p)
                  })
                } else reset()
              }}
            >
              <img src={picture(p.id)} alt="" />
              {p.name}
            </button>
          ))}
          {!matches.length && catalog.length > 0 && <p>No matching portraits.</p>}
        </div>
      </section>
      <footer>
        Talking avatar by <a href="https://darlow.me">Steve Darlow</a> ·{' '}
        <a href="https://github.com/kerpopule/pocket-avatar">Pocket Avatar</a> · Fictional portraits and models{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> ·{' '}
        <a href="/pocket-sdk/THIRD_PARTY.md">Credits &amp; licenses</a>
      </footer>
    </main>
  )
}

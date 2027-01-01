import { Dictate } from './Dictate'
import {
  ArrowUp,
  Camera,
  Check,
  ChevronDown,
  CircleHelp,
  MessageCircle,
  Play,
  ScanFace,
  ShieldCheck,
  Square,
  Volume2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { characterFor } from '@ci-avatar/core'
import { CameraPanel } from './CameraPanel'
import { Gaussian } from './Gaussian'
import { visionFrame } from './camera'
import { advise, frontEnd, GAUSSIAN, MARA, PHOTO, type Advice, type Portrait } from './frontEnds'
import { HostPortraits } from './HostPortraits'
import { findHost, type Renderer } from './hosted'
import { CapabilityError, LocalChat, pocketSDK, type Face } from './pocket'
import { localVoices, playLine, type Speech } from './voice'
import './neural.css'

type Panel = 'Portraits' | 'Camera' | 'Local chat' | 'About' | null
const greeting = (portrait: Portrait) =>
  portrait === PHOTO
    ? 'Your portrait is ready. Give me a line to say.'
    : 'Hi, I’m ' + portrait.name + '. Give me a line to say, or show me something.'
const percent = (n: number) => Math.min(100, Math.round(n * 100)) + '%'

export function NeuralWindow() {
  const [portrait, setPortrait] = useState(GAUSSIAN[0])
  const [renderer, setRenderer] = useState<Renderer>()
  const [advice, setAdvice] = useState<Advice>()
  const [panel, setPanel] = useState<Panel>(null)
  const [chat, setChat] = useState(false)
  const [neuralVoice, setNeuralVoice] = useState(false)
  const [draft, setDraft] = useState('')
  const [line, setLine] = useState(greeting(GAUSSIAN[0]))
  const [speech, setSpeech] = useState<Speech | null>(null)
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [visualError, setVisualError] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const face = useRef<Face | undefined>(undefined)
  const brain = useRef<LocalChat | undefined>(undefined)
  const job = useRef<AbortController | undefined>(undefined)
  const silence = useRef<(() => void) | undefined>(undefined)
  const { id, name, head } = portrait
  const source = frontEnd(portrait.build)
  const failed = useCallback(() => setVisualError(true), [])

  const stop = useCallback(() => {
    job.current?.abort()
    job.current = undefined
    silence.current?.()
    silence.current = undefined
    setBusy('')
  }, [])
  const forget = useCallback(() => {
    stop()
    face.current?.destroy()
    face.current = undefined
    brain.current?.end()
    brain.current = undefined
    host.current?.replaceChildren()
  }, [stop])
  useEffect(() => {
    // Prime the asynchronous list without activating a microphone or speaker.
    localVoices()
    const hide = () => {
      if (!document.hidden) return
      setPanel(null)
      stop()
    }
    const leave = () => {
      forget()
      setPanel(null)
      setPortrait(GAUSSIAN[0])
      setRenderer(undefined)
      setChat(false)
      setLine(greeting(GAUSSIAN[0]))
      setDraft('')
      setNotice('')
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      forget()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
    }
  }, [forget, stop])
  useEffect(() => {
    if (panel) dialog.current?.showModal()
    else dialog.current?.close()
  }, [panel])

  function play(text: string, useVoice = neuralVoice) {
    stop()
    setNotice('')
    setPlaying(true)
    silence.current = playLine(face.current, text, head ?? id, useVoice, setSpeech, (problem) => {
      setPlaying(false)
      if (problem) setNotice(problem)
    })
  }

  async function perform(
    task: (signal: AbortSignal, status: (text: string) => void) => Promise<void>,
    fallback: string
  ) {
    stop()
    setPanel(null)
    setNotice('')
    const controller = new AbortController()
    job.current = controller
    const { signal } = controller
    const status = (text: string) => {
      if (job.current === controller) setBusy(text)
    }
    status('Preparing…')
    try {
      await task(signal, status)
    } catch (error) {
      if (!signal.aborted) setNotice(error instanceof CapabilityError ? error.message : fallback)
    } finally {
      if (controller === job.current) {
        job.current = undefined
        setBusy('')
      }
    }
  }

  function choose(next: Portrait, photo?: HTMLCanvasElement) {
    function select() {
      setPortrait(next)
      if (!next.build.startsWith('flashhead-')) setRenderer(undefined)
      setVisualError(false)
      setLine(greeting(next))
      setChat(false)
      setDraft('')
      setNotice('')
      setPanel(null)
    }
    const { open, problem } = frontEnd(next.build)
    if (!open) {
      forget()
      select()
      return
    }
    // Load into a detached host. Failed and superseded replacements must not
    // take the current presenter or its conversation away.
    void perform(async (signal, status) => {
      const target = document.createElement('div')
      target.className = 'nw-face'
      const avatar = await open(target, {
        portrait: next, photo, signal, status, animate: setSpeech, renderer: setRenderer
      })
      if (signal.aborted) return avatar.destroy()
      face.current?.destroy()
      brain.current?.end()
      brain.current = undefined
      face.current = avatar
      host.current!.replaceChildren(target)
      select()
    }, problem ?? 'This portrait couldn’t load. Try another one.')
  }

  function showPortraits() {
    open('Portraits')
    if (!advice) void advise().then(setAdvice)
  }

  async function connect(signal: AbortSignal) {
    setAdvice(await advise(await findHost(signal)))
  }

  function ask(question?: string, photo?: HTMLCanvasElement) {
    void perform(async (signal, status) => {
      if (!brain.current) {
        const sdk = await pocketSDK()
        signal.throwIfAborted()
        const about = characterFor('orb:' + (head ?? id))?.about
        const client = new LocalChat(sdk, name, about && 'You are ' + name + ', ' + about + '.')
        status('Starting local chat…')
        // End the shared worker synchronously on cancel. A late rejection from
        // this load must never terminate the next portrait's worker.
        const cancel = () => client.end()
        signal.addEventListener('abort', cancel, { once: true })
        try {
          await client.load((n) => status('Loading local AI · ' + percent(n)), signal)
        } catch (error) {
          if (!signal.aborted) client.end()
          throw error
        } finally {
          signal.removeEventListener('abort', cancel)
        }
        brain.current = client
      }
      setChat(true)
      if (!question) {
        setLine('Local chat is ready. What’s on your mind?')
        return
      }
      status(photo ? 'Looking at your photo…' : 'Thinking…')
      const answer = await brain.current.reply(question, signal, photo && (await visionFrame(photo)))
      signal.throwIfAborted()
      setLine(answer)
      if (!photo) setDraft('')
      play(answer)
    }, 'Local AI couldn’t start or finish. Check the vision files, free some memory and retry.')
  }

  function open(next: Panel) {
    stop()
    setPanel(next)
  }

  return (
    <main className="nw" aria-label="Neural window">
      <header>
        <img src="/icons/avatar-icon.svg" alt="" />
        <h1>Companion</h1>
        <span>
          <ShieldCheck />
          {renderer === 'Gaussian · offline' ? 'On device' : source.where}
        </span>
        <button aria-label="About this window" onClick={() => open('About')}>
          <CircleHelp />
        </button>
      </header>
      <section className="nw-stage" aria-label={portrait === PHOTO ? name : name + ' portrait'}>
        {head && !visualError && <Gaussian name={head} speech={speech} thinking={!!busy} onError={failed} />}
        {visualError && <p role="alert">This portrait needs WebGL 2. Try another portrait or reload.</p>}
        <div ref={host} hidden={!source.open} className="nw-pocket" />
      </section>
      <div className="nw-controls">
        <button onClick={showPortraits} aria-haspopup="dialog">
          <span>
            <strong>{name}</strong>
            <small>{renderer ?? source.label}</small>
          </span>
          <ChevronDown />
        </button>
        <button onClick={() => open('Camera')} aria-haspopup="dialog">
          <Camera />
          Camera
        </button>
      </div>
      <section className="nw-bottom" aria-label="Conversation">
        <div className="nw-line">
          <div role="status">
            <p>{busy || line}</p>
            {notice && <small>{notice}</small>}
          </div>
          {busy || playing ? (
            <button aria-label="Stop" onClick={stop}>
              <Square fill="currentColor" />
            </button>
          ) : (
            <button aria-label="Play line" onClick={() => play(line)}>
              <Play fill="currentColor" />
            </button>
          )}
        </div>
        {!source.open && !neuralVoice && notice.startsWith('Caption only') && (
          <button
            className="nw-voice"
            onClick={() => {
              setNeuralVoice(true)
              play(line, true)
            }}
          >
            <Volume2 />
            Play with neural voice · 70 MB
          </button>
        )}
        <div className="nw-switch">
          <button
            aria-pressed={!chat}
            onClick={() => {
              stop()
              setChat(false)
            }}
          >
            <Volume2 />
            Read aloud
          </button>
          <button
            aria-pressed={chat}
            onClick={() => {
              if (brain.current) {
                stop()
                setChat(true)
              } else open('Local chat')
            }}
          >
            <MessageCircle />
            Local chat
          </button>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const text = draft.trim()
            if (busy || !text) return
            if (chat) ask(text)
            else {
              setLine(text)
              setDraft('')
              play(text)
            }
          }}
        >
          <input
            type="text"
            maxLength={360}
            autoComplete="off"
            spellCheck={false}
            value={draft}
            placeholder={chat ? 'Ask a question…' : 'Write a line to say…'}
            aria-label={chat ? 'Message' : 'Line to say'}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Dictate pause={stop} write={(words) => setDraft((before) => (before + ' ' + words).trim().slice(0, 360))} />
          <button
            className="nw-primary"
            disabled={!!busy || !draft.trim()}
            aria-label={chat ? 'Send message' : 'Speak line'}
          >
            <ArrowUp />
          </button>
        </form>
      </section>
      <dialog ref={dialog} aria-labelledby="nw-title" onCancel={() => setPanel(null)} className="nw-sheet">
        <header>
          <h2 id="nw-title">{panel}</h2>
          <button aria-label="Close" onClick={() => setPanel(null)}>
            <X />
          </button>
        </header>
        {panel === 'Portraits' && (
          <>
            <p>Gaussian · WebGL 2</p>
            <div className="nw-heads">
              {GAUSSIAN.map((next) => (
                <button key={next.id} aria-pressed={next === portrait} onClick={() => choose(next)}>
                  {next === portrait && <Check />}
                  {next.name}
                </button>
              ))}
            </div>
            <label>
              <input type="checkbox" checked={neuralVoice} onChange={(e) => setNeuralVoice(e.target.checked)} />
              Use neural voices · 70 MB on first play
            </label>
            <hr />
            <p>Pocket Avatar · WebGPU</p>
            <button disabled={advice?.pocket?.verdict === 'no'} onClick={() => choose(MARA)}>
              <ScanFace />
              Load Mara
            </button>
            <small>
              {advice?.pocket?.verdict === 'no'
                ? advice.pocket.notes.join(' ')
                : 'About 100 MB for the face and 33 MB for speech.'}
            </small>
            <button onClick={() => open('Camera')}>
              <Camera />
              Make a portrait
            </button>
            <small>Switching portraits clears this chat.</small>
            <hr />
            <HostPortraits advice={advice} connect={connect} choose={choose} />
          </>
        )}
        {panel === 'Camera' && (
          <CameraPanel
            canChat={!!brain.current}
            finish={(mode, photo, question) => {
              if (mode === 'portrait') choose(PHOTO, photo)
              else ask(question, photo)
            }}
          />
        )}
        {panel === 'Local chat' && (
          <>
            <p>
              Ask {name} a question on this device. The last four text exchanges stay in this window until
              you change portraits or leave.
            </p>
            <p>
              Liquid AI’s LFM2.5-VL runs in WebGPU and needs about 2 GB of free memory. Your browser caches the model.
              Answers can be wrong.{' '}
              <a href="/pocket/files/makers/brain/LFM2.5-VL-450M-ONNX/LICENSE" target="_blank" rel="noopener noreferrer">
                Model terms
              </a>
            </p>
            <button className="nw-primary" onClick={() => ask()}>
              Load local AI · 320 MB
            </button>
          </>
        )}
        {panel === 'About' && (
          <>
            <p>
              Read aloud uses an installed English voice or Pocket Avatar. In Portraits you can enable local Phonon
              voices for the Gaussian cast.
            </p>
            <p>
              Camera opens a preview. Only a photo you choose goes to the local model. Dictation asks separately for
              microphone access.
            </p>
            <p>
              Portraits use gsplat-talkinghead and{' '}
              <a href="https://github.com/kerpopule/pocket-avatar" rel="noopener noreferrer" target="_blank">
                Pocket Avatar by Steve Darlow
              </a>
              . Local AI can make mistakes.{' '}
              <a href="/credits/pocket-notices.txt" target="_blank" rel="noopener noreferrer">
                Credits and licenses
              </a>
            </p>
            {brain.current && (
              <button
                onClick={() => {
                  brain.current?.end()
                  brain.current = undefined
                  setChat(false)
                  setLine(greeting(portrait))
                  setDraft('')
                  setNotice('')
                  setPanel(null)
                }}
              >
                Clear chat and unload AI
              </button>
            )}
            <a href="/">Open Companion Avatar</a>
          </>
        )}
      </dialog>
    </main>
  )
}

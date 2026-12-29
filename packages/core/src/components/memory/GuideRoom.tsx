import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp, Mic, RotateCw, Square, Volume2 } from 'lucide-react'
import { type Action, type DialogueState, type Plans, readPlans } from '../../services/memory/guideChannel'
import { type Guide, type Turn, replyToGuide } from '../../services/memory/guideDialogue'
import { openGuideLanguage, type GuideLanguage } from '../../services/memory/guideLanguage'
import { roomLabel, usesUploadTimes, uploadNotice } from '../../services/memory/spatialVisits'
import type { VisitSelection } from '../../services/memory/visitSelection'
import { GuideScene } from './GuideScene'
import { VisitStage } from './VisitStage'
import { useGuideSpeech } from './useGuideSpeech'
import './guideRoom.css'

const names = { oscar: 'Oscar', june: 'June', iris: 'Iris' }
const empty: DialogueState = { version: 0, turns: [] }

type Append = Extract<Action, { action: 'append' }>

function confirms(state: DialogueState, { turn, version }: Append) {
  return (
    state.version > version &&
    state.turns.some(
      (t) =>
        t.id === turn.id &&
        t.guide === turn.guide &&
        t.record === turn.record &&
        t.objectId === turn.objectId &&
        t.question === turn.question &&
        t.answer === turn.answer
    )
  )
}

function localChange(s: DialogueState, action: Action): DialogueState {
  if (action.action === 'read') return s
  if (action.action === 'plans') return { ...s, plans: action.plans ?? undefined }
  return {
    ...s,
    turns: action.action === 'clear' ? [] : [...s.turns, action.turn].slice(-24)
  }
}

export default function GuideRoom({
  selection,
  initial = 'oscar',
  back
}: {
  selection: VisitSelection
  initial?: Guide
  back?: () => void
}) {
  const { pair, dialogue, focus } = selection
  const [guide, setGuide] = useState<Guide>(dialogue?.guide ?? initial)
  const [state, setState] = useState<DialogueState>(empty)
  const [loading, setLoading] = useState(!!dialogue)
  const [writing, setWriting] = useState(false)
  const [failure, setFailure] = useState<'read' | 'save' | null>(null)
  const error =
    failure === 'save'
      ? 'Save not confirmed. Refresh to check the latest conversation before resending.'
      : failure === 'read'
        ? 'Could not sync. Refresh the conversation to try again.'
        : ''
  const [draft, setDraft] = useState('')
  const [audio, setAudio] = useState(false)
  const [setup, setSetup] = useState(false)
  const [modelStatus, setModelStatus] = useState('')
  const [interpreting, setInterpreting] = useState(false)
  const model = useRef<{ job: AbortController; language?: GuideLanguage } | undefined>(undefined)
  const [chosen, setChosen] = useState<{
    objectId: string
    record: 'a' | 'b'
  }>()
  const [proposed, setProposed] = useState<{
    change: 'clear' | 'remove' | Plans
    version: number
  }>()
  // An old confirmation must never apply to a newer conversation on another device.
  const confirm = proposed?.version === state.version ? proposed.change : undefined
  const setConfirm = (change?: 'clear' | 'remove' | Plans) =>
    setProposed(change ? { change, version: state.version } : undefined)
  const [fileError, setFileError] = useState(false)
  const alive = useRef(false)
  const pending = useRef(false)
  const reading = useRef(false)
  const lost = useRef<Append | undefined>(undefined)
  const epoch = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const latest = state.turns.at(-1)
  const record = chosen?.record ?? latest?.record ?? focus?.record ?? 'a'
  const point = chosen?.objectId ?? latest?.objectId ?? focus?.objectId
  const visit = record === 'a' ? pair.before : pair.after
  const marks = visit.objects.filter((o) => o.confirmed && visit.aligned && o.positionM).slice(0, 128)
  const uploads = usesUploadTimes(pair)
  const available = () => alive.current && selection.current()
  const voice = useGuideSpeech({ current: available, submit: send })
  const stopVoice = voice.stop
  useEffect(() => {
    if (error) stopVoice()
  }, [error, stopVoice])

  async function toggleLanguage() {
    if (model.current) {
      model.current.job.abort()
      model.current = undefined
      setModelStatus('')
      return
    }
    if (!available()) return
    const job = new AbortController()
    model.current = { job }
    setModelStatus('Loading on this device…')
    try {
      const language = await openGuideLanguage({
        consent: true,
        signal: job.signal
      })
      if (!job.signal.aborted && available()) {
        model.current = { job, language }
        setModelStatus('On-device interpretation is ready.')
      }
    } catch {
      if (!job.signal.aborted && alive.current) {
        model.current = undefined
        setModelStatus('Model unavailable. You can still ask about the visits.')
      }
    }
  }

  const refresh = useCallback(
    async (manual = false) => {
      if (!dialogue || !alive.current || pending.current || reading.current || !selection.current()) return
      const ticket = epoch.current
      reading.current = true
      try {
        const result = await dialogue.request({ action: 'read' })
        if (alive.current && ticket === epoch.current && selection.current()) {
          setState((old) => (result.version > old.version ? result : old))
          setLoading(false)
          // A read may prove that Memory saved a turn whose response was lost.
          // Never replay the append, overwrite a new draft or restart voice.
          const attempted = lost.current
          const confirmed = attempted && confirms(result, attempted)
          if (confirmed) {
            setDraft((value) => (value === attempted.turn.question ? '' : value))
            setChosen(undefined)
          }
          if (confirmed || manual) lost.current = undefined
          setFailure((prior) => (manual || confirmed || prior === 'read' ? null : prior))
        }
      } catch {
        if (alive.current && ticket === epoch.current) setFailure((prior) => prior ?? 'read')
      } finally {
        reading.current = false
      }
    },
    [dialogue, selection]
  )

  useEffect(() => {
    epoch.current++
    alive.current = true
    const start = window.setTimeout(() => void refresh(), 0)
    const timer = dialogue ? window.setInterval(() => void refresh(), 15000) : undefined
    const again = () => void refresh()
    window.addEventListener('online', again)
    return () => {
      alive.current = false
      model.current?.job.abort()
      model.current = undefined
      window.clearTimeout(start)
      window.clearInterval(timer)
      window.removeEventListener('online', again)
    }
  }, [dialogue, refresh])
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [state])

  async function commit(action: Exclude<Action, { action: 'read' }>) {
    if (!available() || loading || pending.current || error) return
    epoch.current++
    pending.current = true
    setWriting(true)
    try {
      const result = dialogue ? await dialogue.request(action) : localChange(state, action)
      if (!available()) return
      if (
        dialogue &&
        (result.version <= state.version ||
          (action.action === 'append' && !confirms(result, action)) ||
          (action.action === 'clear' && result.turns.length))
      )
        throw new Error('Unconfirmed save')
      setState(result)
      setChosen(undefined)
      if (action.action === 'append' || action.action === 'clear') setDraft('')
      return true
    } catch {
      if (available()) {
        lost.current = action.action === 'append' ? action : undefined
        stopVoice()
        setFailure('save')
        void Promise.resolve().then(() => refresh())
      }
    } finally {
      pending.current = false
      if (alive.current) {
        setWriting(false)
        setConfirm(undefined)
      }
    }
  }

  async function send(prompt: string, signal?: AbortSignal): Promise<Turn | undefined> {
    const question = prompt.trim()
    if (!question || question.length > 500 || !available() || pending.current || error || loading || interpreting)
      return
    if (!signal) {
      voice.stop()
      if (audio) voice.prime()
    }
    // Direct address switches the speaker. A mention inside a question does not.
    const addressed = /^(?:(?:hey|hi|hello)[, ]+)?(oscar|june|iris)\b/i.exec(question)?.[1].toLowerCase()
    const speaker = addressed === 'oscar' || addressed === 'june' || addressed === 'iris' ? addressed : guide
    if (speaker !== guide) setGuide(speaker)
    setDraft(question)
    const args: Parameters<typeof replyToGuide> = [
      pair,
      speaker,
      question,
      state.turns,
      chosen ?? (!latest ? focus : undefined)
    ]
    const local = model.current
    let result
    if (local?.language) {
      setInterpreting(true)
      try {
        result = await local.language.reply(...args)
      } catch {
        result = replyToGuide(...args)
      } finally {
        if (alive.current) setInterpreting(false)
      }
      if (!available() || local.job.signal.aborted || signal?.aborted) return
    } else result = replyToGuide(...args)
    if (result.answer.length > 2000)
      result.answer = 'That answer is too long. Choose a single landmark and ask about it.'
    const turn: Turn = {
      id: crypto.randomUUID(),
      guide: speaker,
      question,
      ...result
    }
    if (!(await commit({ action: 'append', version: state.version, turn }))) return
    if (audio && !signal) void voice.speak(turn)
    return turn
  }

  const blocked = loading || writing || interpreting || !!error
  const plan = state.plans?.[record === 'a' ? 0 : 1]
  const status =
    error ||
    (loading
      ? 'Opening conversation…'
      : interpreting
        ? 'Checking the question on this device…'
        : writing
          ? 'Saving…'
          : !dialogue
            ? 'Only in this tab'
            : state.turns.length
              ? 'Saved in Memory'
              : 'Connected to Memory')
  const greeting = replyToGuide(pair, guide, 'Hello', [], focus).answer

  return (
    <section className="guide-room" aria-label="Talk in your room">
      <div className="talk-visual">
        <div className="talk-heading">
          <div>
            <small>ROOM VISITS</small>
            <h2>{roomLabel(visit)}</h2>
          </div>
          <div role="group" aria-label="Choose a record">
            {(['a', 'b'] as const).map((r) => (
              <button
                type="button"
                aria-pressed={record === r}
                key={r}
                disabled={writing || interpreting}
                onClick={() => {
                  voice.stop()
                  setChosen({ objectId: point ?? '', record: r })
                }}
              >
                Record {r.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="talk-stage" ref={stage}>
          <GuideScene
            guide={guide}
            speaking={!!voice.frame}
            speech={voice.frame?.speech}
            wordIndex={voice.frame?.word}
            rate={voice.frame?.rate}
            energy={voice.frame?.energy}
            position={voice.frame?.position}
            duration={voice.frame?.duration}
            listening={voice.listening}
            thinking={writing || interpreting}
          >
            <VisitStage visit={visit} plan={plan} focus={point} />
          </GuideScene>
        </div>
        {voice.live && (
          <div className="talk-live">
            <p role="status">
              {voice.listening && <Mic size={16} />} {voice.status}
            </p>
            <div className="talk-audio">
              <button type="button" onClick={voice.stop}>
                <Square size={14} /> Stop voice chat
              </button>
              {voice.reading && (
                <button type="button" onClick={() => void voice.interrupt()}>
                  <Mic size={16} /> Interrupt and listen
                </button>
              )}
            </div>
          </div>
        )}
        <div className="talk-choices" role="group" aria-label="Choose a guide">
          {(Object.keys(names) as Guide[]).map((g) => (
            <button
              key={g}
              type="button"
              disabled={writing || interpreting}
              aria-pressed={guide === g}
              onClick={() => {
                voice.stop()
                setGuide(g)
              }}
            >
              {names[g]}
            </button>
          ))}
        </div>
        <p>
          {uploads ? 'Uploaded ' : 'Recorded '}
          {new Date(visit.observedAt).toLocaleString()}. {uploads && uploadNotice}
        </p>
        <div className="talk-landmarks">
          {marks.map((m, i) => (
            <button
              type="button"
              key={m.objectId}
              disabled={writing || interpreting}
              aria-pressed={point === m.objectId}
              onClick={() => {
                voice.stop()
                setChosen({ objectId: m.objectId, record })
                input.current?.focus()
              }}
            >
              <b>{i + 1}</b> {m.label}
            </button>
          ))}
        </div>
        {state.plans && (
          <p>
            Wall heights are illustrative. Each scan has its own frame. Select View points to see the separately
            reviewed positions.
          </p>
        )}
      </div>
      <div className="talk-panel">
        <div className="talk-header">
          <h3>Talk with {names[guide]}</h3>
          {dialogue && (
            <button
              type="button"
              aria-label="Refresh conversation"
              disabled={writing || interpreting}
              onClick={() => void refresh(true)}
            >
              <RotateCw size={16} />
            </button>
          )}
        </div>
        <p role="status" className={error ? 'talk-error' : ''}>
          {status}
        </p>
        <div className="talk-log" role="log" ref={list} aria-label="Conversation">
          {!loading && !state.turns.length && <p>{greeting}</p>}
          {state.turns.map((t) => (
            <article key={t.id}>
              <p className="talk-user">{t.question}</p>
              <div>
                <strong>{names[t.guide]}</strong>
                <small> · Record {t.record.toUpperCase()}</small>
                <button
                  type="button"
                  aria-label={'Read ' + names[t.guide] + ' reply'}
                  disabled={writing || interpreting}
                  onClick={() => {
                    if (available()) {
                      setGuide(t.guide)
                      void voice.speak(t)
                    }
                  }}
                >
                  <Volume2 size={15} />
                </button>
              </div>
              <p>{t.answer}</p>
            </article>
          ))}
        </div>
        <div className="talk-quick">
          {['What moved?', 'What about the other record?', 'Where were we?'].map((q) => (
            <button type="button" key={q} disabled={blocked || !!draft || voice.dictating} onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(draft)
          }}
        >
          <input
            type="text"
            aria-label="Message your guide"
            placeholder={'Ask ' + names[guide] + ' about this room'}
            autoComplete="off"
            spellCheck={false}
            ref={input}
            value={draft}
            maxLength={500}
            disabled={writing || interpreting || voice.live || voice.dictating}
            onChange={(e) => setDraft(e.target.value)}
          />
          {voice.recognitionReady && !voice.live && (
            <button
              type="button"
              aria-label={voice.dictating ? 'Stop listening' : 'Dictate on this device'}
              disabled={!voice.dictating && (blocked || !!draft)}
              onClick={() =>
                voice.dictating
                  ? voice.stop()
                  : void voice.hear((text) => {
                      if (available()) setDraft(text)
                    })
              }
            >
              {voice.dictating ? <Square size={15} /> : <Mic size={18} />}
            </button>
          )}
          <button className="talk-send" type="submit" disabled={blocked || !draft.trim()} aria-label="Send message">
            <ArrowUp size={20} />
          </button>
        </form>
        <div className="talk-audio">
          {voice.live ? (
            <button type="button" onClick={voice.stop}>
              <Square size={14} /> End voice chat
            </button>
          ) : (
            <button type="button" aria-expanded={setup} onClick={() => setSetup(!setup)}>
              <Mic size={16} /> Voice chat
            </button>
          )}
          <label>
            <input
              type="checkbox"
              checked={audio}
              disabled={voice.live || writing || interpreting}
              onChange={(e) => {
                voice.stop()
                if (e.target.checked) voice.prime()
                setAudio(e.target.checked)
              }}
            />{' '}
            Speak replies on this device
          </label>
          {voice.reading && !voice.live && (
            <button type="button" onClick={voice.stop}>
              Stop speaking
            </button>
          )}
        </div>
        {!voice.live && voice.status && <p role="status">{voice.status}</p>}
        {setup && !voice.live && (
          <div className="talk-setup" role="group" aria-label="Set up voice chat">
            {!voice.recognitionReady && !voice.offersRecognition ? (
              <>
                <p>On-device speech recognition is unavailable. You can still type to your guide.</p>
                <button
                  type="button"
                  disabled={writing || interpreting}
                  onClick={() => {
                    setSetup(false)
                    input.current?.focus()
                  }}
                >
                  Type a question
                </button>
              </>
            ) : (
              <>
                <p>
                  After each reply the mic opens again.{' '}
                  {dialogue
                    ? 'Memory automatically saves each final transcript and reply.'
                    : 'Final transcripts and replies appear automatically in this tab.'}{' '}
                  Audio stays on this device. Speech recognition can make mistakes. To review before sending, use the mic
                  beside your message when available.
                </p>
                <p>Start with “June”, “Oscar” or “Iris” to switch guides. Say “stop listening” to end.</p>
                {!voice.recognitionReady && (
                  <p>
                    Local recognition is unavailable.{' '}
                    {voice.offersRecognition ? 'Download it below or type instead.' : 'You can type instead.'}
                  </p>
                )}
                {!voice.playbackReady && (
                  <p>
                    No local English voice. Install a device voice
                    {voice.offersVoices ? ' or choose downloadable voices below' : ''}.
                  </p>
                )}
                <button
                  type="button"
                  className="talk-send"
                  disabled={
                    blocked ||
                    !!draft ||
                    voice.dictating ||
                    !!voice.download ||
                    !voice.recognitionReady ||
                    !voice.playbackReady
                  }
                  onClick={() => {
                    void voice.start()
                    stage.current?.scrollIntoView?.({ block: 'center' })
                  }}
                >
                  <Mic size={16} /> Start voice chat
                </button>
              </>
            )}
            {voice.offersRecognition && (
              <div>
                {voice.download ? (
                  <p role="status">{voice.download}</p>
                ) : (
                  <p>
                    {voice.recognitionLoaded
                      ? 'On-device recognition ready.'
                      : 'Optional English recognition for browsers without a speech pack. About 65 MB from this site and Hugging Face on first use.'}
                  </p>
                )}
                <button
                  type="button"
                  disabled={voice.dictating}
                  onClick={voice.download || voice.recognitionLoaded ? voice.unload : () => void voice.load()}
                >
                  {voice.download
                    ? 'Cancel download'
                    : voice.recognitionLoaded
                      ? 'Unload speech recognition'
                      : 'Download speech recognition'}
                </button>
              </div>
            )}
            {voice.offersVoices && (
              <div>
                <p>
                  Optional voices download about 30 MB of tools from two public content networks and 63 MB per
                  guide from Hugging Face on first use. Downloads may repeat if your browser cannot store them.
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={voice.downloaded}
                    disabled={writing || interpreting}
                    onChange={(e) => voice.chooseVoice(e.target.checked)}
                  />{' '}
                  Use downloadable voices
                </label>
              </div>
            )}
          </div>
        )}
        <details>
          <summary>Conversation and scan privacy</summary>
          <p>
            {dialogue
              ? 'Memory keeps the last 24 exchanges for these two revisions. Reopen the same pair on another signed-in device and allow a saved conversation to continue.'
              : 'This conversation ends when you leave. Open these visits in Memory to enable saving.'}{' '}
            Dictation waits for Send. Voice chat sends each final transcript automatically and stops on silence or when
            this page is hidden. Speech recognition and playback run on this device.
          </p>
          <p>To keep a note in the conversation, start with “Remember that”. Notes are separate from scan evidence.</p>
          <p>
            Optional on-device interpretation helps with unfamiliar phrasing. It downloads several hundred MB of model
            files on first use and needs WebGPU. Replies still use the reviewed evidence.
          </p>
          <button type="button" onClick={() => void toggleLanguage()}>
            {model.current ? 'Turn off on-device interpretation' : 'Enable on-device interpretation'}
          </button>
          {modelStatus && <p role="status">{modelStatus}</p>}
          <label>
            Import floor plans for these records
            <input
              type="file"
              accept="application/json,.json"
              disabled={blocked}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                setFileError(false)
                setConfirm(undefined)
                try {
                  const plans = await readPlans(file, pair)
                  if (available()) setConfirm(plans)
                } catch {
                  if (available()) setFileError(true)
                }
              }}
            />
          </label>
          {fileError && <p role="alert">Choose a matching private pair of floor plans.</p>}
          {state.plans && (
            <button disabled={blocked} type="button" onClick={() => setConfirm('remove')}>
              Remove plans
            </button>
          )}
          <button type="button" disabled={blocked || !state.turns.length} onClick={() => setConfirm('clear')}>
            Clear conversation
          </button>
          {confirm && (
            <div role="group" aria-label="Confirm change">
              <p>
                {confirm === 'clear'
                  ? 'Remove these exchanges and notes? Plans and visit evidence remain.'
                  : confirm === 'remove'
                    ? 'Remove these plans? Messages and visits remain.'
                    : 'Replace both floor plans with this file?'}{' '}
                {dialogue ? 'This affects all your devices.' : 'This affects this tab.'}
              </p>
              <button
                type="button"
                disabled={blocked}
                onClick={() => {
                  voice.stop()
                  void commit(
                    confirm === 'clear'
                      ? { action: 'clear', version: state.version }
                      : {
                          action: 'plans',
                          version: state.version,
                          plans: confirm === 'remove' ? null : confirm
                        }
                  )
                }}
              >
                {confirm === 'clear'
                  ? dialogue
                    ? 'Clear for all devices'
                    : 'Clear this chat'
                  : confirm === 'remove'
                    ? 'Confirm removal'
                    : 'Use these plans'}
              </button>
              <button type="button" onClick={() => setConfirm(undefined)}>
                Cancel
              </button>
            </div>
          )}
        </details>
        {back && (
          <button
            type="button"
            onClick={() => {
              voice.stop()
              back()
            }}
          >
            Back to comparison
          </button>
        )}
      </div>
    </section>
  )
}

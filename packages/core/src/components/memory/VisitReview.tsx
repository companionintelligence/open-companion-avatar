import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Mic, Box, ExternalLink, Volume2 } from 'lucide-react'
import { useConversationOwner } from '../../services/account/useConversationOwner'
import { portalAccountSession } from '../../services/account/portalAccountSession'
import { CAST, characterFor, characterName, portraitOf } from '../../services/characters'
import { deviceVoice } from '../../services/tts/deviceVoice'
import {
  changeText,
  earlier,
  exploreLink,
  linkedVisits,
  openSpatialReader,
  readVisitFile,
  isUploadTime,
  uploadNotice,
  roomLabel,
  usesUploadTimes,
  spatialBase,
  visitSummary,
  type VisitSummary,
  type Visit,
  type SpatialReader,
  type Comparison
} from '../../services/memory/spatialVisits'
import { analyzeAlignment, type AlignedPoint } from '../../services/memory/visitAlignment'
import { answerVisitQuestion, visitPrompts } from '../../services/memory/visitQuestions'
import { receiveSelection, reviewOrigin, type VisitSelection } from '../../services/memory/visitSelection'
import { listenLocally, localQuestionSupported } from '../../services/memory/localQuestion'
import { AccountSettings } from '../control/AccountSettings'
import { AvatarState } from '../scene/avatar/avatarState'
import './visitReview.css'
import { guideFor } from '../../services/face/guideSpeech'

const GuideRoom = lazy(() => import('./GuideRoom'))

function when(visit: Pick<Visit, 'observedAt' | 'roomName'>) {
  return (isUploadTime(visit) ? 'Uploaded ' : '') + new Date(visit.observedAt).toLocaleString()
}

function choosePair(visits: VisitSummary[]) {
  const after = visits.find((b) => visits.some((a) => earlier(a, b)))
  const before = after && visits.find((a) => earlier(a, after))
  return {
    first: before?.visitId ?? '',
    last: after?.visitId ?? visits[0]?.visitId ?? ''
  }
}

function Sightings({ visits, objectId, fit }: { visits: Visit[]; objectId: string; fit?: AlignedPoint }) {
  return (
    <details>
      <summary>See evidence</summary>
      {fit?.b && (
        <p>
          Estimated positions in record A’s coordinates, in metres
          <br />A · {fit.a.map((n) => n.toFixed(2)).join(', ')}
          <br />B · {fit.b.map((n) => n.toFixed(2)).join(', ')}
        </p>
      )}
      {visits.map((v, index) => {
        const o = v.objects.find((item) => item.objectId === objectId)
        return (
          <p key={v.visitId}>
            <strong>
              {visits.some(isUploadTime) && (index === 0 ? 'Record A · ' : 'Record B · ')}
              {when(v)}
            </strong>{' '}
            · revision {v.revision}
            <br />
            {!o ? (
              'No recorded sighting.'
            ) : (
              <>
                {o.positionM && v.aligned
                  ? 'Room coordinates in metres · ' + o.positionM.map((n) => n.toFixed(2)).join(', ')
                  : 'No registered position.'}
                {o.accuracyM !== null && v.aligned && o.positionM ? ' ± ' + o.accuracyM.toFixed(2) + ' m' : ''}
                <br />
                {o.evidenceId ? (
                  <>
                    Evidence ID <code>{o.evidenceId}</code>
                  </>
                ) : (
                  'No linked evidence.'
                )}
              </>
            )}
          </p>
        )
      })}
    </details>
  )
}

function ReviewSession({
  avatar,
  signedIn,
  allowMic,
  fileMode = false,
  selection
}: {
  avatar: string
  signedIn: boolean
  allowMic: boolean
  fileMode?: boolean
  selection?: VisitSelection
}) {
  const [connection, setConnection] = useState<SpatialReader | null>(null)
  const [chat, setChat] = useState(false)
  const [visits, setVisits] = useState<VisitSummary[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [pair, setPair] = useState({ first: '', last: '' })
  const [answer, setAnswer] = useState<Comparison | null>(selection?.pair ?? null)
  // Fit once per authorized pair. A selected object narrows the answer, never the landmarks used for alignment.
  const alignment = useMemo(() => (answer ? analyzeAlignment(answer.before, answer.after) : undefined), [answer])
  const focus = selection?.focus
  const openingQuestion = focus ? 'Did the ' + focus.label + ' move?' : ''
  const [asked, setAsked] = useState(openingQuestion)
  const response = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // A mobile keyboard can leave the answer above the visible area.
    if (answer) response.current?.scrollIntoView?.({ block: 'nearest' })
  }, [answer, asked])
  const [question, setQuestion] = useState(openingQuestion)
  const [listening, setListening] = useState(false)
  const microphone = useRef<AbortController | null>(null)
  const [approval, setApproval] = useState<{
    reader: SpatialReader
    before: VisitSummary
    after: VisitSummary
  } | null>(null)
  const [generated, setGenerated] = useState<{
    pair: Comparison
    text: string
    sources: string[]
  } | null>(null)
  function localReply(pair: Comparison, prompt: string) {
    // A Memory selection identifies one observation even if two objects have the same name.
    const subject =
      focus && prompt === openingQuestion
        ? {
            ...pair,
            changes: pair.changes.filter((c) => c.objectId === focus.objectId)
          }
        : pair
    return answerVisitQuestion(subject, prompt, alignment)
  }
  const reply = answer && (generated?.pair === answer ? generated : localReply(answer, asked))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [speaking, setSpeaking] = useState(false)
  const session = useRef<AbortController | null>(null)
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)
  const [address, setAddress] = useState('')
  const [trusted, setTrusted] = useState('')
  const username = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const token = useRef<HTMLInputElement>(null)
  const name = characterName(avatar) ?? 'Your avatar'
  const portrait = portraitOf(avatar)
  const after = fileMode && answer ? visitSummary(answer.after) : visits.find((v) => v.visitId === pair.last)
  const before = fileMode && answer ? visitSummary(answer.before) : visits.find((v) => v.visitId === pair.first)

  const uploads = !!((before && isUploadTime(before)) || (after && isUploadTime(after)))
  const eligible = !fileMode && !uploads && connection?.canAsk === true
  // Consent belongs to this open reader and these exact picker entries, never to a typed URL.
  const useAI = eligible && approval?.reader === connection && approval.before === before && approval.after === after
  const stop = useCallback(() => {
    microphone.current?.abort()
    microphone.current = null
    setListening(false)
    if (utterance.current) {
      utterance.current = null
      window.speechSynthesis?.cancel()
    }
    setSpeaking(false)
  }, [])
  const clear = useCallback(() => {
    session.current?.abort()
    session.current = null
    if (token.current) token.current.value = ''
    if (password.current) password.current.value = ''
    if (username.current) username.current.value = ''
    setGenerated(null)
    setApproval(null)
    setAddress('')
    setAsked('')
    setQuestion('')
    setTrusted('')
    stop()
    setConnection(null)
    setVisits([])
    setAnswer(null)
    setChat(false)
    setPair({ first: '', last: '' })
    setCursor(null)
    setBusy(false)
    setError('')
  }, [stop])
  useConversationOwner(clear)
  useEffect(() => {
    // Drop private content on app handoff, bfcache, account change or closing the view.
    const hide = () => {
      if (document.hidden) clear()
    }
    window.addEventListener('pagehide', clear)
    window.addEventListener('hashchange', clear)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('hashchange', clear)
      document.removeEventListener('visibilitychange', hide)
      microphone.current?.abort()
      session.current?.abort()
      if (utterance.current) {
        utterance.current = null
        window.speechSynthesis?.cancel()
      }
    }
  }, [clear])
  const hasReview = !!connection || (fileMode && !!answer)
  useEffect(() => {
    if (!hasReview || selection) return
    const timeout = window.setTimeout(clear, 5 * 60 * 1000)
    return () => window.clearTimeout(timeout)
  }, [hasReview, clear, selection])

  async function loadFile(file: File) {
    clear()
    const owner = new AbortController()
    session.current = owner
    setBusy(true)
    try {
      const pair = await readVisitFile(file)
      if (!owner.signal.aborted) setAnswer(pair)
    } catch {
      if (!owner.signal.aborted)
        setError('Choose a private visit file from Scan with two dated visits to the same room, up to 1 MB.')
    } finally {
      if (!owner.signal.aborted) setBusy(false)
    }
  }

  function fail() {
    clear()
    setError('Could not verify the visits. Check your Memory address, version and access, then reconnect.')
  }
  async function load(more = false, signIn = false) {
    if (busy) return
    const owner = more ? session.current : new AbortController()
    if (!owner || owner.signal.aborted) return
    session.current = owner
    setApproval(null)
    setGenerated(null)
    setBusy(true)
    setError('')
    setAnswer(null)
    stop()
    try {
      setAsked('')
      setQuestion('')
      const linked = linkedVisits(window.location.hash)
      const direct =
        !signedIn && !more
          ? signIn
            ? {
                url: trusted,
                username: username.current!.value.trim(),
                password: password.current!.value
              }
            : { url: address.trim(), token: token.current!.value }
          : undefined
      if (token.current) token.current.value = ''
      if (password.current) password.current.value = ''
      if (username.current) username.current.value = ''
      const reader = more ? connection! : await openSpatialReader(owner.signal, direct)
      if (linked) {
        const result = await reader.linked(linked)
        if (owner.signal.aborted) return
        setConnection(reader)
        setVisits([visitSummary(result.after), visitSummary(result.before)])
        setPair({ first: linked.before, last: linked.after })
        setAnswer(result)
        return
      }
      const page = await reader.list(more && cursor ? cursor : undefined)
      if (owner.signal.aborted) return
      const merged = more ? [...visits, ...page.visits] : page.visits
      if (new Set(merged.map((v) => v.visitId)).size !== merged.length || (more && page.nextCursor === cursor))
        throw new Error()
      setConnection(reader)
      setVisits(merged)
      setCursor(page.nextCursor)
      if (!more || !before) setPair(choosePair(merged))
    } catch {
      if (!owner.signal.aborted) fail()
    } finally {
      if (!owner.signal.aborted) setBusy(false)
    }
  }
  function speak(text: string) {
    const synth = window.speechSynthesis
    // Filter before ranking. Never offer the device a network voice for a private visit.
    const voices = synth?.getVoices().filter((v) => v.localService && /^en(?:[-_]|$)/i.test(v.lang)) ?? []
    const cast = characterFor(avatar)?.voice
    const preferred = cast && deviceVoice(voices, cast.gender, cast.accent, cast.profile?.alternate)
    const voice = preferred ?? voices.find((v) => v.lang.replace('_', '-') === cast?.accent) ?? voices[0]
    if (!voice || !window.SpeechSynthesisUtterance) {
      setError('This device has no local English voice. You can read the comparison below.')
      return
    }
    const line = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang
    line.pitch = cast?.profile?.pitch ?? 1
    line.onend = line.onerror = () => {
      if (utterance.current === line) {
        utterance.current = null
        setSpeaking(false)
      }
    }
    utterance.current = line
    setSpeaking(true)
    try {
      synth.speak(line)
    } catch {
      utterance.current = null
      setSpeaking(false)
      setError('Read aloud is unavailable. The comparison is still here.')
    }
  }
  async function askByVoice() {
    if (busy || !before || !after || (selection && !selection.current())) return
    stop()
    setError('')
    const owner = new AbortController()
    microphone.current = owner
    setListening(true)
    try {
      const words = await listenLocally(owner.signal)
      if (!owner.signal.aborted) {
        setQuestion(words)
        await compare(true, words)
      }
    } catch {
      if (!owner.signal.aborted) setError('Could not hear a question with local speech. Please type it instead.')
    } finally {
      if (microphone.current === owner) {
        microphone.current = null
        setListening(false)
      }
    }
  }

  async function compare(readAloud: boolean, prompt = '') {
    const owner = session.current
    if (!before || !after || busy || (selection ? !selection.current() : !owner)) return
    if (fileMode && answer) {
      stop()
      setError('')
      setAsked(prompt)
      setQuestion(prompt)
      if (readAloud) speak(localReply(answer, prompt).text)
      return
    }
    if (!connection || !owner) return
    setError('')
    setBusy(true)
    setAnswer(null)
    stop()
    setGenerated(null)
    try {
      const result = await connection.compare(before, after)
      if (owner.signal.aborted) return
      let spoken = answerVisitQuestion(result, prompt).text
      // Memory v1 cannot validate an automatic fit or a distance with missing accuracy.
      if (useAI && !usesUploadTimes(result) && result.changes.every((change) => change.status !== 'unverified')) {
        const response = await connection.ask(result, prompt || 'What moved between these two visits?')
        if (owner.signal.aborted) return
        if (response) {
          setGenerated({ pair: result, ...response })
          spoken = response.text
        } else setError('Memory AI is unavailable. Showing the local comparison.')
      }
      setAnswer(result)
      setAsked(prompt)
      setQuestion(prompt)
      if (readAloud) speak(spoken)
    } catch {
      if (!owner.signal.aborted) fail()
    } finally {
      if (!owner.signal.aborted) setBusy(false)
    }
  }

  if (answer && fileMode && (chat || selection?.dialogue))
    return (
      <Suspense fallback={<p role="status">Opening the room…</p>}>
        <GuideRoom
          selection={
            selection ?? {
              pair: answer,
              current: () => !!session.current && !session.current.signal.aborted
            }
          }
          initial={guideFor(characterFor(avatar)?.id)}
          back={selection?.dialogue ? undefined : () => setChat(false)}
        />
      </Suspense>
    )
  return (
    <div className="visit-review">
      {answer && fileMode && (
        <button
          type="button"
          onClick={() => {
            stop()
            setChat(true)
          }}
        >
          Talk with the guides in this tab
        </button>
      )}
      {focus && (
        <p>
          Selected in Memory · Record {focus.record.toUpperCase()} · {focus.label}
        </p>
      )}
      <div className="visit-speaker" ref={response}>
        <div className="visit-guide">
          {portrait && <img src={portrait} alt="" width={76} height={92} />}
          <div className="visit-guide-prompt">
            <strong>{name}</strong>
            {answer && (
              <span className="visit-voice-mode">
                {listening
                  ? 'Listening'
                  : speaking
                    ? 'Reading aloud'
                    : generated?.pair === answer
                      ? 'Memory AI'
                      : 'Local comparison'}
              </span>
            )}
          </div>
        </div>
        <p aria-live="polite" aria-atomic="true">
          {reply ? reply.text : 'Choose two scans of the same room. I’ll check what changed and show you the evidence.'}
        </p>
        {answer && (
          <>
            <button
              className="visit-read"
              type="button"
              onClick={() => (speaking ? stop() : void compare(true, asked))}
            >
              {speaking ? (
                <span className="visit-wave" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                <Volume2 size={17} aria-hidden />
              )}
              {speaking ? 'Stop reading' : 'Read aloud on this device'}
            </button>
            {!useAI && (
              <div role="group" aria-label={'Ask ' + name + ' about both visits'} className="visit-followups">
                {visitPrompts.map(({ short, question: prompt }) => (
                  <button
                    key={short}
                    type="button"
                    title={prompt}
                    aria-pressed={asked === prompt}
                    disabled={busy || listening}
                    onClick={() => void compare(false, prompt)}
                  >
                    {short}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {fileMode && !selection && (
        <>
          <label>
            {answer ? 'Replace private visit file' : 'Private visit file'}
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void loadFile(file)
              }}
            />
          </label>
          {answer || busy ? (
            <button type="button" onClick={clear}>
              Clear private file
            </button>
          ) : (
            <p>
              Choose the JSON file from Scan’s “Download private visit file”. The file and questions stay on this
              device. Closing this view clears the comparison.
            </p>
          )}
        </>
      )}
      {!fileMode && !connection && (
        <>
          {window.location.hash.startsWith('#spatial') && (
            <p>Connect to compare only the linked pair. This link does not grant access.</p>
          )}
          <p>
            Allow {name} to read reviewed visits for this session. Answers stay local unless you opt into Memory AI.
            Closing this view or switching avatars clears access.
          </p>
          {!signedIn && (
            <details>
              <summary>Connect directly to Memory</summary>
              <p>
                Choose your own Memory server. Your credentials go directly to the address you confirm. Use the account
                above for Portal sign-in.
              </p>
              <label>
                Memory address
                <input
                  type="url"
                  autoComplete="off"
                  value={address}
                  onChange={(e) => {
                    setApproval(null)
                    setAddress(e.target.value)
                    setTrusted('')
                    setError('')
                    if (token.current) token.current.value = ''
                  }}
                  placeholder="https://memory.example/api"
                  disabled={busy}
                />
              </label>
              {!trusted && (
                <button
                  type="button"
                  disabled={busy || !address.trim()}
                  onClick={() => {
                    try {
                      setTrusted(new URL(spatialBase(address.trim())).origin)
                      setError('')
                    } catch {
                      setError('Enter your trusted HTTPS Memory address.')
                    }
                  }}
                >
                  Check server address
                </button>
              )}
              {trusted && (
                <>
                  <p>
                    Confirm you trust <strong>{trusted}</strong> before entering your Memory password.
                  </p>
                  <label>
                    Memory username or email
                    <input ref={username} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
                  </label>
                  <label>
                    Memory password
                    <input type="password" ref={password} autoComplete="off" disabled={busy} />
                  </label>
                  <button type="button" className="visit-ask" disabled={busy} onClick={() => void load(false, true)}>
                    Sign in to {trusted} and read visits
                  </button>
                </>
              )}
              <p>Or use a temporary token from the selected Memory.</p>
              <label>
                Memory session token
                <input type="password" ref={token} autoComplete="off" disabled={busy} maxLength={16384} />
              </label>
              <button type="button" disabled={busy} onClick={() => void load()}>
                Read visits
              </button>
            </details>
          )}
          {signedIn && (
            <button type="button" disabled={busy} onClick={() => void load()}>
              Read visits from my selected Memory
            </button>
          )}
        </>
      )}
      {hasReview && (
        <>
          {connection && (
            <p>
              {connection.host} · {visits.length} visits loaded · Read only
            </p>
          )}
          {!!visits.length && (
            <label>
              {uploads ? 'Record B' : 'Later scan'}
              <select
                disabled={busy}
                value={pair.last}
                onChange={(e) => {
                  const last = visits.find((v) => v.visitId === e.target.value)!
                  setApproval(null)
                  setGenerated(null)
                  setPair({
                    last: last.visitId,
                    first: visits.find((v) => earlier(v, last))?.visitId ?? ''
                  })
                  setQuestion('')
                  setAsked('')
                  setAnswer(null)
                  setError('')
                  stop()
                }}
              >
                {visits.map((v) => (
                  <option value={v.visitId} key={v.visitId}>
                    {when(v)} · {roomLabel(v)}
                    {v.placeName !== v.roomName ? ' · ' + v.placeName : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {uploads && !reply?.text.includes(uploadNotice) && <p>{uploadNotice}</p>}
          {answer && (fileMode || uploads) && (
            <p>
              <strong>
                {uploads
                  ? isUploadTime(answer.before) && isUploadTime(answer.after)
                    ? 'Upload times'
                    : 'Record dates'
                  : 'Visit times'}
              </strong>{' '}
              (local)
              {[answer.before, answer.after].map((visit, index) => (
                <span key={visit.visitId}>
                  <br />
                  {uploads ? (index === 0 ? 'Record A' : 'Record B') : index === 0 ? 'Earlier' : 'Later'} ·{' '}
                  <time dateTime={visit.observedAt}>{when(visit)}</time>
                </span>
              ))}
            </p>
          )}
          {after && before && (
            <>
              {!fileMode && (
                <label>
                  {uploads ? 'Record A' : 'Earlier scan'}
                  <select
                    disabled={busy}
                    value={pair.first}
                    onChange={(e) => {
                      setApproval(null)
                      setGenerated(null)
                      setPair({ ...pair, first: e.target.value })
                      setQuestion('')
                      setAsked('')
                      setAnswer(null)
                      setError('')
                      stop()
                    }}
                  >
                    {visits
                      .filter((v) => earlier(v, after))
                      .map((v) => (
                        <option value={v.visitId} key={v.visitId}>
                          {when(v)} · {roomLabel(v)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {eligible && connection && (
                <label className="visit-consent">
                  <input
                    type="checkbox"
                    checked={useAI}
                    disabled={busy || listening}
                    onChange={(e) => {
                      stop()
                      setAnswer(null)
                      setGenerated(null)
                      setApproval(e.target.checked ? { reader: connection, before, after } : null)
                    }}
                  />
                  Ask my connected Memory AI about these visits
                </label>
              )}
              <button type="button" className="visit-ask" disabled={busy} onClick={() => void compare(false)}>
                Ask {name} what moved
              </button>
              <div className="visit-question">
                <label>
                  Ask about these visits
                  <input
                    type="text"
                    placeholder={uploads ? 'Which point changed most?' : 'What changed between visits?'}
                    maxLength={220}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={busy || listening}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && question.trim()) {
                        e.preventDefault()
                        e.stopPropagation()
                        void compare(false, question.trim())
                      }
                    }}
                  />
                </label>
                <div className="visit-links">
                  <button
                    type="button"
                    disabled={!question.trim() || busy || listening}
                    onClick={() => void compare(false, question.trim())}
                  >
                    Ask about an object
                  </button>
                  {allowMic && localQuestionSupported() && (
                    <button type="button" disabled={busy} onClick={() => (listening ? stop() : void askByVoice())}>
                      <Mic size={16} aria-hidden />
                      {listening ? 'Stop listening' : 'Ask by voice'}
                    </button>
                  )}
                </div>
                <p>
                  {allowMic && localQuestionSupported()
                    ? 'Voice uses an installed English language pack. Ask by voice reads the answer aloud. '
                    : ''}
                  {selection ? (
                    'Answers use only the two visits shared for this review. Questions stay on this device.'
                  ) : fileMode ? (
                    'Answers use only the two visits in this file.'
                  ) : (
                    <>
                      {useAI
                        ? 'Questions may go to this Memory and its configured model. Unverified comparisons stay local. '
                        : 'Questions stay here. '}
                      Memory checks the two source visits again for every answer.
                    </>
                  )}
                </p>
              </div>
            </>
          )}
          {!before && <p>Two dated visits to this room are needed. Choose another record or publish one from Scan.</p>}
          {cursor && (
            <button type="button" disabled={busy} onClick={() => void load(true)}>
              Load older visits
            </button>
          )}
        </>
      )}
      {busy && <div role="status">{fileMode ? 'Reading file…' : 'Checking Memory…'}</div>}
      {error && <div role="alert">{error}</div>}
      {answer && (
        <>
          {!fileMode && (
            <>
              <div className="visit-links">
                {(['Compass', 'Atlas'] as const).map((app) => (
                  <a
                    key={app}
                    href={exploreLink(app, answer)}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                  >
                    Open in {app}
                    <ExternalLink size={14} aria-hidden />
                  </a>
                ))}
              </div>
              <p>Both viewers check access again. Only visit IDs travel in the link.</p>
            </>
          )}
          <h3>{asked && reply?.sources.length ? 'Evidence for this answer' : 'Recorded changes'}</h3>
          {answer.changes.length === 0 && <p>Neither visit has reviewed object sightings.</p>}
          {answer.changes
            .filter((change) => !reply?.sources.length || reply.sources.includes(change.objectId))
            .map((change) => (
              <article key={change.objectId}>
                <strong>{changeText(change, uploads, alignment)}</strong>
                <Sightings
                  visits={[answer.before, answer.after]}
                  objectId={change.objectId}
                  fit={
                    alignment?.mode === 'automatic'
                      ? alignment.points.find((p) => p.objectId === change.objectId)
                      : undefined
                  }
                />
              </article>
            ))}
        </>
      )}
      {!fileMode && (hasReview || busy) && (
        <button type="button" onClick={clear}>
          Disconnect and clear
        </button>
      )}
    </div>
  )
}

export function VisitReview({ avatar, allowMic = false }: { avatar: string; allowMic?: boolean }) {
  const account = useSyncExternalStore(
    portalAccountSession.subscribe,
    portalAccountSession.getSnapshot,
    portalAccountSession.getSnapshot
  )
  const key = JSON.stringify([avatar, account.status, account.profile?.subject, portalAccountSession.memoryAudience()])
  return <ReviewSession allowMic={allowMic} key={key} avatar={avatar} signedIn={account.status === 'signedIn'} />
}

export function RoomVisits() {
  const [scoped] = useState(() => location.hash.startsWith('#spatial-review'))
  return scoped ? <SelectedVisits /> : <VisitPicker />
}

function SelectedVisits() {
  const [source] = useState(() => reviewOrigin(location.hash))
  const [confirmFirst] = useState(() => new URLSearchParams(location.search).get('voiceReview') === '1')
  const [selection, setSelection] = useState<VisitSelection | null>(null)
  const [trusted, setTrusted] = useState(false)
  const [ended, setEnded] = useState(!source)
  const channel = useRef<ReturnType<typeof receiveSelection> | null>(null)
  useConversationOwner(() => {
    setEnded(true)
    channel.current?.close()
  })
  useEffect(() => {
    if (!source || ended) return
    const active = receiveSelection(
      source,
      setSelection,
      () => {
        setSelection(null)
        setTrusted(false)
        setEnded(true)
      },
      confirmFirst
    )
    channel.current = active
    return () => {
      channel.current = null
      active.stop()
    }
  }, [source, ended, confirmFirst])

  return (
    <main className="visit-page">
      <div>
        <h1>
          <Box aria-hidden /> Room visits
        </h1>
        {ended ? (
          <p role="status">This review has ended. Choose the visits again in Memory to reopen it. Check the last saved reply before resending.</p>
        ) : (
          <>
            <div className="visit-review">
              <p>
                Shared by <strong>{source}</strong> for this tab. Leaving the view clears both visits.
              </p>
              <button type="button" onClick={() => channel.current?.close()}>
                End review
              </button>
            </div>
            {(confirmFirst || selection?.dialogue) && !trusted ? (
              <section className="visit-review">
                <h2>Continue a saved conversation?</h2>
                <p>
                  Check that <strong>{source}</strong> is your Memory site. This site can read your messages and
                  replies, any notes you add and floor plans you choose to share. Continue only if you recognize it.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmFirst ? channel.current?.confirm() : selection?.current()) setTrusted(true)
                  }}
                >
                  Continue with this Memory
                </button>
              </section>
            ) : selection ? (
              <ReviewSession
                avatar={CAST.find((person) => person.id === 'oscar')!.source}
                signedIn={false}
                allowMic
                fileMode
                selection={selection}
              />
            ) : (
              <p role="status">Waiting for the selected visits…</p>
            )}
          </>
        )}
      </div>
    </main>
  )
}

function VisitPicker() {
  const account = useSyncExternalStore(
    portalAccountSession.subscribe,
    portalAccountSession.getSnapshot,
    portalAccountSession.getSnapshot
  )
  const [local, setLocal] = useState(false)
  useConversationOwner(() => setLocal(false))
  const signedOut = account.status === 'signedOut'
  const fileMode = signedOut && local
  const [avatar, setAvatar] = useState(() => characterFor(AvatarState.get().selectedModel)?.source ?? CAST[0].source)
  return (
    <main className="visit-page">
      <div>
        <a href="./">← Companion Avatar</a>
        <h1>
          <Box aria-hidden /> Room visits
        </h1>
        {signedOut && (
          <div className="visit-review">
            <button type="button" onClick={() => setLocal(!fileMode)}>
              {fileMode ? 'Clear and return to Memory' : 'Review a private file on this device'}
            </button>
          </div>
        )}
        {!fileMode && <AccountSettings isXR={false} />}
        <label>
          Avatar
          <select aria-label="Avatar" value={avatar} onChange={(e) => setAvatar(e.target.value)}>
            {CAST.map((c) => (
              <option key={c.id} value={c.source}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {fileMode ? (
          <ReviewSession key={avatar} avatar={avatar} signedIn={false} allowMic fileMode />
        ) : (
          <VisitReview avatar={avatar} allowMic />
        )}
      </div>
    </main>
  )
}

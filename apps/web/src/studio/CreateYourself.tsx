import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Camera,
  Check,
  Download,
  FileBox,
  Film,
  RotateCcw,
  ScanFace,
  UserRound
} from 'lucide-react'
import { isAndroidShell, isMacShell } from '@ci-avatar/core'
import { TURNTABLE_RIG } from '@ci-avatar/core/services/studio'
import { CANNOT_SAVE } from '../lib/saveFile'
import { canExportStudioFile, downloadFile } from './guides'
import { FaceRegistration } from './FaceRegistration'
import { extension, type Capture, type Registration } from './turntable'
import type { Recipe } from '@ci-avatar/creator/recipes'
import { privateModel, WORKSHOP_RIG } from './privateModel'

const describe = (e: unknown) => (e instanceof Error ? e.message : 'Could not open the file.')
type Part = 'body' | 'face'
type Clip = { file: Blob; url: string }
const directions = {
  face: 'Frame the top of your head to your collarbones. Keep your lips relaxed and your eyes facing forward.',
  body: 'Keep your shoes and the top of your head visible. Stand tall with arms slightly away from your sides.'
}

function RecordTurn({ part, done, cancel }: { part: Part; done: (b: Blob) => void; cancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [time, setTime] = useState<number>()
  const [problem, error] = useState('')
  const stream = useRef<MediaStream | undefined>(undefined)
  const recorder = useRef<MediaRecorder | undefined>(undefined)
  const timer = useRef<number | undefined>(undefined)
  function release() {
    window.clearInterval(timer.current)
    if (recorder.current) {
      recorder.current.onstop = null
      if (recorder.current.state !== 'inactive') recorder.current.stop()
    }
    stream.current?.getTracks().forEach((t) => t.stop())
  }
  useEffect(() => {
    let live = true
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { width: { ideal: 1080 }, height: { ideal: 1440 }, facingMode: 'user' }
      })
      .then((s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop())
        stream.current = s
        if (video.current) video.current.srcObject = s
        setReady(true)
      })
      .catch(() => {
        if (live) error('Camera unavailable. Choose a recorded file instead.')
      })
    return () => {
      live = false
      release()
    }
  }, [])
  function record() {
    try {
      const chunks: Blob[] = []
      const media = new MediaRecorder(stream.current!)
      recorder.current = media
      media.ondataavailable = (e) => chunks.push(e.data)
      media.onerror = () => {
        release()
        error('Camera stopped. Try a recorded clip.')
      }
      media.onstop = () => done(new Blob(chunks, { type: media.mimeType }))
      media.start()
      const start = performance.now()
      setTime(0)
      timer.current = window.setInterval(() => {
        const elapsed = performance.now() - start
        setTime(Math.floor(elapsed / 1000))
        if (elapsed >= 12000) {
          window.clearInterval(timer.current)
          if (media.state === 'recording') media.stop()
        }
      }, 125)
    } catch {
      release()
      error('Recording unavailable. Choose a video file.')
    }
  }
  return (
    <div className="as-review">
      <strong>{part === 'face' ? 'Face' : 'Full body'} · Silent camera</strong>
      <video ref={video} autoPlay muted playsInline className="tt-camera" />
      <p>{directions[part]}</p>
      {problem && <p role="alert">{problem}</p>}
      {time !== undefined && (
        <>
          <progress value={time} max={12} />
          <p role="status">
            {Math.max(0, 12 - time)} s left ·{' '}
            {
              ['Face forward', 'Side view', 'Back view', 'Other side', 'Face forward'][
                Math.min(4, Math.round(time / 3))
              ]
            }
          </p>
        </>
      )}
      <div className="as-actions">
        <button onClick={cancel}>Cancel</button>
        {time === undefined && !problem && (
          <button disabled={!ready} onClick={record}>
            Record 12 s
          </button>
        )}
      </div>
    </div>
  )
}

export function CreateYourself({ audition }: { audition: (url: string, notice: string, recipe?: Recipe) => void }) {
  const [step, setStep] = useState(0)
  const [recording, record] = useState<Part>()
  const [clips, setClips] = useState<Partial<Record<Part, Clip>>>({})
  const urls = useRef(new Set<string>())
  const [registration, setRegistration] = useState<Registration>()
  const [editing, edit] = useState(false)
  const [height, measure] = useState('172')
  const [override, colorize] = useState(false)
  const [hairColor, hair] = useState('#492e21')
  const [outfitColor, dress] = useState('#256d78')
  const [consent, allow] = useState(false)
  const [busy, wait] = useState(false)
  const [problem, fail] = useState('')
  const [saved, mark] = useState(false)
  const active = useRef<Worker | null>(null)
  const seq = useRef(0)
  useEffect(() => {
    const set = urls.current
    const generation = seq
    return () => {
      generation.current++
      active.current?.terminate()
      set.forEach((url) => URL.revokeObjectURL(url))
      set.clear()
    }
  }, [])
  const steps = useRef<HTMLDivElement>(null)
  function select(i: number) {
    record(undefined)
    edit(false)
    setStep(i)
    fail('')
    const panel = steps.current?.closest('.as-form')
    if (panel) panel.scrollTop = 0
  }
  function clear(part: Part) {
    mark(false)
    if (part === 'face') setRegistration(undefined)
    const url = clips[part]?.url
    if (url) {
      URL.revokeObjectURL(url)
      urls.current.delete(url)
    }
    setClips((prev) => ({ ...prev, [part]: undefined }))
  }
  async function accept(part: Part, file: Blob) {
    const ticket = seq.current
    record(undefined)
    fail('')
    try {
      await extension(file)
      if (ticket !== seq.current) return
      clear(part)
      const url = URL.createObjectURL(file)
      urls.current.add(url)
      setClips((prev) => ({ ...prev, [part]: { file, url } }))
    } catch (e) {
      if (ticket === seq.current) fail(describe(e))
    }
  }
  function reset() {
    seq.current++
    active.current?.terminate()
    active.current = null
    wait(false)
    record(undefined)
    clear('face')
    clear('body')
    allow(false)
    mark(false)
    fail('')
  }
  function save() {
    if (!clips.face || !clips.body || busy || !consent) return
    const job: Capture = {
      face: clips.face.file,
      body: clips.body.file,
      registration,
      heightMeters: Number(height) / 100,
      consent,
      ...(override ? { hairColor, outfitColor } : {})
    }
    fail('')
    wait(true)
    const finish = (error?: string) => {
      active.current?.terminate()
      active.current = null
      wait(false)
      if (error) fail(error)
      else {
        mark(true)
        select(2)
      }
    }
    try {
      const worker = new Worker(new URL('./turntable.worker.ts', import.meta.url), { type: 'module' })
      active.current = worker
      worker.onmessage = async ({ data }) => {
        if (active.current !== worker) return
        if (data.error) return finish(data.error)
        try {
          const ok = await downloadFile('turntable-job.zip', data.file)
          if (active.current === worker) finish(ok ? undefined : 'Export cancelled.')
        } catch (e) {
          if (active.current === worker) finish(describe(e))
        }
      }
      worker.onerror = () => finish('Could not package video. Try shorter clips.')
      worker.postMessage(job)
    } catch (e) {
      finish(describe(e))
    }
  }
  async function preview(input: File) {
    const ticket = ++seq.current
    wait(true)
    fail('')
    try {
      const { file, rocket, dropped, fitted, recipe } = await privateModel(input)
      if (ticket !== seq.current) return
      const rig = recipe ? WORKSHOP_RIG : fitted ? TURNTABLE_RIG : rocket ? '#/rocketbox/guide.glb' : '#guide.glb'
      const notice = 'Local model · Session only.' + (dropped ? ' Showing the close mesh only.' : '')
      audition(URL.createObjectURL(file) + rig, notice, recipe)
    } catch (e) {
      if (ticket === seq.current) fail(describe(e))
    } finally {
      if (ticket === seq.current) wait(false)
    }
  }
  // The Android and macOS apps have no permission for the camera.
  const canExport = canExportStudioFile()
  const canRecord =
    typeof MediaRecorder !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    !isAndroidShell() &&
    !isMacShell()
  return (
    <div className="tt-workflow">
      <div ref={steps} className="tt-progress">
        {['Record', 'Style', 'Preview'].map((label, i) => (
          <button
            key={label}
            disabled={busy || (i === 1 && !(clips.face && clips.body))}
            aria-current={step === i ? 'step' : undefined}
            onClick={() => select(i)}
          >
            <span>{i + 1}</span>
            {label}
          </button>
        ))}
      </div>
      {step === 0 && (
        <>
          <h2>Two turns, one guide</h2>
          <p>
            Record two slow 360° turns, about 12 seconds each. Start and finish facing the camera. Use soft
            light and a plain background.
          </p>
          {!canExport && <p>{CANNOT_SAVE}</p>}
          <label className="as-option">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => (e.target.checked ? allow(true) : reset())}
            />
            I have permission to use this adult’s likeness and videos.
          </label>
          {recording ? (
            <RecordTurn
              part={recording}
              cancel={() => record(undefined)}
              done={(file) => void accept(recording, file)}
            />
          ) : (
            (['face', 'body'] as const).map((part) => {
              const Icon = part === 'face' ? ScanFace : UserRound
              const clip = clips[part]
              const label = part === 'face' ? 'Face' : 'Full body'
              return (
                <div className="tt-part" key={part}>
                  {clip ? (
                    <video
                      aria-label={label + ' turn'}
                      src={clip.url}
                      muted
                      playsInline
                      controls
                      preload="metadata"
                      onError={() => {
                        clear(part)
                        fail('The browser could not play this clip. Try H.264 MP4.')
                      }}
                    />
                  ) : (
                    <Icon size={34} />
                  )}
                  <div>
                    <strong>
                      {label} {clip && <Check size={15} />}
                    </strong>
                    <p>{directions[part]}</p>
                    <div className="as-actions">
                      <label className="as-upload" aria-disabled={!consent}>
                        <Film size={15} />
                        {clip ? 'Replace' : 'Choose video'}
                        <input
                          type="file"
                          aria-label={label + ' video'}
                          disabled={!consent}
                          accept="video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            e.target.value = ''
                            if (f) void accept(part, f)
                          }}
                        />
                      </label>
                      {clip ? (
                        <button onClick={() => clear(part)} aria-label={'Remove ' + label + ' video'}>
                          <RotateCcw size={15} />
                        </button>
                      ) : (
                        canRecord && (
                          <button
                            disabled={!consent}
                            onClick={() => record(part)}
                            aria-label={'Record ' + label + ' video'}
                          >
                            <Camera size={17} />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
          {!recording && (
            <button className="as-primary" disabled={!clips.face || !clips.body} onClick={() => select(1)}>
              Height and appearance <ArrowRight size={17} />
            </button>
          )}
          <p>
            MP4, MOV or WebM · 96 MiB each. Video stays here until you save a private ZIP. Switching Studio
            tabs clears the capture.
          </p>
        </>
      )}
      {step === 1 && editing && clips.face && (
        <FaceRegistration
          src={clips.face.url}
          initial={registration}
          cancel={() => select(1)}
          apply={(value) => {
            setRegistration(value)
            mark(false)
            select(1)
          }}
        />
      )}
      {step === 1 && !editing && (
        <>
          <h2>Match your proportions</h2>
          <div className="as-review">
            <strong>
              {registration
                ? '5 face marks · ' + registration.seconds.toFixed(2) + ' s'
                : 'Automatic face fit'}
            </strong>
            <p>
              {registration
                ? 'Your private ZIP includes the selected frame and marks.'
                : 'For a closer fit, choose a front view and mark the pupils, mouth and chin.'}
            </p>
            <div className="as-actions">
              <button
                disabled={busy}
                onClick={() => {
                  fail('')
                  edit(true)
                }}
              >
                <ScanFace size={16} />
                {registration ? 'Edit face marks' : 'Adjust face marks'}
              </button>
              {registration && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setRegistration(undefined)
                    mark(false)
                  }}
                >
                  Use automatic fit
                </button>
              )}
            </div>
          </div>
          <label>
            Height in centimeters
            <input
              type="number"
              min="120"
              max="230"
              step="1"
              value={height}
              disabled={busy}
              onChange={(e) => {
                mark(false)
                measure(e.target.value)
              }}
            />
          </label>
          <label className="as-option">
            <input
              type="checkbox"
              checked={override}
              disabled={busy}
              onChange={(e) => {
                mark(false)
                colorize(e.target.checked)
              }}
            />
            Choose hair and clothing colors
          </label>
          {override ? (
            <div className="as-fields">
              <label>
                Hair
                <input
                  type="color"
                  value={hairColor}
                  disabled={busy}
                  onChange={(e) => {
                    mark(false)
                    hair(e.target.value)
                  }}
                />
              </label>
              <label>
                Clothing
                <input
                  type="color"
                  value={outfitColor}
                  disabled={busy}
                  onChange={(e) => {
                    mark(false)
                    dress(e.target.value)
                  }}
                />
              </label>
            </div>
          ) : (
            <p>The offline worker estimates colors from your videos.</p>
          )}
          <p>
            Save both clips and your settings. Original files may include audio and location metadata. Keep
            the archive private.
          </p>
          {!canExport && <p>{CANNOT_SAVE}</p>}
          <button
            className="as-primary"
            disabled={!canExport || busy || !(+height >= 120 && +height <= 230)}
            onClick={save}
          >
            <Download size={17} />
            {busy ? 'Saving…' : 'Save private ZIP'}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              reset()
              select(0)
            }}
          >
            Discard videos
          </button>
        </>
      )}
      {step === 2 && (
        <>
          <h2>Try a finished avatar</h2>
          {saved && (
            <p role="status">
              Check your downloads before leaving. You can save the ZIP again while this panel stays open.
            </p>
          )}
          {saved && (
            <div className="as-actions">
              <button onClick={save} disabled={busy}>
                Save ZIP again
              </button>
              <button onClick={reset} disabled={busy}>
                Discard clips
              </button>
            </div>
          )}
          <label className="as-upload" aria-disabled={busy}>
            <FileBox size={18} />
            {busy ? 'Checking model…' : 'Preview local GLB'}
            <input
              type="file"
              disabled={busy}
              accept=".glb"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void preview(f)
              }}
            />
          </label>
          <p>
            Use a self-contained rigged human GLB up to 128 MiB. Try movement and speech in Audition. Models
            stay in this session.
          </p>
          <details open={saved}>
            <summary>Build from your recordings</summary>
            <p>
              In the Companion Avatar checkout with the worker dependencies installed, run this command with
              the path to your ZIP and a new output folder.
            </p>
            <code>python3 scripts/turntable/build.py ~/Downloads/turntable-job.zip ~/my-guide</code>
            <p>
              Review the angles in fit/comparison.jpg. Choose export/avatar.glb to audition the result. The
              quick fit adapts a template. Detailed GNM fitting requires separate setup.
            </p>
          </details>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  )
}

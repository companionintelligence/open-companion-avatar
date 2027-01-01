import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Download, Hand, Play, ScanFace, Upload, Wind } from 'lucide-react'
import { CANNOT_SAVE } from '../../lib/saveFile'
import { canExportStudioFile, downloadFile } from '../guides'
import { createOverlay, poses, type Overlay } from './controller'
import { portraitVisemes, type PortraitViseme } from './rig'
import type { Detail } from './budget'
import { forgetPortrait, hasPortrait, pinPortrait, portraitLink, storedPermission, takePortrait } from './device'

// Standard speech cues are grouped by what is visible on the face. Give
// each a pronounceable example instead of asking the artist to know rig IDs.
const sounds: Record<PortraitViseme, [string, string]> = {
  sil: ['Rest', 'Silence'],
  PP: ['P B M', 'map'],
  FF: ['F V', 'five'],
  TH: ['TH', 'thin'],
  DD: ['T D', 'day'],
  kk: ['K G', 'key'],
  CH: ['CH J', 'chair'],
  SS: ['S Z', 'sun'],
  nn: ['N L', 'no'],
  RR: ['R', 'run'],
  aa: ['AH', 'far'],
  E: ['EH', 'bed'],
  I: ['EE', 'see'],
  O: ['OH', 'go'],
  U: ['OO', 'moon']
}

interface Props {
  source: string
  overlay?: Overlay
  supported: boolean
  restore?: boolean
  canPin?: boolean
  onBusy: (busy: boolean) => void
  useJune: () => void
  setOverlay: (overlay?: Overlay) => void
  play: () => void
  speaking: boolean
  wave: () => void
}

export function FoundryPanel(props: Props) {
  const [rights, consent] = useState(false)
  const [quality, detail] = useState<Detail>('light')
  const [busy, loading] = useState(false)
  const [error, fail] = useState('')
  const ticket = useRef(0)
  const { onBusy } = props
  const [pinned, setPinned] = useState(hasPortrait)
  const [saving, setSaving] = useState(false)
  const [current, setCurrent] = useState(false)
  const initial = useRef(props)
  useEffect(() => {
    const first = initial.current
    let cancelled = false
    if (!first.restore || first.overlay) {
      if (!hasPortrait()) void storedPermission().then(saved => {
        if (saved && !cancelled) setPinned(true)
      })
      return () => { cancelled = true }
    }
    // Let React discard the development-only first mount before claiming the pack.
    queueMicrotask(async () => {
      if (cancelled) return
      const task = takePortrait()
      if (!task) return
      const job = ++ticket.current
      loading(true)
      const restored = await task
      if (cancelled || ticket.current !== job) return restored?.dispose()
      if (restored) {
        setCurrent(true)
        first.setOverlay(createOverlay(first.source, restored))
      } else {
        const saved = hasPortrait()
        setPinned(saved)
        fail(saved ? 'The saved portrait could not be opened. Forget this copy or choose the files again.'
          : 'No saved portrait was found. Choose the files again.')
      }
      loading(false)
    })
    return () => { cancelled = true }
  }, [])
  async function save(files?: File[]) {
    if (saving) return
    setSaving(true)
    fail('')
    try {
      if (files) await pinPortrait(files)
      else await forgetPortrait()
      setPinned(!!files)
      setCurrent(!!files)
    } catch {
      fail(files ? 'Could not save locally. Check browser storage and try again.' : 'Could not remove the saved files. Try again.')
    } finally {
      setSaving(false)
    }
  }
  const savedCopy = pinned && (
    <div className="as-device" data-portrait-pinned="">
      <a href={portraitLink}>Open saved portrait</a>
      <small>Saved in this browser for June. Anyone using this profile can open it.</small>
      <button type="button" disabled={saving} onClick={() => void save()}>Forget saved portrait</button>
    </div>
  )
  useEffect(() => {
    // The picker and consent usually take longer than the decoder module.
    // Warm code only. Reading the files still requires an explicit selection.
    if (props.supported && !props.overlay) void import('./pack').catch(() => {})
  }, [props.supported, props.overlay])
  useEffect(() => {
    onBusy(busy)
    return () => onBusy(false)
  }, [onBusy, busy])
  useEffect(
    () => () => {
      ticket.current++
    },
    []
  )
  async function load(files: File[]) {
    if (!rights || busy || !files.length) return
    const job = ++ticket.current
    loading(true)
    fail('')
    try {
      const { loadPack } = await import('./pack')
      const pack = await loadPack(files, quality)
      if (ticket.current !== job) return pack.dispose()
      setCurrent(false)
      props.setOverlay(createOverlay(props.source, pack))
    } catch (e) {
      if (ticket.current === job) fail(e instanceof Error ? e.message : 'Could not read the head.')
    } finally {
      if (ticket.current === job) loading(false)
    }
  }
  if (props.overlay) {
    const { overlay } = props
    const files = props.canPin ? overlay.pack.pinFiles : undefined
    return <Fitting {...props} overlay={overlay} savedHere={current && pinned} storage={<>
      {savedCopy}
      {files && !pinned && (
        <div className="as-device">
          <button type="button" data-portrait-pin="" disabled={saving} onClick={() => void save(files)}>
            {saving ? 'Saving…' : 'Save on this device'}
          </button>
          <small>Keep a copy for faster starts. Anyone using this browser profile can see it until you forget it.</small>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>} />
  }
  return (
    <section className="as-foundry">
      <h3>Character Foundry</h3>
      {savedCopy}
      {!props.supported ? (
        <>
          <p>
            Attach a head to a detailed Workshop human, June or a fitted Create yourself body. Your guide’s custom text
            stays in place.
          </p>
          <button onClick={props.useJune} data-use-june="">
            Use June’s body
          </button>
        </>
      ) : (
        <>
          <p>
            Choose a V4 head GLB. Include the matching _hair.glb, skin_orm.png and skin_gain.txt in the same
            selection for hair and calibrated skin.
          </p>
          <div className="as-actions">
            <button disabled={busy} aria-pressed={quality === 'light'} onClick={() => detail('light')}>
              Mobile / XR
            </button>
            <button disabled={busy} aria-pressed={quality === 'full'} onClick={() => detail('full')}>
              Original
            </button>
          </div>
          <small>
            {quality === 'light'
              ? 'Simplifies the face and hair on this device.'
              : 'Full geometry for high-memory desktops.'}{' '}
            Files stay in this session unless you save a prepared XR pack on this device.
          </small>
          <label className="as-option">
            <input
              type="checkbox"
              data-portrait-rights=""
              disabled={busy}
              checked={rights}
              onChange={(e) => consent(e.target.checked)}
            />
            I have permission to use this likeness and these files.
          </label>
          <label className="as-upload" aria-disabled={!rights || busy}>
            <Upload size={16} />
            {busy ? 'Preparing geometry…' : 'Choose head files'}
            <input
              type="file"
              data-portrait-input=""
              multiple
              accept=".glb,.png,.txt"
              disabled={!rights || busy}
              onChange={(e) => {
                void load(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  )
}

function Fitting({ overlay, setOverlay, play, speaking, wave, storage, savedHere }: Props & {
  overlay: Overlay
  storage: React.ReactNode
  savedHere: boolean
}) {
  const status = useSyncExternalStore(overlay.subscribe, overlay.getStatus)
  const { pack, controls } = overlay
  const study = useRef<AbortController | null>(null)
  const [state, refresh] = useState({ ...controls })
  useEffect(
    () => () => {
      // Test poses belong to the fitting panel. Never freeze the next audition.
      study.current?.abort()
      controls.viseme = undefined
      controls.pose = 'Live'
    },
    [controls]
  )
  const [alternate, setAlternate] = useState(false)
  const [exporting, setExporting] = useState(false)
  const canExport = canExportStudioFile()
  const [message, say] = useState('')
  function update(patch: Partial<typeof controls>) {
    if (patch.pose) controls.viseme = undefined
    Object.assign(controls, patch)
    refresh({ ...controls })
  }
  async function sheet() {
    const pending = new AbortController()
    study.current = pending
    setExporting(true)
    say('')
    try {
      const { portraitSheet } = await import('./sheet')
      if (pending.signal.aborted) return
      const result = await portraitSheet(
        pack.head,
        state.hair ? pack.hair : undefined,
        pending.signal,
        alternate
      )
      if (pending.signal.aborted) return
      const ok = await downloadFile('head-study.png', result)
      if (!pending.signal.aborted) say(ok ? 'Saved the 16-view comparison.' : 'Save cancelled.')
    } catch (e) {
      if (!pending.signal.aborted) say(e instanceof Error ? e.message : 'Could not render the study.')
    } finally {
      if (!pending.signal.aborted) setExporting(false)
    }
  }
  return (
    <section className="as-foundry">
      <h3>
        <ScanFace size={18} /> {pack.label}
      </h3>
      <p role="status" data-portrait-status="">
        {status}
      </p>
      <small>
        {pack.prepared ? 'Prepared for XR' : pack.quality === 'light' ? 'Mobile / XR' : 'Original'} ·{' '}
        {(pack.faces + pack.strands).toLocaleString()} triangles · {savedHere ? 'Saved locally' : 'Local preview'}
      </small>
      {status === 'Attached' && (
        <>
          <h4>Expressions</h4>
          <div className="as-actions">
            {poses.map((pose) => (
              <button
                key={pose}
                data-portrait-pose={pose}
                aria-pressed={!state.viseme && state.pose === pose}
                onClick={() => update({ pose })}
              >
                {pose}
              </button>
            ))}
          </div>
          <small>
            Live follows gaze, blinks and speech. Test a mouth shape below or play the voice sample.
          </small>
          <details
            className="as-sounds"
            onToggle={(e) => {
              if (!e.currentTarget.open && controls.viseme) update({ pose: 'Live' })
            }}
          >
            <summary>
              Speech shapes <span>15</span>
            </summary>
            <div role="group" aria-label="Mouth shape examples">
              {portraitVisemes.map((viseme) => (
                <button
                  key={viseme}
                  data-viseme={viseme}
                  aria-pressed={state.viseme === viseme}
                  onClick={() =>
                    update(state.viseme === viseme ? { pose: 'Live' } : { pose: 'Neutral', viseme })
                  }
                >
                  {sounds[viseme][0]}
                  <small>{sounds[viseme][1]}</small>
                </button>
              ))}
            </div>
            <small>Choose a sound to hold it. Tap it again to return to live speech.</small>
          </details>
          <div className="as-actions">
            <button
              onClick={() => {
                update({ pose: 'Live' })
                play()
              }}
            >
              <Play size={16} />
              {speaking ? 'Stop sample' : 'Test speech'}
            </button>
            <button
              onClick={() => {
                update({ pose: 'Live' })
                wave()
              }}
            >
              <Hand size={16} />
              Wave
            </button>
          </div>
          {pack.hair && (
            <div className="as-actions">
              <button aria-pressed={state.hair} onClick={() => update({ hair: !state.hair })}>
                Hair
              </button>
              <button
                aria-pressed={!state.quiet}
                disabled={!state.hair}
                onClick={() => update({ quiet: !state.quiet })}
              >
                Motion
              </button>
              <button
                aria-pressed={state.breeze}
                disabled={!state.hair || state.quiet}
                onClick={() => update({ breeze: !state.breeze })}
              >
                <Wind size={16} />
                Breeze
              </button>
            </div>
          )}
          <label className="as-option">
            <input
              type="checkbox"
              checked={alternate}
              disabled={exporting}
              onChange={(e) => setAlternate(e.target.checked)}
            />
            Study the opposite side in raking light
          </label>
          {!canExport && <p>{CANNOT_SAVE}</p>}
          <button disabled={!canExport || exporting} onClick={sheet}>
            <Download size={16} />
            {exporting ? 'Rendering…' : 'Save 16-view study'}
          </button>
          {message && <p role="status">{message}</p>}
        </>
      )}
      {status === 'Attached' && storage}
      <button disabled={exporting} onClick={() => setOverlay()}>
        Remove head
      </button>
    </section>
  )
}

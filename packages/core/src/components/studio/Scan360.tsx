import { Orbit } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

type Props = {
  busy: boolean
  setBusy: (b: boolean) => void
  open: (file: File) => Promise<void>
}

export function Scan360({ busy, setBusy, open }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const portrait = useRef<HTMLInputElement>(null)
  const [detail, setDetail] = useState<File[]>()
  const request = useRef<AbortController>(undefined)
  const [status, setStatus] = useState('')
  const [error, fail] = useState('')
  const [distance, setDistance] = useState(3.5)
  useEffect(() => () => request.current?.abort(), [])
  const choose = async (files: File[]) => {
    if (!files.length || busy) return
    const task = (request.current = new AbortController())
    setBusy(true)
    fail('')
    setStatus('Reading the turn…')
    try {
      const { scanCapture } = await import('./scanCapture')
      const file = await scanCapture(files, distance, setStatus, task.signal, detail)
      task.signal.throwIfAborted()
      setStatus('Opening your scan…')
      await open(file)
    } catch (e) {
      if (!task.signal.aborted) fail(e instanceof Error ? e.message : 'Could not reconstruct the turn.')
    } finally {
      if (request.current === task) {
        request.current = undefined
        setStatus('')
        setBusy(false)
      }
    }
  }
  return (
    <section className="studio-tool" aria-label="360° body scan">
      <strong>360° body scan</strong>
      <p>Build a new rigged surface from your photos, without a preset. Only use images you have permission to use.</p>
      <p>
        Hold still with arms out slightly and feet apart. Start in front and circle once at a steady speed, keeping the
        camera level at waist height. Keep hands and shoes in frame. Spread your fingers slightly so they can be traced
        from both sides.
      </p>
      <p>
        Use 8–24 numbered photos or a 3–20 second video. Skip the repeated front photo. For finer hair, face and hand
        detail, use sharp portrait frames at least 1920 pixels tall, in even lighting. Hidden surfaces and individual
        strands are estimated.
      </p>
      <input
        ref={input}
        hidden
        type="file"
        aria-label="360° photos or video"
        multiple
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          void choose(files)
        }}
      />
      <div className="studio-choices">
        <label>
          Camera distance{' '}
          <select disabled={busy} value={distance} onChange={(e) => setDistance(Number(e.target.value))}>
            <option value={1.3}>Stacked cameras · 1.3 m</option>
            <option value={2}>About 2 m</option>
            <option value={3.5}>3–4 m</option>
            <option value={4.7}>About 5 m</option>
            <option value={7}>6 m or more</option>
          </select>
        </label>
      </div>
      {distance === 1.3 && (
        <p>
          For photographs aligned by prepare-scan.py from a multi-height camera rig. For a phone video, choose a regular
          camera distance.
        </p>
      )}
      <input
        ref={portrait}
        type="file"
        aria-label="Face close-up photo"
        multiple
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const refs = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (refs.length > 3) {
            fail('Choose 1–3 face close-ups. Include one front view and at most one from each side.')
            return
          }
          if (refs.length) {
            setDetail(refs)
            fail('')
          }
        }}
      />
      <p>
        For more facial detail, add a front close-up and optionally one from each side at 30–45°. Select them together
        in any order. Keep the same expression and lighting.
      </p>
      <div className="studio-choices">
        {detail ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDetail(undefined)
              fail('')
            }}
          >
            {detail.length === 1 ? 'Remove close-up' : 'Remove ' + detail.length + ' close-ups'}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => portrait.current?.click()}>
            Add face close-up
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>
          <Orbit />
          Create 360° scan
        </button>
        {status && status !== 'Opening your scan…' && (
          <button type="button" onClick={() => request.current?.abort()}>
            Cancel scan
          </button>
        )}
      </div>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

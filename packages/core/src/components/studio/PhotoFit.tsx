import { ScanFace } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { bodyViews, type Design } from './design'

interface Props {
  design: Design
  apply: (d: Design) => void
  inspect: (degrees: number) => void
  busy: boolean
  setBusy: (active: boolean) => void
}

export function PhotoFit({ design, apply, busy, setBusy, inspect }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [detailed, setDetailed] = useState(design.fit ? !!design.fit.offsets : true)
  const [error, fail] = useState('')
  const request = useRef(0)
  const running = useRef<AbortController>(undefined)
  const [status, progress] = useState('')
  const [portraitOnly, describe] = useState<Design['fit']>()
  useEffect(
    () => () => {
      request.current++
      running.current?.abort()
    },
    []
  )
  const choose = async (files: File[]) => {
    const task = (running.current = new AbortController())
    const id = ++request.current
    fail('')
    progress('')
    setBusy(true)
    try {
      const { fitCapture } = await import('./capture')
      const result = await fitCapture(
        files,
        design,
        detailed,
        (message) => {
          if (request.current === id) progress(message)
        },
        task.signal
      )
      if (request.current === id && !task.signal.aborted) {
        describe(!result.fit?.body && (files.length > 1 || files[0].type.startsWith('video/')) ? result.fit : undefined)
        apply(result)
      }
    } catch (e) {
      if (request.current === id && !task.signal.aborted)
        fail(e instanceof Error ? e.message : 'Could not fit this photo.')
    } finally {
      if (request.current === id) setBusy(false)
    }
  }

  const body = design.fit?.body
  const missing = bodyViews.filter((key) => !body?.fabricMaps?.[key])
  return (
    <section className="studio-tool" aria-label="Photo fit">
      <input
        type="file"
        hidden
        ref={input}
        aria-label="Avatar photo"
        multiple
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) void choose(files)
        }}
      />
      <label className="studio-check">
        <input type="checkbox" disabled={busy} checked={detailed} onChange={(e) => setDetailed(e.target.checked)} />
        Photographic detail
      </label>
      <div className="studio-choices">
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>
          <ScanFace />
          Choose photos or video
        </button>
        {design.fit && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              apply({
                ...design,
                fit: undefined,
                hair: design.hair === 'photo' ? 'none' : design.hair,
                width: 0,
                jaw: 0,
                nose: 0,
                spacing: 0
              })
            }
          >
            Remove likeness
          </button>
        )}
      </div>
      <p>
        Include a portrait and a full-length front view. Keep your feet in frame and arms slightly apart. Add both sides
        and the back, or turn a full circle slowly in even light. Up to 12 files, including one video up to 20 seconds.
        Originals stay on this device. Designs and GLBs contain your likeness.
      </p>
      {busy && (
        <div className="studio-choices">
          <p role="status">{status || 'Fitting on this device…'}</p>
          <button type="button" onClick={() => running.current?.abort()}>
            Cancel fit
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {design.fit && !busy && (
        <p role="status">
          Photo fitted. {design.fit.offsets ? 'Photographic face' : 'Stylized face'} · {design.fit.views ?? 1} face view
          {(design.fit.views ?? 1) > 1 ? 's' : ''}.
          {design.fit.body
            ? ' Body fitted from ' +
              design.fit.body.fronts +
              ' front, ' +
              (design.fit.body.backs ?? 0) +
              ' back and ' +
              design.fit.body.profiles +
              ' side views. Adjust height and build below.'
            : portraitOnly === design.fit
              ? ' No full-body front view detected. Include both feet in the frame.'
              : ''}
        </p>
      )}
      {body && !busy && design.fit?.offsets && (
        <p>
          {body.fabricMaps && missing.length > 0
            ? 'Clothing detail from ' + bodyViews.filter((v) => body.fabricMaps?.[v]).join(', ') + '. '
            : ''}
          {missing.length
            ? 'For more coverage, include clear ' +
              (body.fabricMaps ? missing.join(', ') : 'side and back') +
              ' views in your next fit.'
            : 'All four directions captured.'}{' '}
          {design.hair === 'photo' &&
            design.fit.hairViews &&
            'Hair detail from front, ' + Object.keys(design.fit.hairViews).join(', ') + '. '}
          Hidden surfaces and clothing cut are estimated.
        </p>
      )}
      {body && !busy && (
        <div className="studio-angles" role="group" aria-label="Inspect fit">
          {(
            [
              ['Front', 0],
              ['Left', 90],
              ['Back', 180],
              ['Right', -90]
            ] as const
          ).map(([label, angle]) => (
            <button
              type="button"
              key={label}
              aria-label={'Inspect ' + label.toLowerCase() + ' fit'}
              onClick={() => inspect(angle)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

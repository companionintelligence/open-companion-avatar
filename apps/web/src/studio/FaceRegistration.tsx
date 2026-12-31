import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Check, RotateCcw, ScanFace, Undo2 } from 'lucide-react'
import { alignment, type Mark, type Registration } from './turntable'
import './face-registration.css'

type Frame = Omit<Registration, 'points'>
type Draft = { points: Mark[]; active: number }
const empty: Draft = { points: [], active: 0 }
const labels = ['Left pupil', 'Right pupil', 'Left mouth corner', 'Right mouth corner', 'Bottom of chin']
const guides: Mark[] = [
  [0.4, 0.36],
  [0.6, 0.36],
  [0.42, 0.54],
  [0.58, 0.54],
  [0.5, 0.65]
]
const unit = (n: number) => Math.min(1, Math.max(0, n))
const position = ([x, y]: Mark) => ({ left: x * 100 + '%', top: y * 100 + '%' })

async function snapshot(video: HTMLVideoElement): Promise<Frame> {
  video.pause()
  if (video.seeking || video.readyState < 2) throw Error('Wait for the frame to load and try again.')
  const seconds = video.currentTime
  // Match the worker's 1440px long edge, including when it upscales the other seven views.
  const scale = 1440 / Math.max(video.videoHeight, video.videoWidth)
  const canvas = document.createElement('canvas')
  const width = (canvas.width = Math.round(video.videoWidth * scale))
  const height = (canvas.height = Math.round(video.videoHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx || Math.min(width, height) < 128 || seconds > 60)
    throw Error('Use a clear front view in the first minute.')
  ctx.drawImage(video, 0, 0, width, height)
  const frame = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.96))
  if (!frame || frame.size > 4 * 1024 * 1024) throw Error('Try another frame or a smaller video.')
  return { frame, seconds, width, height }
}

export function FaceRegistration({
  src,
  initial,
  cancel,
  apply
}: {
  src: string
  initial?: Registration
  cancel: () => void
  apply: (value: Registration) => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [frame, choose] = useState<Frame | undefined>(initial)
  const [url, setUrl] = useState('')
  const [error, fail] = useState('')
  const [pending, wait] = useState(false)
  const [preview, level] = useState(false)
  const [draft, update] = useState<Draft>(initial ? { points: initial.points, active: 0 } : empty)
  const [history, save] = useState<Draft[]>([])
  const drag = useRef<{ index: number; before: Draft; pointer: number } | undefined>(undefined)
  const { points, active } = draft
  useEffect(() => {
    if (!frame) return
    const blob = URL.createObjectURL(frame.frame)
    setUrl(blob)
    return () => URL.revokeObjectURL(blob)
  }, [frame])

  async function capture() {
    if (!video.current) return
    fail('')
    wait(true)
    try {
      choose(await snapshot(video.current))
      update(empty)
      save([])
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Try another front frame.')
    } finally {
      wait(false)
    }
  }

  if (!frame)
    return (
      <>
        <h2>Choose a front view</h2>
        <p>
          Find a frame with relaxed lips, both eyes open and the whole chin in view. The selected image stays
          in your private ZIP.
        </p>
        <video
          src={src}
          ref={video}
          muted
          playsInline
          controls
          preload="auto"
          className="fr-video"
          aria-label="Choose face frame"
          onError={() => fail('This clip could not be played. Try H.264 MP4.')}
        />
        {error && <p role="alert">{error}</p>}
        <div className="as-actions">
          <button onClick={cancel}>Cancel</button>
          <button className="as-primary" disabled={pending} onClick={capture}>
            <ScanFace size={16} />
            Use this frame
          </button>
        </div>
      </>
    )

  const { width, height, seconds } = frame
  let aligned, problem
  if (points.length === 5) {
    try {
      aligned = alignment({ width, height, points })
    } catch (e) {
      problem = e instanceof Error ? e.message : 'Check the marks.'
    }
  }
  function remember(before: Draft) {
    save((prev) => [...prev.slice(-49), before])
  }
  function change(before: Draft, index: number, point: Mark, advance: boolean) {
    const next = before.points.slice()
    next[index] = point
    update({
      points: next,
      active: advance && before.points.length <= index ? Math.min(index + 1, 4) : index
    })
  }
  function move(event: PointerEvent<HTMLButtonElement>, phase: 'down' | 'move' | 'up') {
    if (preview || !event.isPrimary || (phase === 'down' && event.button !== 0)) return
    const target = event.currentTarget
    const box = target.getBoundingClientRect()
    const point: Mark = [
      unit((event.clientX - box.left) / box.width),
      unit((event.clientY - box.top) / box.height)
    ]
    if (phase === 'down') {
      let index = active
      if (points.length === 5) {
        let nearest = 14
        points.forEach(([x, y], i) => {
          const distance = Math.hypot((point[0] - x) * box.width, (point[1] - y) * box.height)
          if (distance < nearest) {
            nearest = distance
            index = i
          }
        })
      }
      target.setPointerCapture(event.pointerId)
      drag.current = { index, before: draft, pointer: event.pointerId }
    }
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    change(current.before, current.index, point, phase === 'up')
    if (phase === 'up') {
      remember(current.before)
      drag.current = undefined
    }
  }
  const previous = initial?.frame === frame.frame ? initial.points : []
  const rotated = preview && aligned
  return (
    <div className="fr-editor">
      <h2>{preview ? 'Check the alignment' : 'Align your face'}</h2>
      <p role="status">
        {preview
          ? 'The worker will level this frame before measuring.'
          : active + 1 + ' of 5 · ' + labels[active] + ' · Use your screen’s left and right.'}
      </p>
      <button
        className="fr-photo"
        style={{ width: 'min(100%, ' + (39 * width) / height + 'dvh)', aspectRatio: width + ' / ' + height }}
        aria-label={preview ? 'Leveled frame' : 'Place ' + labels[active]}
        aria-describedby="fr-help"
        aria-disabled={preview}
        onPointerDown={(e) => move(e, 'down')}
        onPointerMove={(e) => move(e, 'move')}
        onPointerUp={(e) => move(e, 'up')}
        onLostPointerCapture={() => {
          if (drag.current) update(drag.current.before)
          drag.current = undefined
        }}
        onKeyDown={(e) => {
          if (preview) return
          const [x, y] = points[active] ?? guides[active]
          const delta = e.shiftKey ? 10 : 1
          const offsets: Record<string, Mark> = {
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0]
          }
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            remember(draft)
            change(draft, active, [x, y], false)
            update((prev) => ({ ...prev, active: (active + 1) % 5 }))
          } else if (Object.hasOwn(offsets, e.key)) {
            e.preventDefault()
            const [dx, dy] = offsets[e.key]
            remember(draft)
            change(draft, active, [unit(x + (dx * delta) / width), unit(y + (dy * delta) / height)], false)
          }
        }}
      >
        <span
          className="fr-plane"
          style={
            rotated
              ? {
                  transformOrigin: rotated.cx * 100 + '% ' + rotated.cy * 100 + '%',
                  transform: 'rotate(' + -rotated.roll + 'rad)'
                }
              : {}
          }
        >
          {url && <img src={url} draggable={false} alt="" />}
          {points.length >= 2 && (
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
              {[0, 2].map(
                (i) =>
                  points[i + 1] && (
                    <line
                      key={i}
                      x1={points[i][0] * 100}
                      y1={points[i][1] * 100}
                      x2={points[i + 1][0] * 100}
                      y2={points[i + 1][1] * 100}
                    />
                  )
              )}
            </svg>
          )}
          {previous.map((p, i) => (
            <span key={'old' + i} style={position(p)} className="fr-pin fr-old" />
          ))}
          {points.map((p, i) => (
            <span
              key={i}
              style={position(p)}
              className={'fr-pin' + (i === active && !preview ? ' fr-current' : '')}
            />
          ))}
          {!points[active] && <span className="fr-pin fr-guide" style={position(guides[active])} />}
        </span>
      </button>
      <div className="fr-steps">
        {labels.map((label, i) => (
          <button
            key={label}
            aria-label={label}
            title={label}
            aria-pressed={i === active}
            disabled={preview || i > points.length}
            onClick={() => update({ points, active: i })}
          >
            {points[i] && <Check size={13} />}
            {i + 1}
          </button>
        ))}
      </div>
      <p id="fr-help">
        {preview
          ? 'Frame at ' +
            seconds.toFixed(2) +
            ' s · ' +
            (((aligned?.roll ?? 0) * 180) / Math.PI).toFixed(1) +
            '° tilt corrected.'
          : 'Tap or drag a mark. Use arrows for fine adjustments and Enter to advance.'}
        {previous.length > 0 && ' White rings show saved marks.'}
      </p>
      {problem && <p role="alert">{problem}</p>}
      <div className="as-actions">
        {!preview && (
          <>
            <button
              disabled={!history.length}
              onClick={() => {
                update(history[history.length - 1])
                save(history.slice(0, -1))
              }}
            >
              <Undo2 size={15} />
              Undo
            </button>
            <button
              onClick={() => {
                choose(undefined)
                setUrl('')
              }}
            >
              <RotateCcw size={15} />
              Frame
            </button>
          </>
        )}
        <button disabled={!aligned} onClick={() => level(!preview)}>
          {preview ? 'Edit marks' : 'Preview'}
        </button>
      </div>
      <div className="as-actions">
        <button onClick={cancel}>Cancel</button>
        <button disabled={!aligned} className="as-primary" onClick={() => apply({ ...frame, points })}>
          Apply marks
        </button>
      </div>
    </div>
  )
}

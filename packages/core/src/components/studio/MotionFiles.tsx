import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Hand, Upload } from 'lucide-react'
import { handcraftClips, maxHandBytes, type HandClip } from './handcraft'
import { humanMotion, maxMotionBytes } from './humanMotion'
import type { Performance } from './motionInference'

const sides = ['Left', 'Right'] as const
type Side = (typeof sides)[number]
type Props = {
  take?: Performance
  clips: HandClip[]
  setClips: (clips: HandClip[]) => void
  disabled: boolean
  reading: boolean
  setReading: (loading: boolean) => void
  apply: (motion: Performance, focus?: Side) => void
  scanHands?: number
}

async function starterFile(name: string) {
  const response = await fetch('/assets/studio-v1/' + name, { mode: 'same-origin' })
  if (!response.ok) throw new Error('The gesture example is unavailable. Check the local Studio assets.')
  return response.arrayBuffer()
}

export function MotionFiles({ take, clips, setClips, disabled, reading, setReading, apply, scanHands }: Props) {
  const video = useRef<HTMLInputElement>(null)
  const tracking = useRef<AbortController>(undefined)
  const [progress, report] = useState('')
  const body = useRef<HTMLInputElement>(null)
  const hands = useRef<HTMLInputElement>(null)
  const [error, fail] = useState('')
  const pending = useRef(0)
  useEffect(
    () => () => {
      pending.current++
      tracking.current?.abort()
    },
    []
  )

  function layer(side: Side, clip?: HandClip) {
    if (!take) return
    const fingers = { ...take.fingers, [side]: clip }
    apply({ ...take, fingers }, clip && side)
  }

  async function open(input: { kind: 'body' | 'hands' | 'video'; file: File } | { kind: 'example' }) {
    if (reading || disabled) return
    const id = ++pending.current
    setReading(true)
    fail('')
    try {
      if (input.kind === 'example') {
        // Keep a performance the visitor has already made. Only the empty stage needs a body take.
        const [hands, xyz] = await Promise.all([
          starterFile('handcraft-gestures.glb'),
          take ? undefined : starterFile('wave.npy')
        ])
        if (pending.current !== id) return
        const bank = handcraftClips(hands)
        if (xyz) {
          const Left = bank.find((clip) => clip.name === 'Point_l')
          const Right = bank.find((clip) => clip.name === 'Wave_r')
          apply({ ...humanMotion(xyz), source: 'Sample', fingers: { Left, Right } })
        }
        setClips(bank)
        return
      }
      const { kind, file } = input
      if (kind === 'video') {
        const task = (tracking.current = new AbortController())
        report('Opening video…')
        const { videoMotion } = await import('./videoMotion')
        const motion = await videoMotion(file, task.signal, (message) => {
          if (pending.current === id && !task.signal.aborted) report(message)
        })
        if (pending.current === id && !task.signal.aborted) apply({ ...motion, fingers: take?.fingers })
        return
      }
      if (kind === 'body' && file.size > maxMotionBytes) throw new Error('Choose one 20 Hz take up to 30 seconds.')
      if (kind === 'hands' && file.size > maxHandBytes) throw new Error('Choose a Handcraft GLB up to 16 MB.')
      const buffer = await file.arrayBuffer()
      if (pending.current !== id) return
      if (kind === 'body') {
        apply({ ...humanMotion(buffer), fingers: take?.fingers })
      } else {
        const bank = handcraftClips(buffer)
        // One small export can replace one side while the other stays in the take.
        const replaced = new Set(bank.map((clip) => clip.side))
        setClips([...clips.filter((clip) => !replaced.has(clip.side)), ...bank])
        if (take) {
          const fingers = { ...take.fingers }
          for (const side of replaced) {
            const options = bank.filter((clip) => clip.side === side)
            fingers[side] = options.length === 1 ? options[0] : undefined
          }
          apply({ ...take, fingers }, bank.length === 1 ? bank[0].side : undefined)
        }
      }
    } catch (cause) {
      if (pending.current === id && !tracking.current?.signal.aborted)
        fail(cause instanceof Error ? cause.message : 'Could not read this file.')
    } finally {
      if (pending.current === id) {
        tracking.current = undefined
        report('')
        setReading(false)
      }
    }
  }

  return (
    <details className="studio-files">
      <summary>
        <Upload aria-hidden /> Import motion
        <span>
          {take?.source ?? 'Video / NPY'} · {clips.length ? clips.length + ' hand clips' : 'Handcraft'}
        </span>
        <ChevronDown aria-hidden />
      </summary>
      <div className="studio-file-body">
        <p>
          Record one performer with a fixed camera. Keep the full body and both feet visible. Use a 1–20 second MP4,
          WebM or MOV up to 80 MB. Motion is estimated locally at 20 Hz. Audio and images stay out of the take.
        </p>
        <div className="studio-choices">
          <button type="button" disabled={disabled || reading} onClick={() => video.current?.click()}>
            <Upload /> Load performance video
          </button>
          {progress && (
            <button type="button" onClick={() => tracking.current?.abort()}>
              Cancel tracking
            </button>
          )}
        </div>
        <input
          hidden
          type="file"
          ref={video}
          accept="video/mp4,video/webm,video/quicktime"
          aria-label="Body motion video"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void open({ kind: 'video', file })
          }}
        />
        {take?.video && !reading && (
          <p>
            Tracked {take.video.tracked} of {take.frames} frames.{' '}
            {take.video.repaired > 0 && <>Filled {take.video.repaired} missing frames. </>}
            Depth and foot placement are estimates. Check turns and fast gestures before exporting.
          </p>
        )}
        <p>
          Load one numeric NPY take at 20 Hz, up to 30 seconds. Use HumanML3D or MDM XYZ positions in metres for 22
          joints, or unnormalized HumanML3D <code>new_joint_vecs</code> with 263 values per frame. Files stay on this
          device.
        </p>
        <div className="studio-choices">
          {!clips.length && (
            <button type="button" disabled={disabled || reading} onClick={() => void open({ kind: 'example' })}>
              <Hand /> {take ? 'Try six gestures' : 'Try a wave'}
            </button>
          )}
          <button type="button" disabled={disabled || reading} onClick={() => body.current?.click()}>
            <Upload /> Load body NPY
          </button>
          <button type="button" disabled={disabled || reading} onClick={() => hands.current?.click()}>
            <Hand /> Load finger GLB
          </button>
        </div>
        <input
          hidden
          type="file"
          ref={body}
          accept=".npy"
          aria-label="Body motion NPY"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void open({ kind: 'body', file })
          }}
        />
        <input
          hidden
          type="file"
          ref={hands}
          accept=".glb,model/gltf-binary"
          aria-label="Handcraft finger GLB"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void open({ kind: 'hands', file })
          }}
        />
        {reading && <p role="status">{progress || 'Reading motion…'}</p>}
        {error && <p role="alert">{error}</p>}
        {!clips.length && (
          <p>Try six Handcraft gestures per hand or load hands.glb or a Finger layer export with Reference hands.</p>
        )}
        {clips.length > 0 && (
          <>
            <p>
              {take
                ? 'Each finger clip stretches to the whole take. The body controls the wrists.'
                : 'Load a body take or generate one below to animate the fingers.'}
            </p>
            {sides.map((side) => {
              const choices = clips.filter((clip) => clip.side === side)
              if (!choices.length) return null
              return (
                <label key={side}>
                  {side} fingers
                  <select
                    value={take?.fingers?.[side]?.name ?? ''}
                    disabled={!take || disabled || reading}
                    onChange={(e) =>
                      layer(
                        side,
                        choices.find((clip) => clip.name === e.target.value)
                      )
                    }
                  >
                    <option value="">Use body motion</option>
                    {choices.map((clip) => (
                      <option value={clip.name} key={clip.name}>
                        {clip.name.replace(/_[lr](_with_wrist)?$/, '')} · {Number(clip.duration.toFixed(2))} s
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
            {scanHands !== undefined && scanHands < 2 && (
              <p>Only hands with individually fitted fingers can show this motion on a scan.</p>
            )}
          </>
        )}
        {take?.source && take.source !== 'Sample' && (
          <p>Check the source motion’s sharing terms before distributing a take.</p>
        )}
      </div>
    </details>
  )
}

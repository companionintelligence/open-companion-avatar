import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { inspectRig } from './importRig'
import { captureFace, faceSample, type FaceTake } from './faceTake'
import type { Pose } from './preview'

type Props = {
  scan: NonNullable<Awaited<ReturnType<typeof inspectRig>>['scan']>
  pose: Pose
  play: (change: Partial<Pose>) => void
  download: () => void
  compact?: () => void
  exporting: boolean
}

export function ScanPerformance({ scan, pose, play, download, compact, exporting }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | undefined>(undefined)
  const [progress, report] = useState('')
  const [error, fail] = useState('')
  useEffect(() => () => task.current?.abort(), [])
  function apply(faceTake?: FaceTake) {
    fail('')
    play({ faceTake, coverage: false, view: 'Face', paused: false, expression: 'Neutral', gaze: 0, yaw: 0 })
  }
  async function track(file: File) {
    const current = new AbortController()
    task.current?.abort()
    task.current = current
    play({ paused: true })
    fail('')
    report('Opening video…')
    try {
      const result = await captureFace(file, current.signal, (message) => {
        if (!current.signal.aborted) report(message)
      })
      if (!current.signal.aborted) apply(result)
    } catch (e) {
      if (!current.signal.aborted) fail(e instanceof Error ? e.message : 'Choose a short video with one face in view.')
    } finally {
      if (task.current === current) {
        task.current = undefined
        report('')
      }
    }
  }
  return (
    <>
      {scan.splats && (
        <>
          <label className="studio-check">
            <input
              type="checkbox"
              disabled={pose.coverage}
              checked={!pose.coverage && pose.splats !== false}
              onChange={(e) => play({ splats: e.target.checked })}
            />
            Mesh-bound Gaussian detail
          </label>
          <p>Compare the view-dependent layer with the textured mesh shown in standard GLB viewers.</p>
        </>
      )}
      {scan.coverage && (
        <>
          <label className="studio-check">
            <input
              type="checkbox"
              checked={!!pose.coverage}
              onChange={(e) => play({ coverage: e.target.checked, paused: true })}
            />
            Show photo coverage
          </label>
          {pose.coverage && (
            <p>
              Teal marks three or more usable views, gold one or two, and pink none. Rotate the scan to find gaps.
              Retake weak angles with fewer obstructions. This measures colour samples on the base mesh.
            </p>
          )}
        </>
      )}
      {scan.guides > 0 && (
        <p>{scan.guides} hair guides respond to head motion. An animated GLB records their movement.</p>
      )}
      {scan.faceControls ? (
        <details className="studio-files">
          <summary>
            Facial animation
            <ChevronDown aria-hidden />
          </summary>
          <div className="studio-file-body">
            <p>
              Try a gaze, expression or voice sample. For a performance, choose a 1–20 second video of one face looking
              toward the camera. Processing stays on this device.
            </p>
            {!pose.faceTake && (
              <label className="studio-slider">
                <span>
                  Gaze<span>{Math.round((pose.gaze ?? 0) * 100)}%</span>
                </span>
                <input
                  type="range"
                  aria-label="Gaze"
                  min="-1"
                  max="1"
                  step=".05"
                  value={pose.gaze ?? 0}
                  onChange={(e) => play({ view: 'Face', gaze: e.target.valueAsNumber })}
                />
              </label>
            )}
            <input
              type="file"
              hidden
              accept="video/*"
              aria-label="Face performance video"
              ref={picker}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void track(file)
              }}
            />
            <div className="studio-choices">
              {progress ? (
                <button type="button" onClick={() => task.current?.abort()}>
                  Cancel tracking
                </button>
              ) : (
                <>
                  <button type="button" disabled={exporting} onClick={() => picker.current?.click()}>
                    Load facial video
                  </button>
                  <button type="button" disabled={exporting} onClick={() => apply(faceSample())}>
                    Try face sample
                  </button>
                </>
              )}
            </div>
            {progress && <p role="status">{progress}</p>}
            {error && <p role="alert">{error}</p>}
            {pose.faceTake && (
              <>
                <p role="status">
                  Face · {pose.faceTake.duration.toFixed(2)} s · {pose.faceTake.observed} of{' '}
                  {pose.faceTake.frames.length} samples. Body exports include this face, trimmed or held to match. Audio
                  stays out of the GLB.
                  {compact && ' Compact also records the folds for viewers with animated morph targets.'}
                </p>
                <div className="studio-choices">
                  <button type="button" disabled={exporting || !!progress} onClick={download}>
                    Download facial animation GLB
                  </button>
                  {compact && (
                    <button type="button" disabled={exporting || !!progress} onClick={compact}>
                      Download compact face and cloth GLB
                    </button>
                  )}
                  <button type="button" disabled={exporting || !!progress} onClick={() => apply()}>
                    Clear facial animation
                  </button>
                </div>
              </>
            )}
          </div>
        </details>
      ) : (
        <p>This scan has no facial controls. Try a sharper front view with open eyes and relaxed lips.</p>
      )}
    </>
  )
}

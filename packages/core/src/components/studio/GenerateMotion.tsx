import { useEffect, useRef, useState } from 'react'
import { Download, Sparkles } from 'lucide-react'
import type { TakeReview } from './takeReview'
import { MotionFiles } from './MotionFiles'
import type { HandClip } from './handcraft'
import { forWorker } from '../../services/downloads'
import { planMotion, type Goal } from './motionPlan'
import type { Performance } from './motionInference'
import type { Pose } from './preview'

const modelFiles = ['/assets/studio-v1/motion-0.bin', '/assets/studio-v1/motion-1.bin']

function timing(goal: Goal, ticks: number) {
  const items = [ticks / 10 + ' s']
  if (goal.planted) items.push('feet planted')
  const { vertical, strike, arms, steps } = goal
  if (steps) {
    const { turn, metres, bearing = 0 } = goal
    const side = bearing < 0 ? 'right' : 'left'
    const direction =
      Math.abs(Math.sin(bearing)) > 0.5
        ? Math.abs(Math.cos(bearing)) < 0.01
          ? side
          : (Math.cos(bearing) > 0 ? 'forward ' : 'back ') + side
        : Math.cos(bearing) > 0
          ? 'forward'
          : 'back'
    let distance =
      turn !== undefined
        ? Math.round((Math.abs(turn) * 180) / Math.PI) + '° ' + (turn < 0 ? 'right' : 'left')
        : metres
          ? Number(metres.toFixed(3)) + ' m ' + direction
          : 'in place'
    if (goal.arc)
      distance +=
        ' arc · ' +
        Number(goal.arc.radius.toFixed(3)) +
        ' m radius · ' +
        Number(goal.arc.length.toFixed(3)) +
        ' m travel'
    if (goal.arc?.facing === 'inward') distance += ' · facing the center'
    if (goal.arc?.facing === 'outward') distance += ' · facing away from the center'
    const gait = steps.gait === 'run' ? ' running' : steps.gait === 'jog' ? ' jogging' : steps.march ? ' marching' : ''
    items.push(steps.count + gait + (steps.count === 1 ? ' step ' : ' steps ') + distance, steps.first + ' foot first')
    if (steps.speed) items.push(Number(steps.speed.toFixed(3)) + ' m/s')
    if (steps.cadence) items.push(steps.cadence + ' steps/min')
  }
  if (goal.jump) {
    const { count, direction, distance, metres } = goal.jump
    const each = count > 1 ? ' each' : ''
    items.push(
      count + (count === 1 ? ' jump' : ' jumps'),
      distance ? Math.round(distance * 100) + ' cm ' + direction + each : 'in place',
      Math.round(metres * 100) + ' cm clearance'
    )
    if (goal.turn)
      items.push(
        Math.round((Math.abs(goal.turn) * 180) / (Math.PI * count)) + '° ' + (goal.turn < 0 ? 'right' : 'left') + each
      )
  }
  if (vertical) {
    const movement = vertical.action + (vertical.count === 1 ? '' : 's')
    const measure = vertical.action === 'jump' ? 'clearance' : 'depth'
    items.push(`${vertical.count} ${movement} · ${Math.round(vertical.metres * 100)} cm ${measure}`)
  }
  if (strike) {
    const action = strike.action + (strike.count === 1 ? '' : strike.action === 'kick' ? 's' : 'es')
    const side = strike.alternate ? 'alternating' : strike.side
    items.push(`${strike.count} ${side} ${action}` + (strike.alternate ? ', ' + strike.side + ' first' : ''))
  }
  for (const { action, side, count, window, direction } of arms ?? []) {
    const when = window ? ' (' + window.edge + ' ' + (window.seconds ? window.seconds + ' s' : 'half') + ')' : ''
    const label = {
      point: 'point ' + direction,
      thumbsUp: 'thumbs up',
      thumbsDown: 'thumbs down',
      peace: 'peace sign',
      fist: 'fist',
      open: 'open palm',
      punch: 'punch',
      reach: 'reach',
      wave: 'wave',
      raise: 'raise'
    }[action]
    items.push(side + ' hand ' + label + (count === 1 ? '' : ' ×' + count) + when)
  }
  return items.join(' · ')
}

type Props = {
  visible: boolean
  active?: Performance
  play: (patch: Partial<Pose>) => void
  download: (motion: Performance, format: 'live' | 'baked' | 'compact' | 'html') => void
  live: boolean
  exporting: boolean
  review?: TakeReview
  inspect: (point: TakeReview['closest'][number]) => void
  scanHands?: number
}

export function GenerateMotion({
  visible,
  active,
  play,
  download,
  exporting,
  live,
  scanHands,
  review,
  inspect
}: Props) {
  const [prompt, describe] = useState('A person does jumping jacks')
  const [seconds, length] = useState(4)
  const [precise, setPrecise] = useState(true)
  const [take, showTake] = useState('')
  let plan: ReturnType<typeof planMotion> | undefined
  let issue = ''
  try {
    plan = planMotion(prompt, seconds)
  } catch (e) {
    if (prompt.trim() && e instanceof Error) issue = e.message
  }
  const valid = !!plan
  const [busy, wait] = useState(false)
  const [result, setResult] = useState<Performance>()
  const [error, fail] = useState('')
  const [clips, setClips] = useState<HandClip[]>([])
  const [reading, setReading] = useState(false)
  const worker = useRef<Worker>(undefined)
  const stop = () => {
    worker.current?.terminate()
    worker.current = undefined
  }
  useEffect(() => {
    if (!visible) {
      wait(false)
      setReading(false)
    }
    return stop
  }, [visible])

  const preview = (generated: Performance, focus?: 'Left' | 'Right') => {
    fail('')
    setResult(generated)
    play({
      generated,
      coverage: false,
      action: 'Idle',
      view: focus ? `${focus} hand` : 'Body',
      yaw: focus === 'Left' ? 35 : focus === 'Right' ? -35 : 0,
      expression: 'Neutral',
      paused: false
    })
  }
  const generate = () => {
    if (busy || reading || exporting) return
    const failed = () => {
      stop()
      fail(
        'Motion generation failed. Check the local model files and available memory, then try a simpler description.'
      )
      wait(false)
    }
    fail('')
    showTake('')
    wait(true)
    try {
      const ready = !!worker.current
      const task = (worker.current ??= new Worker(new URL('./motion.worker.ts', import.meta.url), { type: 'module' }))
      task.onerror = task.onmessageerror = failed
      task.onmessage = ({ data }: MessageEvent<Performance | { current: number; total: number } | null>) => {
        if (task !== worker.current) return
        if (!data) return failed()
        if ('current' in data) {
          showTake('Generating take ' + data.current + ' of ' + data.total + '…')
          return
        }
        preview({ ...data, fingers: result?.fingers })
        wait(false)
      }
      const request = { prompt: prompt.trim(), seconds, precise, seed: Math.floor(Math.random() * 2147483647) }
      const model = ready ? undefined : forWorker(modelFiles)
      if (!model) task.postMessage(request)
      else
        void model.then(
          (files) => task === worker.current && task.postMessage({ ...request, model: files }),
          () => {
            if (task !== worker.current) return
            stop()
            fail('This needs the motion model. Choose Generate again to download it.')
            wait(false)
          }
        )
    } catch {
      failed()
    }
  }
  if (!visible) return null
  return (
    <>
      <MotionFiles
        take={result}
        clips={clips}
        setClips={setClips}
        apply={preview}
        reading={reading}
        setReading={(pending) => {
          if (pending) play({ paused: true })
          setReading(pending)
        }}
        disabled={busy || exporting}
        scanHands={scanHands}
      />
      {review && active && active === result && !busy && !reading && (
        <section className="studio-measures" aria-label="Motion measurements">
          <div>
            <strong>
              {result.source ?? 'Generated'} · {result.frames / result.fps} s
            </strong>
            <span>Hip path {review.bodyPath.toFixed(2)} m</span>
          </div>
          <p>Pause at the smallest joint gap</p>
          {review.closest.map((point) => (
            <button key={point.view} type="button" onClick={() => inspect(point)}>
              <span>{point.view === 'Body' ? 'Wrists' : point.view.split(' ')[0] + ' thumb and index'}</span>
              <b>{Math.round(point.gap * 1000)} mm</b>
              <time>{point.at.toFixed(2)} s</time>
            </button>
          ))}
        </section>
      )}
      {result && !busy && !reading && (
        <section className="studio-tool" aria-label="Take export">
          <div className="studio-choices">
            {active !== result && (
              <button type="button" onClick={() => preview(result)}>
                Play last take
              </button>
            )}
            {live && (
              <>
                <button type="button" onClick={() => download(result, 'compact')} disabled={exporting}>
                  <Download /> Download compact GLB
                </button>
                <button type="button" onClick={() => download(result, 'live')} disabled={exporting}>
                  <Download /> Download live GLB
                </button>
                <button type="button" onClick={() => download(result, 'html')} disabled={exporting}>
                  <Download /> Download live HTML
                </button>
              </>
            )}
            <button type="button" onClick={() => download(result, 'baked')} disabled={exporting}>
              <Download />
              Download animated GLB
            </button>
          </div>
          <p>
            Last take · {result.source && result.source + ' · '}
            {result.frames / result.fps} s
            {result.starts.length > 2 ? ' · ' + (result.starts.length - 1) + ' actions' : ''}. Preview stays centered.
            Files include travel.{' '}
            {live &&
              'Compact GLB replays up to eight shapes per garment. Animated GLB records more detail. Both need animated morph targets and keep the cloth rig. Live GLB responds to new motion in compatible viewers. Live HTML runs the solver offline.'}
          </p>
        </section>
      )}
      <section className="studio-tool" aria-label="Text to motion">
        <label>
          Describe a movement
          <input
            type="text"
            value={prompt}
            maxLength={240}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => describe(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && valid) generate()
            }}
          />
        </label>
        <p>
          Use “while” for simultaneous movements and “then” for up to four actions. Try “Walk a 90 degree arc left with
          a 2 m radius in 8 steps for 4s then jog in place while giving a left thumbs up for 2s”. Count the final
          landing that brings both feet level.
        </p>
        <div className="studio-choices">
          <select
            aria-label="Duration in seconds"
            value={plan?.locked ? plan.total / 10 : seconds}
            disabled={busy || plan?.locked}
            onChange={(e) => length(Number(e.target.value))}
          >
            {plan?.locked && plan.total % 10 !== 0 && <option value={plan.total / 10}>{plan.total / 10} sec</option>}
            {Array.from({ length: 10 }, (_, i) => (
              <option value={i + 1} key={i}>
                {i + 1} sec
              </option>
            ))}
          </select>
          {busy ? (
            <button
              type="button"
              onClick={() => {
                stop()
                wait(false)
              }}
            >
              Cancel generation
            </button>
          ) : (
            <button type="button" onClick={generate} disabled={!valid || reading || exporting}>
              <Sparkles />
              Generate motion
            </button>
          )}
        </div>
        <label className="studio-check">
          <input type="checkbox" checked={precise} disabled={busy} onChange={(e) => setPrecise(e.target.checked)} />
          Compare three takes
        </label>
        <p>
          SprongMotion runs on this device.{' '}
          {precise ? 'Compares direction, timing, reach, footwork and model confidence.' : 'Generates one quick take.'}
        </p>
        {issue && <p role="alert">{issue}</p>}
        {plan &&
          (plan.locked ||
            plan.ticks.length > 1 ||
            plan.goals.some((g) => g.vertical || g.jump || g.strike || g.arms || g.planted)) && (
            <p>
              {plan.locked ? 'Timing from prompt' : 'Timing'} ·{' '}
              {plan.ticks.map((t, i) => timing(plan.goals[i], t)).join(' → ')}
            </p>
          )}
        {busy && <p role="status">{take || 'Loading the local motion model (33 MB)…'}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </>
  )
}

import { useCallback, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import './thumbstick.css'

type Steer = (right: number, forward: number) => void
type Grip = { pointer?: number; steer: Steer; moving: boolean }
const arrows = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']

/** A drag belongs to the character it started on, even if the cast changes mid-drag. */
export function Thumbstick({ name, steer }: { name: string; steer: Steer }) {
  const pad = useRef<HTMLDivElement>(null)
  const grip = useRef<Grip | null>(null)
  const keys = useRef(new Set<string>())

  const release = useCallback(() => {
    const held = grip.current
    if (!held) return
    grip.current = null
    keys.current.clear()
    pad.current?.removeAttribute('data-active')
    pad.current?.style.removeProperty('--stick-offset')
    if (held.moving) held.steer(0, 0)
  }, [])

  useLayoutEffect(() => {
    const visibility = () => {
      if (document.hidden) release()
    }
    window.addEventListener('blur', release)
    window.addEventListener('resize', release)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', release)
      window.removeEventListener('resize', release)
      document.removeEventListener('visibilitychange', visibility)
      release()
    }
  }, [name, release])

  const push = (right: number, forward: number) => {
    const held = grip.current
    if (!held || !pad.current) return
    // Let a thumb settle before engaging. Once it moves, keep the smaller
    // walking dead zone so tiny adjustments don't repeatedly start and stop.
    const idle = Math.hypot(right, forward) < (held.moving ? 0.15 : 0.22)
    if (idle || Math.abs(right) < Math.abs(forward) * 0.09) right = 0
    if (idle || Math.abs(forward) < Math.abs(right) * 0.09) forward = 0
    const length = Math.hypot(right, forward)
    const scale = Math.max(1, length)
    const x = right / scale
    const y = forward / scale
    pad.current.setAttribute('data-active', '')
    pad.current.style.setProperty('--stick-offset', `translate(${x * 75}%, ${-y * 75}%)`)
    const moving = !!(x || y)
    if (!moving && !held.moving) return
    held.moving = moving
    held.steer(x, y)
  }
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (grip.current?.pointer !== event.pointerId) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    // Cap diameter is 38% of the pad and it travels 75% of its own width.
    const travel = Math.max(1, width * 0.38 * 0.75)
    push((event.clientX - left - width / 2) / travel, (top + height / 2 - event.clientY) / travel)
  }
  const lift = (event: PointerEvent<HTMLDivElement>) => {
    if (grip.current?.pointer === event.pointerId) release()
  }

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!arrows.includes(event.key)) return
    const held = keys.current
    if (event.type === 'keydown') {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      if (grip.current?.pointer !== undefined || event.repeat) return
      grip.current ??= { steer, moving: false }
      held.add(event.key)
    } else if (!held.delete(event.key)) return
    if (!held.size) return release()
    push(
      Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft')),
      Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'))
    )
  }

  return (
    <div
      ref={pad}
      className="touch-thumbstick"
      role="group"
      aria-roledescription="joystick"
      aria-label={`Move ${name}`}
      aria-description="Drag or hold the arrow keys to walk. Release to stop."
      tabIndex={0}
      onPointerDown={(event) => {
        if (grip.current || event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        grip.current = { pointer: event.pointerId, steer, moving: false }
        drag(event)
      }}
      onPointerMove={drag}
      onPointerUp={lift}
      onPointerCancel={lift}
      onLostPointerCapture={lift}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={key}
      onKeyUp={key}
      onBlur={() => {
        if (keys.current.size) release()
      }}
    >
      <svg
        aria-hidden
        viewBox="0 0 100 100"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M45 13 50 8 55 13 M87 45 92 50 87 55 M55 87 50 92 45 87 M13 55 8 50 13 45" />
      </svg>
    </div>
  )
}

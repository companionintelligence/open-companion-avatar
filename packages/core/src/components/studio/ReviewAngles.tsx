import { useState } from 'react'
import type { ViewCheck } from './scanChecks'

export function ReviewAngles({ checks, inspect }: { checks: ViewCheck[]; inspect: (angle: number) => void }) {
  const weakest = checks.reduce((a, v, i) => (v.overlap < checks[a].overlap ? i : a), 0)
  const [active, setActive] = useState(weakest)
  const select = (i: number) => {
    setActive(i)
    inspect(checks[i].angle)
  }
  return (
    <details
      className="studio-review"
      onToggle={(e) => {
        // A queued toggle can arrive after the first explicit selection.
        if (e.currentTarget.open) inspect(checks[active].angle)
      }}
    >
      <summary>Review capture angles</summary>
      <p>
        Silhouette overlap compares the reconstructed outline with each capture. Low overlap can mean a pose change,
        cropping or a missed outline. It does not measure likeness.
      </p>
      <div className="studio-choices">
        <select aria-label="Capture angle" value={active} onChange={(e) => select(Number(e.target.value))}>
          {checks.map(({ overlap, angle }, i) => (
            <option key={i} value={i}>
              View {i + 1} · {Math.round((angle + 360) % 360)}° · {Math.round(100 * overlap)}%
            </option>
          ))}
        </select>
        <button type="button" onClick={() => select(weakest)}>
          Inspect weakest view
        </button>
      </div>
    </details>
  )
}

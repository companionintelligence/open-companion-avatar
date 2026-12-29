import { useState } from 'react'
import { InsideVisit } from './InsideVisit'
import type { Plan, Point } from '../../services/memory/guideChannel'
import type { Visit } from '../../services/memory/spatialVisits'

// Never combine independent walk coordinates with the reviewed room frame.
export function VisitStage({ visit, plan, focus }: { visit: Visit; plan?: Plan; focus?: string | null }) {
  const [turn, setTurn] = useState(0)
  const [points, setPoints] = useState(false)
  const [inside, setInside] = useState(false)
  if (inside && plan) return <InsideVisit key={visit.visitId} plan={plan} exit={() => setInside(false)} />
  const floor = !points && plan
  const marks = visit.objects.filter((o) => o.confirmed && o.positionM && visit.aligned).slice(0, 128)
  const vertices: Point[] = floor ? floor.outlines.flat() : marks.map((o) => [o.positionM![0], o.positionM![2]])
  const angle = (turn * Math.PI) / 180
  const extent = (axis: 0 | 1) => {
    const values = vertices.length ? vertices.map((p) => p[axis]) : [0]
    const min = Math.min(...values),
      max = Math.max(...values)
    return { center: (min + max) / 2, size: max - min }
  }
  const u = extent(0),
    v = extent(1)
  const scale = 180 / Math.max(Math.hypot(u.size, v.size), 0.001)
  const xy = ([a, b]: Point, lift = 0): Point => {
    const x = (a - u.center) * scale,
      z = (b - v.center) * scale
    return [
      120 + x * Math.cos(angle) - z * Math.sin(angle),
      100 + (x * Math.sin(angle) + z * Math.cos(angle)) * 0.69 - lift
    ]
  }
  const mapLabel = floor ? 'Observed floor fragments' : 'Reviewed landmarks'
  return (
    <div className="talk-map">
      <svg viewBox="0 0 240 190" role="img" aria-label={mapLabel}>
        <defs>
          <pattern id="visitGrid" width="20" height="14" patternUnits="userSpaceOnUse" patternTransform="skewX(-26)">
            <path d="M20 0H0V14" fill="none" stroke="currentColor" strokeOpacity=".19" strokeWidth=".6" />
          </pattern>
        </defs>
        <rect width="240" height="190" fill="url(#visitGrid)" rx="15" />
        {floor ? (
          <>
            {floor.outlines.map((p, i) => (
              <polygon
                key={i}
                points={p.map((x) => xy(x).join(',')).join(' ')}
                fill="#357e82"
                fillOpacity=".58"
                stroke="#96f6e8"
                strokeWidth="1.3"
              />
            ))}
            {floor.walls.map(([a, b, c, d], i) => (
              <polygon
                key={i}
                points={[xy([a, b]), xy([c, d]), xy([c, d], 16), xy([a, b], 16)].map((p) => p.join(',')).join(' ')}
                fill="#b5e5ee"
                fillOpacity=".32"
                stroke="#d2f4fa"
                strokeWidth=".8"
              />
            ))}
            {floor.openings.map(([a, b, c, d], i) => (
              <polyline
                key={i}
                points={[xy([a, b]), xy([c, d])].map((p) => p.join(',')).join(' ')}
                stroke="#ffcf94"
                strokeWidth="2.5"
              />
            ))}
          </>
        ) : (
          marks.map((o, i) => {
            const [x, y] = xy([o.positionM![0], o.positionM![2]])
            const active = focus === o.objectId
            return (
              <g key={o.objectId} transform={'translate(' + x + ',' + y + ')'}>
                <title>{o.label}</title>
                <ellipse rx={active ? 20 : 12} ry={active ? 13 : 7} stroke="#7be4d0" fill="#78e2cf44" />
                <path d="M0 0V-18" stroke="#a1eee7" />
                <circle cy="-19" r="10" fill={active ? '#ffdc96' : '#baf8f1'} />
                <text textAnchor="middle" y="-15" fontSize="11" fill="#113538" fontWeight="700">
                  {i + 1}
                </text>
              </g>
            )
          })
        )}
      </svg>
      <div className="talk-map-nav">
        {floor && (
          <button type="button" onClick={() => setInside(true)}>
            Step inside
          </button>
        )}
        <button type="button" aria-label="Rotate view" onClick={() => setTurn((t) => (t + 30) % 360)}>
          ↻
        </button>
        {plan ? (
          <button type="button" onClick={() => setPoints((p) => !p)}>
            {floor ? 'View points' : 'View plan'}
          </button>
        ) : (
          <span>{marks.length ? 'Room points' : 'No positions'}</span>
        )}
      </div>
      <span className="talk-map-label">
        {floor ? 'Scan outline · tracking uncertain' : 'Point positions · top view'}
      </span>
    </div>
  )
}

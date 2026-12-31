import { useState } from 'react'
import type { Plan, Point } from '../../services/memory/guideChannel'

import { viewpoints, project } from './visitProjection'

export function InsideVisit({ plan, exit }: { plan: Plan; exit: () => void }) {
  const [step, setStep] = useState(0)
  const [turn, setTurn] = useState(0)
  const stops = viewpoints(plan)
  if (!stops.length)
    return (
      <div className="talk-map">
        No interior viewpoint.
        <button type="button" onClick={exit}>
          View plan
        </button>
      </div>
    )
  const [x, y] = stops[step % stops.length]
  const angle = (turn * Math.PI) / 8
  const camera = ([u, v]: Point, h: number): [number, number, number] => [
    (u - x) * Math.cos(angle) - (v - y) * Math.sin(angle),
    h - 1.45,
    (u - x) * Math.sin(angle) + (v - y) * Math.cos(angle)
  ]
  const faces = (segments: Plan['walls'], height: number) =>
    segments
      .map(([a, b, c, d]) => {
        const vertices = [camera([a, b], 0), camera([c, d], 0), camera([c, d], height), camera([a, b], height)]
        return { shape: project(vertices), depth: vertices[0][2] + vertices[1][2] }
      })
      .sort((a, b) => b.depth - a.depth)
  return (
    <div className="talk-inside">
      <svg
        viewBox="0 0 500 280"
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Perspective sketch from this record’s floor outline"
      >
        <defs>
          <linearGradient id="wallTint" x2="0" y2="1">
            <stop stopColor="#4c858a" />
            <stop offset="1" stopColor="#153645" />
          </linearGradient>
          <pattern id="insideHatch" width="14" height="14" patternUnits="userSpaceOnUse">
            <path d="M0 14L14 0" stroke="#b4ffed" strokeOpacity=".14" />
          </pattern>
        </defs>
        <rect width="500" height="280" fill="#102733" />
        <path d="M0 122H500V280H0Z" fill="#1b4151" />
        {plan.outlines.map((outline, i) => (
          <polygon
            key={i}
            points={project(outline.map((p) => camera(p, 0)))}
            fill="url(#insideHatch)"
            stroke="#a0efdb"
          />
        ))}
        {faces(plan.walls, 2.5).map(({ shape }, i) =>
          shape ? (
            <polygon
              key={i}
              points={shape}
              stroke="#95ded4"
              strokeOpacity=".72"
              fill="url(#wallTint)"
              fillOpacity=".67"
            />
          ) : null
        )}
        {faces(plan.openings, 2).map(({ shape }, i) =>
          shape ? (
            <polygon key={i} points={shape} stroke="#ffc67a" strokeDasharray="6 4" fill="#ffc67a" fillOpacity=".08" />
          ) : null
        )}
      </svg>
      <div className="talk-inside-controls">
        <small>Scan sketch · estimated</small>
        <button type="button" aria-label="Look left" onClick={() => setTurn((t) => t - 1)}>
          ←
        </button>
        <button type="button" aria-label="Look right" onClick={() => setTurn((t) => t + 1)}>
          →
        </button>
        {stops.length > 1 && (
          <button type="button" onClick={() => setStep((s) => s + 1)}>
            View {1 + (step % stops.length)}/{stops.length} ›
          </button>
        )}
        <button type="button" onClick={exit}>
          View plan
        </button>
      </div>
    </div>
  )
}

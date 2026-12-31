import { useEffect, useState } from 'react'
import { Download, MapPin, Users } from 'lucide-react'
import type { Cast } from '@ci-avatar/core'
import { dropsDownloads } from '../lib/saveFile'
import type { Display, Ensemble } from './ensemble'

function save(company: Ensemble) {
  const log = company.rehearsal()
  const url = URL.createObjectURL(new Blob([JSON.stringify(log, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = log.scene + '-rehearsal.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}

export function Rehearsal({
  company,
  cast,
  state,
  xr
}: {
  xr?: import('@react-three/xr').XRStore | null
  company: Ensemble
  cast: Cast
  state: Display
}) {
  const [role, choose] = useState<0 | 1>(0)
  const [vr, allow] = useState(false)
  const [problem, setProblem] = useState(false)
  useEffect(() => {
    let active = true
    if (xr)
      void navigator.xr
        ?.isSessionSupported('immersive-vr')
        .then((ok) => {
          if (active) allow(ok)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [xr])
  const person = cast.people[role]
  const { moves, inspect, follow } = company.directions
  const { inspection } = state
  const items = role ? inspect : moves
  return (
    <div className="cast-rehearsal">
      <div className="cast-select" role="group" aria-label="Direction">
        <button aria-pressed={!role} onClick={() => choose(0)}>
          Stage actions
        </button>
        <button aria-pressed={!!role} onClick={() => choose(1)}>
          Send {cast.people[1].name}
        </button>
      </div>
      <div className="cast-brief">
        <strong>
          {person.name} · {person.role}
        </strong>
        <p>{person.personality}</p>
        {role === 1 ? (
          <p>Choose a place for {person.name} to investigate independently.</p>
        ) : (
          <p>Cue the lead avatar. Manual cues pause automatic dialogue.</p>
        )}
      </div>
      <div className="cast-tools">
        {items.map((item) => (
          <button key={item.id} onClick={item.run}>
            {role === 1 && <MapPin size={14} aria-hidden />}
            {item.label}
          </button>
        ))}
      </div>
      {!items.length && (
        <p>
          {role ? 'Travel to the second location to assign an inspection.' : 'Waiting for this movement to finish.'}
        </p>
      )}
      {inspection && (
        <div className="cast-found" role="status">
          <b>
            {cast.people[1].name} · {inspection.label}
          </b>
          <p>{inspection.text || 'On the way…'}</p>
          <button onClick={follow.run}>
            <Users size={16} aria-hidden /> Regroup
          </button>
        </div>
      )}
      <div className="cast-brief">
        {vr && xr && (
          <button
            onClick={() => {
              setProblem(false)
              void xr.enterVR().catch(() => setProblem(true))
            }}
          >
            Enter VR with cast
          </button>
        )}
        {problem && <p role="alert">Couldn’t enter VR. Check headset access and try again.</p>}
        {!dropsDownloads() && (
          <>
            <button onClick={() => save(company)}>
              <Download size={15} aria-hidden /> Save rehearsal
            </button>
            <p>Downloads cast, decisions and up to 160 recent events from this visit, including your words, as JSON.</p>
          </>
        )}
      </div>
    </div>
  )
}

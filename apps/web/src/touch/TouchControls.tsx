import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Footprints,
  Hand,
  LocateFixed,
  MapPin,
  MessageCircle,
  Square,
  UserRound,
  X
} from 'lucide-react'
import {
  availableBeats,
  direct,
  guestFor,
  hasJourney,
  isDiorama,
  StageState,
  type Cast,
  type SceneSpec,
  type TouchDrive,
  type TouchRole
} from '@ci-avatar/core'
import type { Action, Point } from '@ci-avatar/engine/walk'
import type { Ensemble } from '../ensemble/ensemble'
import { Thumbstick } from './Thumbstick'
import './touch.css'

type Props = {
  drive: TouchDrive
  scene: SceneSpec
  name: string
  cast?: Cast
  company?: Ensemble
  explore?: () => void
}

export function TouchControls({ drive, scene, name, cast, company, explore }: Props) {
  const [role, choose] = useState<TouchRole>(0)
  const [menu, open] = useState(false)
  const [manual, setManual] = useState(false)
  const [grip, resetGrip] = useState(0)
  const [places, showPlaces] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const world = isDiorama(scene.id)
  const actors = {
    0:
      !world && cast && (company || cast.people[0].name === name)
        ? cast.people[0]
        : { name, role: 'Your companion' },
    1: cast?.people[1],
    2: company && hasJourney(scene) && guestFor(scene.id),
    3: world && cast?.people[0]
  }
  const person = actors[role] || actors[0]

  const close = () => {
    open(false)
    showPlaces(false)
  }
  const release = () => {
    if (drive.manual) resetGrip((n) => n + 1)
    drive.release()
    setManual(false)
    close()
  }
  const select = (next: TouchRole) => {
    if (next !== drive.role) {
      if (drive.manual) drive.stop()
      release()
      drive.role = next
      choose(next)
    }
    showPlaces(false)
    open(true)
  }

  // A drag owns the actor until release. A later story cue can reclaim the
  // actor mid-drag, so never start another walk from a stale pointer move.
  const take = () => {
    close()
    if (!drive.manual) {
      if (company) company.pause()
      else if (StageState.get().busy || StageState.get().gesturing) direct({ do: 'stop' })
      if (drive.role === 1 && company?.show.station) company.directions.follow.run()
      explore?.()
      setManual(true)
    }
    return drive.take()
  }
  const walk = (at: Point) => {
    take()
    drive.go(at)
  }
  const steer = (right: number, forward: number) => {
    if (drive.role !== role) return
    const input = right || forward ? (drive.manual ?? take()) : drive.manual
    if (!input) return
    if (right || forward) input.target = undefined
    input.right = right
    input.forward = forward
  }
  const cue = (actions: Action | Action[]) => {
    release()
    company?.pause()
    direct(actions)
  }
  const visit = (id: string, at: Point) => {
    if (role === 1 && company) {
      const inspection = company.directions.inspect.find((item) => item.id === 'inspect-' + id)
      if (inspection) {
        release()
        inspection.run()
        return
      }
    }
    walk(at)
  }
  const interact = (action: Action) => {
    if (!role) return cue(action)
    // Supporting actors walk to the item's standing point. Only the lead
    // has hands wired to collect, use and hand over story props.
    if ('what' in action) {
      const thing = scene.stage.things.find((item) => item.id === action.what)
      if (thing?.stand) return visit(thing.id, thing.stand)
    }
    select(role)
    showPlaces(true)
  }

  useLayoutEffect(() => {
    drive.select = select
    drive.walk = walk
    drive.interact = interact
    if (company) company.releaseTouch = release
    return () => {
      drive.select = drive.walk = drive.interact = undefined
      if (company) company.releaseTouch = undefined
    }
  })
  useLayoutEffect(() => {
    const stop = () => {
      if (drive.manual) drive.stop()
    }
    const visibility = () => {
      if (document.hidden) stop()
    }
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', visibility)
      stop()
      drive.release()
      drive.role = 0
    }
  }, [drive])

  useEffect(() => {
    if (!menu) return
    panel.current?.focus({ preventScroll: true })
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
        trigger.current?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [menu])

  const others = ([0, 3, 1, 2] as const).filter((id) => actors[id] && drive.position(id))
  const targets = scene.stage.things.flatMap(({ id, label, stand }) =>
    stand ? [{ id, label, run: () => visit(id, stand) }] : []
  )
  // A manual cue can interrupt a walk or greeting.
  const actions = role
    ? targets
    : availableBeats(scene, { ...StageState.get(), busy: false, gesturing: false })
        .filter((b) => b.actions.length && b.key !== 'wave')
        .map((b) => ({ id: b.key, label: b.label, run: () => cue(b.actions) }))

  return (
    <div className="touch-controls" data-manual={manual || undefined} data-role={role}>
      <div className="touch-stick">
        <Thumbstick key={role + '/' + grip} name={person.name} steer={steer} />
      </div>
      <div className="touch-buttons">
        {manual && (
          <button
            type="button"
            className="touch-stop"
            aria-label={`Stop ${person.name}`}
            onClick={() => {
              resetGrip((n) => n + 1)
              drive.stop()
            }}
          >
            <Square size={15} fill="currentColor" aria-hidden />
          </button>
        )}
        <button
          type="button"
          ref={trigger}
          className="touch-person"
          aria-expanded={menu}
          aria-label={`Interact with ${person.name}`}
          aria-haspopup="dialog"
          onClick={() => (menu ? close() : select(role))}
        >
          <UserRound size={18} aria-hidden />
          <span>{person.name}</span>
          <ChevronDown size={15} aria-hidden />
        </button>
      </div>
      {menu && (
        <section
          className="touch-menu"
          role="dialog"
          tabIndex={-1}
          ref={panel}
          aria-label={`Actions for ${person.name}`}
        >
          <header>
            {places && (
              <button type="button" onClick={() => showPlaces(false)} aria-label="Back to actions">
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <strong>{person.name}</strong>
              <small>{person.role}</small>
            </div>
            <button
              type="button"
              aria-label="Close actions"
              onClick={() => {
                close()
                trigger.current?.focus({ preventScroll: true })
              }}
            >
              <X size={19} />
            </button>
          </header>
          {places ? (
            <div className="touch-places">
              {actions.map((item) => (
                <button type="button" key={item.id} onClick={item.run}>
                  <MapPin size={16} aria-hidden />
                  {item.label}
                </button>
              ))}
            </div>
          ) : (
            <>
              {others.length > 1 && (
                <div className="touch-cast" role="group" aria-label="Select character">
                  {others.map((id) => {
                    const actor = actors[id]
                    return (
                      actor && (
                        <button type="button" key={id} onClick={() => select(id)} aria-pressed={role === id}>
                          {actor.name}
                        </button>
                      )
                    )
                  })}
                </div>
              )}
              <div className="touch-options">
                <button type="button" className="touch-take" onClick={() => take()}>
                  <Footprints size={18} aria-hidden />
                  Manual move
                </button>
                {role === 0 && (
                  <button type="button" onClick={() => cue({ do: 'perform', move: 'wave' })}>
                    <Hand size={17} aria-hidden />
                    Wave
                  </button>
                )}
                {actions.length > 0 && (
                  <button type="button" onClick={() => showPlaces(true)}>
                    <MapPin size={17} aria-hidden />
                    {role ? 'Visit a spot' : 'Scene actions'}
                  </button>
                )}
                {company && (role !== 0 || !world) && (
                  <button
                    type="button"
                    onClick={() => {
                      release()
                      void company.act('visitor', person.name + ', what should we do next?')
                    }}
                  >
                    <MessageCircle size={17} aria-hidden />
                    Ask what’s next
                  </button>
                )}
                {role === 2 &&
                  company?.guestCues.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => {
                        release()
                        item.run()
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => {
                    if (!role) return cue({ do: 'home' })
                    release()
                    if (role === 1) company?.directions.follow.run()
                  }}
                >
                  <LocateFixed size={17} aria-hidden />
                  {role ? (company && role !== 2 ? 'Regroup' : 'Back to post') : 'Return to start'}
                </button>
              </div>
              <p>Drag the stick or tap the ground to move {person.name}.</p>
            </>
          )}
        </section>
      )}
    </div>
  )
}

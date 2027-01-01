import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  Crosshair,
  UsersRound,
  Power,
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
  director,
  guestFor,
  hasJourney,
  isDiorama,
  StageState,
  useBack,
  type Cast,
  type SceneSpec,
  type TouchDrive,
  type TouchRole
} from '@ci-avatar/core'
import type { Action, Point } from '@ci-avatar/engine/walk'
import type { Ensemble } from '../ensemble/ensemble'
import { Thumbstick } from './Thumbstick'
import { useActivities } from './useActivities'
import { nextStep } from './storyProgress'
import './touch.css'

type Props = {
  drive: TouchDrive
  scene: SceneSpec
  name: string
  cast?: Cast
  company?: Ensemble
  duet?: boolean
  setDuet?: (enabled: boolean) => void
  explore?: () => void
}

export function TouchControls({ drive, scene, name, cast, company, explore, duet, setDuet }: Props) {
  const [role, choose] = useState<TouchRole>(0)
  const [menu, open] = useState(false)
  const [manual, setManual] = useState(false)
  const [grip, resetGrip] = useState(0)
  const [page, show] = useState<'actions' | 'places' | 'use' | 'story' | 'people' | 'follow'>('actions')
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  // The tour console can grow an extra row (e.g. June's hairstyle controls)
  // and wraps differently after rotation or font scaling.
  useLayoutEffect(() => {
    const viewport = trigger.current?.closest('.viewport-container')
    const tour = viewport?.querySelector('.bay-console')
    const invite = viewport?.querySelector<HTMLElement>('.cast-invite')
    const pill = invite?.querySelector('.cast-pill')
    if (!viewport || !tour || !invite || !pill) return
    const place = () => {
      const box = tour.getBoundingClientRect()
      invite.style.top =
        box.right + 8 > pill.getBoundingClientRect().left
          ? box.bottom - viewport.getBoundingClientRect().top + 8 + 'px'
          : ''
    }
    const observer = new ResizeObserver(place)
    for (const node of [viewport, tour, pill]) observer.observe(node)
    place()
    return () => {
      observer.disconnect()
      invite.style.top = ''
    }
  }, [scene, company])
  const world = isDiorama(scene.id)
  const actors = {
    0: !world && cast && (company || cast.people[0].name === name) ? cast.people[0] : { name, role: 'Your companion' },
    1: cast?.people[1],
    2: company && hasJourney(scene) && guestFor(scene.id),
    3: world && cast?.people[0]
  }
  const person = actors[role] || actors[0]

  const close = () => {
    open(false)
    show('actions')
  }
  const release = () => {
    dismiss()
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
    show('actions')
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
  const start = () => {
    take()
    drive.stop()
    dismiss()
  }
  const others = ([0, 3, 1, 2] as const).filter((id) => actors[id] && drive.position(id))
  const {
    story,
    progress,
    result,
    dismiss,
    play,
    visit,
    together,
    follow,
    continuation,
    finishLabel,
    remembered,
    clear
  } = useActivities({
    scene,
    drive,
    company,
    actors,
    others,
    start
  })
  const showStory = () => {
    setDuet?.(true)
    show('story')
    open(true)
  }
  const showFollow = () => {
    setDuet?.(true)
    show('follow')
    open(true)
  }
  const walk = (at: Point) => {
    take()
    dismiss()
    drive.go(at)
  }
  const steer = (right: number, forward: number) => {
    if (drive.role !== role) return
    const input = right || forward ? (drive.manual ?? take()) : drive.manual
    if (!input) return
    if (right || forward) {
      input.target = undefined
      drive.cancelAction()
      dismiss()
    }
    input.right = right
    input.forward = forward
  }
  const cue = (actions: Action | Action[]) => {
    release()
    company?.pause()
    direct(actions)
  }
  const usable = scene.stage.things.filter(
    (item) =>
      item.use &&
      item.stand &&
      (item.id !== 'receiver' || director.placements.get('parcel') === item.id || director.using.includes(item.id))
  )
  const interact = (action: Action) => {
    if (!role) return cue(action)
    if ('what' in action && action.what && director.item(action.what)?.stand) {
      const use = result?.prop === action.what && usable.some((item) => item.id === action.what)
      return visit(action.what, use)
    }
    select(role)
    show('places')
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
      dismiss()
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
  }, [drive, dismiss])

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

  useBack(menu, close)
  useBack(!!result && !menu, dismiss)

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [page, role])

  const targets = scene.stage.things.flatMap(({ id, label, stand }) =>
    stand ? [{ id, label, run: () => visit(id) }] : []
  )
  const switches = usable.map((item) => ({
    id: item.id,
    label: director.using.includes(item.id) ? item.use!.off : item.use!.on,
    run: () => visit(item.id, true)
  }))
  // A manual cue can interrupt a walk or greeting.
  const actions = role
    ? targets
    : availableBeats(scene, { ...StageState.get(), busy: false, gesturing: false })
        .filter((b) => b.actions.length && b.key !== 'wave')
        .map((b) => ({ id: b.key, label: b.label, run: () => cue(b.actions) }))

  return (
    <div className="touch-controls" data-manual={manual || undefined} data-role={role}>
      <div
        className="touch-stick"
        onPointerDownCapture={(event) => {
          // Steering closes the reply. Keep the stick where the thumb landed
          // until that pointer lifts, even if another finger touches the pad.
          const stick = event.currentTarget
          if (!stick.querySelector('[data-active]')) {
            stick.toggleAttribute('data-raised', !!result && !result.walking && !menu)
          }
        }}
      >
        <Thumbstick key={role + '/' + grip} name={person.name} steer={steer} />
      </div>
      <div className="touch-buttons">
        {manual && (
          <button
            type="button"
            aria-label="Recenter camera"
            onClick={() => {
              drive.recenter++
            }}
          >
            <Crosshair size={18} aria-hidden />
          </button>
        )}
        {manual && (
          <button
            type="button"
            className="touch-stop"
            aria-label={`Stop ${person.name}`}
            onClick={() => {
              resetGrip((n) => n + 1)
              drive.stop()
              dismiss()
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
      {result && !menu && (
        <section
          className="touch-result"
          data-step={result.step}
          data-walking={result.walking || undefined}
          aria-live="polite"
        >
          <button type="button" className="touch-hide" aria-label="Dismiss message" onClick={dismiss}>
            <X size={16} />
          </button>
          <strong>{result.title}</strong>
          <div>{result.text}</div>
          {result.reply && (
            <div>
              <b>{result.reply.name}</b> {result.reply.text}
            </div>
          )}
          {result.step === 1 && progress.started !== undefined && (
            <button type="button" aria-label="Continue story" onClick={() => play(progress.started!)}>
              {story.choices[progress.started].then.label} →
            </button>
          )}
          {result.step === 2 && (
            <button type="button" onClick={showFollow}>
              What happens next?
            </button>
          )}
          {result.step === 3 && progress.resolution !== undefined && (
            <button type="button" aria-label="Continue story" onClick={() => follow(progress.resolution!)}>
              {finishLabel || 'Finish the story'} →
            </button>
          )}
          {result.step === 4 && <small>Choice remembered · this device</small>}
          {(result.step === 2 || result.step === 4) && (
            <button type="button" className={result.step === 2 ? 'touch-replay' : ''} onClick={showStory}>
              Explore another ending
            </button>
          )}
          {result.prop && switches.find((item) => item.id === result.prop) && (
            <button type="button" onClick={() => visit(result.prop!, true)}>
              {switches.find((item) => item.id === result.prop)?.label}
            </button>
          )}
        </section>
      )}
      {menu && (
        <section
          className="touch-menu"
          role="dialog"
          tabIndex={-1}
          ref={panel}
          aria-label={`Actions for ${person.name}`}
        >
          <header>
            {page !== 'actions' && (
              <button type="button" onClick={() => show('actions')} aria-label="Back to actions">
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
          {page === 'follow' ? (
            <div className="touch-places touch-story">
              <strong>{story.title}</strong>
              <p>{continuation.question}</p>
              {([0, 1] as const).map((path) => (
                <button type="button" key={path} data-follow={path} onClick={() => follow(path)}>
                  <span>{continuation.options[path].label}</span>
                  {path === progress.resolution ? (
                    <small>Continue</small>
                  ) : (
                    path === remembered && <small>Replay</small>
                  )}
                </button>
              ))}
              <small>Finished choices stay on this device. Clear them from Play story.</small>
            </div>
          ) : page === 'story' ? (
            <div className="touch-places touch-story">
              <strong>{story.title}</strong>
              <p>{story.hook}</p>
              {!!progress.finished &&
                progress.started === undefined &&
                (progress.resolution === undefined ? (
                  <button type="button" onClick={showFollow}>
                    What happens next?
                  </button>
                ) : (
                  <button type="button" onClick={() => follow(progress.resolution!)}>
                    Continue · {finishLabel}
                  </button>
                ))}
              {([0, 1] as const).map((path) => (
                <button key={path} type="button" data-path={path} onClick={() => play(path)}>
                  <span>{nextStep(story, progress, path).label}</span>{' '}
                  {progress.started === path ? (
                    <small>Continue</small>
                  ) : (
                    !!(progress.finished & (1 << path)) && <small>Replay</small>
                  )}
                </button>
              ))}
              {remembered !== undefined && (
                <>
                  <strong>Last time</strong>
                  <p>{continuation.options[remembered].result}</p>
                  <button type="button" onClick={clear}>
                    {company ? 'Forget this scene' : 'Clear story decisions'}
                  </button>
                </>
              )}
            </div>
          ) : page === 'people' ? (
            <div className="touch-options">
              {others.flatMap((id) => {
                const actor = actors[id]
                if (!actor || id === role) return []
                return [
                  <button type="button" key={'meet-' + id} onClick={() => together(id, true)}>
                    Meet {actor.name}
                  </button>,
                  <button type="button" key={'wave-' + id} onClick={() => together(id, false)}>
                    Wave to {actor.name}
                  </button>
                ]
              })}
            </div>
          ) : page === 'places' || page === 'use' ? (
            <div className="touch-places">
              {(page === 'use' ? switches : actions).map((item) => (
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
                {story && (
                  <button type="button" onClick={showStory}>
                    <BookOpen size={17} aria-hidden />
                    Play story
                  </button>
                )}
                {others.length > 1 && (
                  <button type="button" onClick={() => show('people')}>
                    <UsersRound size={17} aria-hidden />
                    With someone
                  </button>
                )}
                {setDuet && cast && role === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDuet(!duet)
                      close()
                    }}
                  >
                    <UsersRound size={17} aria-hidden />
                    {duet ? 'Solo mode' : 'Invite ' + cast.people[1].name}
                  </button>
                )}
                {!!role && switches.length > 0 && (
                  <button type="button" onClick={() => show('use')}>
                    <Power size={17} aria-hidden />
                    Use a prop
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!role) return cue({ do: 'perform', move: 'wave' })
                    start()
                    const here = drive.position(role)!
                    drive.signal(role, 'wave', [here.x, 1.5, here.z + 1])
                  }}
                >
                  <Hand size={17} aria-hidden />
                  Wave
                </button>
                {actions.length > 0 && (
                  <button type="button" onClick={() => show('places')}>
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

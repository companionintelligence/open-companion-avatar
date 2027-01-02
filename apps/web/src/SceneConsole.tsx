import { useEffect, useRef, useState } from 'react'
import {
  Bike,
  Footprints,
  LampDesk,
  BookOpen,
  Camera,
  Scissors,
  Wind,
  ChevronLeft,
  ChevronRight,
  ScanSearch,
  CookingPot,
  Play,
  RotateCcw,
  Square,
  Users,
  Mic,
  ArrowUp,
  MessageCircle,
  X,
  Disc3,
  Leaf,
  Monitor,
  MoonStar,
  Music,
  Telescope,
  Wrench,
  Volume2,
  VolumeX,
  RefreshCw
} from 'lucide-react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import {
  AvatarState,
  JUNE,
  JuneHair,
  chooseJuneStyle,
  juneStyles,
  type JuneStyle,
  SCENES,
  StageState,
  MuseumView,
  exhibitNames,
  isNativeShell,
  nobodyHere,
  useBack,
  type JuneTalk,
  type SceneConfig,
  type SceneSpec,
  type TourPlayback
} from '@ci-avatar/core'
import type { Guide } from './useLocusConversation'
import { LocusConversation } from './LocusConversation'
import './console.css'

type Framing = NonNullable<SceneConfig['bayFraming']>

const transport = {
  Intro: { label: 'Play tour introduction', Icon: Play },
  Stop: { label: 'Stop tour audio', Icon: Square },
  Replay: { label: 'Replay tour answer', Icon: RotateCcw }
}

/** The pictures a scene can give its questions. */
const icons = {
  walk: Footprints,
  bike: Bike,
  book: BookOpen,
  disc: Disc3,
  leaf: Leaf,
  moon: MoonStar,
  music: Music,
  pot: CookingPot,
  screen: Monitor,
  telescope: Telescope,
  wrench: Wrench
}

/** In a tab of its own, or in place of the scene in the apps, which open no second window. Its Exit leads back. */
const openReplay = () => {
  if (isNativeShell()) location.assign('?roomReplay=1')
  else window.open('?roomReplay=1', '_blank', 'noopener,noreferrer')
}

/** The panel of a scene with a host: the camera, the transport of the scripted tour, two questions and the room's sound. */
export function SceneConsole({
  scene,
  guide,
  host,
  framing,
  onFramingChange,
  talk,
  scripted,
  talking,
  playback,
  ask
}: {
  scene: SceneSpec
  guide?: Guide
  /** The avatar's name. */
  host: string
  framing: Framing
  onFramingChange: (framing: Framing) => void
  talk?: JuneTalk
  scripted: boolean
  talking: boolean
  playback?: TourPlayback
  ask: (q: string) => void
}) {
  const museum = scene.id.startsWith('museum-')
  const [reveal, setReveal] = useState(false)
  const [view] = useSimpleStore(MuseumView)
  const [{ using }] = useSimpleStore(StageState)
  const cases = scene.stage.things
  const signal = scene.locus && cases.find(thing => thing.id === 'signal')?.use
  const lit = using.includes('signal')
  const index = museum && view.room === scene.id ? cases.findIndex(({ id }) => id === view.exhibit) : -1
  const exhibit = cases[index]
  const inspect = (i: number) =>
    MuseumView.set({ room: scene.id, exhibit: cases[(i + cases.length) % cases.length].id })
  useBack(!!exhibit, () => MuseumView.set({}))
  const action = exhibit?.use && (using.includes(exhibit.id) ? exhibit.use.off : exhibit.use.on)
  const control = playback && transport[playback.action]
  const [avatar] = useSimpleStore(AvatarState)
  const nobody = nobodyHere(avatar)
  const [hair] = useSimpleStore(JuneHair)
  const [sound, setSound] = useState(false)
  const [error, setError] = useState(false)
  const bed = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    if (bed.current) bed.current.volume = talking ? 0.09 : 0.34
  }, [talking])
  useEffect(() => {
    const pause = () => {
      if (document.hidden) bed.current?.pause()
    }
    document.addEventListener('visibilitychange', pause)
    return () => document.removeEventListener('visibilitychange', pause)
  }, [])
  return (
    <section
      className={museum ? 'bay-console museum-console' : 'bay-console'}
      aria-label={`${scene.title ?? scene.label} tour`}
    >
      <div className="bay-label">
        <div>
          {museum ? (
            <select
              className="museum-rooms"
              aria-label="Museum room"
              title="Changing rooms starts a new conversation"
              value={scene.id}
              onChange={(event) => location.assign('?env=' + event.currentTarget.value)}
            >
              {SCENES.filter(({ id }) => id.startsWith('museum-')).map(({ id, title }) => (
                <option key={id} value={id}>
                  {id.slice(7)} · {id === 'museum-1980s' ? 'Pixels' : title}
                </option>
              ))}
              <optgroup label="Working rooms">
                <option value="datacenter-1970s">Machine room</option>
                <option value="retrofutura">Bay 07 · Night shift</option>
              </optgroup>
            </select>
          ) : (
            <strong>{scene.title ?? scene.label}</strong>
          )}
          <span>
            {host} · {guide?.session ? 'Live AI' : scripted ? 'Scripted tour' : 'Model chat'}
          </span>
        </div>
        {exhibit ? (
          <button className="museum-exit" onClick={() => MuseumView.set({})}>
            <X size={17} aria-hidden="true" /> Room
          </button>
        ) : (
          !nobody && (
            <div className="bay-camera">
              <Camera aria-hidden="true" size={17} />
              <select
                className="bay-framing"
                aria-label="Camera framing"
                title="Camera framing"
                value={framing}
                onChange={(event) => onFramingChange(event.currentTarget.value as Framing)}
              >
                <option value="room">Room</option>
                <option value="full">Full body</option>
                <option value="mid">Waist up</option>
                <option value="upper">Portrait</option>
                <option value="head">Close-up</option>
              </select>
            </div>
          )
        )}
      </div>
      {exhibit && (
        <div className="museum-exhibit">
          <button aria-label="Previous exhibit" onClick={() => inspect(index - 1)}>
            <ChevronLeft />
          </button>
          <select
            aria-label="Exhibit"
            value={index}
            onChange={(event) => inspect(Number(event.currentTarget.value))}
          >
            {cases.map(({ id }, i) => (
              <option key={id} value={i}>
                {i + 1} / {cases.length} · {exhibitNames[id]}
              </option>
            ))}
          </select>
          <button aria-label="Next exhibit" onClick={() => inspect(index + 1)}>
            <ChevronRight />
          </button>
        </div>
      )}
      {museum && !exhibit && !nobody && avatar.selectedModel === JUNE && (
        <div className="bay-switches june-hair">
          <div className="bay-camera">
            <Scissors size={17} aria-hidden="true" />
            <select
              className="bay-framing"
              aria-label="June’s hairstyle"
              value={hair.style}
              onChange={(event) => chooseJuneStyle(event.currentTarget.value as JuneStyle)}
            >
              {Object.entries(juneStyles).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>
          {hair.style !== 'original' && (
            <button
              type="button"
              aria-pressed={hair.breeze}
              onClick={() => JuneHair.set((s) => ({ ...s, breeze: !s.breeze }))}
            >
              <Wind size={17} aria-hidden="true" /> Breeze
            </button>
          )}
          {hair.unavailable && <span role="status">Style unavailable. Showing original.</span>}
        </div>
      )}
      <div className="bay-switches" data-guide={guide ? '' : undefined}>
        {guide && <LocusConversation key={guide.key} guide={guide} title={scene.title ?? scene.label} host={host} />}
        {signal ? (
          <button
            type="button"
            aria-pressed={lit}
            title={lit ? signal.off : signal.on}
            onClick={() => ask(lit ? signal.off : signal.on)}
          >
            <LampDesk aria-hidden /> Signal
          </button>
        ) : (
          <button onClick={openReplay}>
            <ScanSearch /> Room replay
          </button>
        )}
        {museum && !exhibit && (
          <button onClick={() => inspect(0)}>
            <ScanSearch /> Exhibits
          </button>
        )}
        {document.querySelector('meta[name="avatar-live-presenter"]') && (
          <button type="button" onClick={() => location.assign('/?presenter=john')}>
            <Mic aria-hidden /> Live presenters
          </button>
        )}
        {document.querySelector('meta[name="avatar-live-stories"]') && (
          <button onClick={() => location.assign('/?story=supper')}>
            <Users />
            Live stories
          </button>
        )}
        {playback && control && (
          <button
            type="button"
            className="bay-playback"
            aria-label={control.label}
            title={control.label}
            onClick={playback.run}
          >
            <control.Icon
              aria-hidden="true"
              size={17}
              fill={playback.action === 'Replay' ? 'none' : 'currentColor'}
            />
            <span>{playback.action}</span>
          </button>
        )}
        {exhibit ? (
          <>
            <button onClick={() => ask('Tell me about the ' + exhibit.label)}>
              <BookOpen /> {exhibit.id === 'apple' ? 'Apple II' : 'Explain'}
            </button>
            {exhibit.id === 'apple' && (
              <button onClick={() => ask('Tell me about the IBM 5110')}>IBM 5110</button>
            )}
            {action && <button onClick={() => ask(action)}>{action}</button>}
          </>
        ) : talk ? (
          <>
            <button data-on={talk.stage === 'recording'} onClick={talk.toggle}>
              {talk.stage === 'recording' ? <ArrowUp /> : <Mic />}
              {talk.label}
            </button>
            {talk.stage === 'idle' ? (
              <button onClick={() => ask('What is Companion Intelligence and how can I try it?')}>
                <MessageCircle />
                Meet CI
              </button>
            ) : (
              <button onClick={talk.cancel}>
                <X />
                Discard
              </button>
            )}
          </>
        ) : (
          <>
            {museum && scripted && (
              <button
                onClick={() => {
                  ask(reveal ? 'What’s the answer?' : 'Quiz me')
                  setReveal(!reveal)
                }}
              >
                {reveal ? 'Answer' : 'Quiz me'}
              </button>
            )}
            {scene.guide?.asks.map(({ label, ask: question, icon }) => {
              const Icon = icons[icon as keyof typeof icons] ?? MessageCircle
              return (
                <button key={label} onClick={() => ask(question)}>
                  <Icon />
                  {label}
                </button>
              )
            })}
          </>
        )}
        {scene.sound && (
          <>
            <audio
              ref={bed}
              preload="none"
              loop
              src={scene.sound}
              onPlaying={() => setSound(true)}
              onPause={() => setSound(false)}
            />
            <button
              // Not aria-pressed: its label changes, and "Mute room, pressed" would say the opposite.
              data-on={sound}
              onClick={() => {
                const audio = bed.current
                if (!audio) return
                setError(false)
                if (!audio.paused) audio.pause()
                else void audio.play().catch(() => setError(true))
              }}
            >
              {error ? <RefreshCw /> : sound ? <VolumeX /> : <Volume2 />}
              {error ? 'Retry sound' : sound ? 'Mute room' : 'Room sound'}
            </button>
          </>
        )}
      </div>
      {talk?.error && <p role="alert">{talk.error}</p>}
    </section>
  )
}

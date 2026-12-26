import { useState } from 'react'
import { Compass, LogOut, Pause, Play, RotateCcw, Users, Volume2, VolumeX } from 'lucide-react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { DIORAMAS, direct, sceneFor, StageState, type DioramaId } from '@ci-avatar/core'
import type { useWorldStory } from './useWorldStory'
import './dioramas.css'

function Explore({ id }: { id: DioramaId }) {
  const [{ busy, text, ready, seated, using, placements, carrying }] = useSimpleStore(StageState)
  const [task, setTask] = useState('receiver')
  const [item, source, receiver, ...places] = sceneFor(id).stage.things
  const installed = !carrying && placements?.get(item.id) === receiver.id
  const tasks = [receiver, ...places, source]
  const which = tasks.find(thing => thing.id === task)!
  function go() {
    if (seated) return direct({ do: 'stand' })
    if (busy) return direct({ do: 'stop' })
    if (task === 'bench') return direct({ do: 'sit', on: task })
    if (which === source) return direct({ do: 'fetch', what: item.id, to: source.id })
    if (!which.use) return direct({ do: 'show', what: which.id })
    const on = !using.includes(task)
    const use = { do: 'use', what: task, on } as const
    direct(which === receiver && on && !installed
      ? [{ do: 'fetch', what: item.id, to: task }, use]
      : use)
  }
  return (
    <div className="world-actions">
      <div>
        <select aria-label="World action" value={task} onChange={event => setTask(event.target.value)}>
          {tasks.map(thing => <option key={thing.id} value={thing.id}>
            {thing === source ? 'Return the ' + item.label.toLowerCase()
              : thing.use ? using.includes(thing.id) ? thing.use.off : thing.use.on
              : 'Show the ' + thing.label.toLowerCase()}
          </option>)}
          <option value="bench">Sit on the bench</option>
        </select>
        <button disabled={!ready || (!seated && !busy && which === source && !installed && !carrying)} onClick={go}>
          {seated ? 'Stand up' : busy ? 'Stop' : 'Go'}
        </button>
      </div>
      <small role="status">{!ready ? 'Loading companion…' : busy ? text :
        which === receiver && !installed && !using.includes(task)
          ? `Carry the ${item.label.toLowerCase()} to the ${receiver.label.toLowerCase()}`
          : 'Tap the ground or use arrow keys to walk'}</small>
    </div>
  )
}

export function DioramaControls({ id, story, showDialogue, join }: {
  id: DioramaId
  story: ReturnType<typeof useWorldStory>
  showDialogue: boolean
  join: () => void
}) {
  const { title, accent } = DIORAMAS[id]
  const { paused, line, joined, sound, exchange, exploring } = story
  const thinking = exchange?.parts.length === 0
  return (
    <>
      <section className="world-controls" aria-label="World controls">
        <div className="world-toolbar">
          <strong>{title}</strong>
          <button aria-label="Sound effects and cast voices" title="Sound" aria-pressed={sound} onClick={story.toggleSound}>
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          {!exploring && <button aria-label={paused ? 'Play story' : 'Pause story'} onClick={story.toggle}>
            {paused ? <Play /> : <Pause />}
          </button>}
          <button aria-label="Replay story" title="Replay story" onClick={story.restart}>
            <RotateCcw />{exploring && 'Story'}
          </button>
          {!exploring && <button className="world-explore" onClick={story.explore}>
            <Compass />Explore
          </button>}
        </div>
        {story.audioFailed && <small role="status">Sound unavailable. Tap sound to retry.</small>}
        {exploring && <Explore id={id} />}
      </section>
      {story.field && showDialogue && exploring && (
        <aside className="world-dialogue" aria-live="polite" aria-label="Field notes">
          <strong style={{ color: accent }}>{story.field.speaker}</strong>
          <p>{story.field.words}</p>
        </aside>
      )}
      {line && showDialogue && !exploring && (
        <aside className="world-dialogue" aria-label="Story dialogue">
          <div>
            <strong style={{ color: accent }}>{thinking ? 'Listening…' : line.speaker}</strong>
            <small>{joined ? story.offline ? 'Local dialogue' : 'Live improv' : line.title}</small>
            <button aria-pressed={joined} onClick={join}>
              {joined ? <LogOut /> : <Users />}{joined ? 'Leave story' : 'Join story'}
            </button>
          </div>
          <p aria-live="polite" aria-atomic="true">
            {thinking ? 'The cast is working out a reply.' : line.words}
          </p>
          {joined && <small>{exchange?.visitor ? 'You · ' + exchange.visitor : 'Type below or use the mic'}</small>}
        </aside>
      )}
    </>
  )
}

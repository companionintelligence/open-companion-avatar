import { useSimpleStore } from '@hexafield/simple-store/react'
import { ArrowRight, ArrowUpRight, Check } from 'lucide-react'
import { useId } from 'react'

import { characterName } from '../../services/characters'
import { isDiorama } from '../scene/environment/environmentTypes'
import { SCENES, type SceneSpec } from '../scene/environment/scenes'
import type { GalleryProps } from './Gallery'
import { Group } from './Group'
import { addressOf, titleOf } from './galleryContent'
import { GalleryState, showSection } from './galleryState'
import { LOCUS_SCENES } from './locusScenes'

const isMuseum = (scene: SceneSpec) => scene.id.startsWith('museum-')
const museum = SCENES.filter(isMuseum)
const worlds = SCENES.filter((scene) => isDiorama(scene.id))
const other = SCENES.filter((scene) => !isMuseum(scene) && !isDiorama(scene.id))
const guide = museum[0]?.host

function Cover({ path }: { path: string }) {
  return (
    <img
      src={`/assets/environments/${path}`}
      alt=""
      width={640}
      height={400}
      loading="lazy"
      onError={(event) => (event.currentTarget.hidden = true)}
    />
  )
}

function SceneCard({ room, current }: { room: SceneSpec; current: boolean }) {
  const decade = isMuseum(room) ? room.id.slice('museum-'.length) : undefined
  const Icon = current ? Check : ArrowRight
  return (
    <li>
      <a href={addressOf(room, decade || isDiorama(room.id) ? undefined : 'scenes')} aria-current={current ? 'page' : undefined}>
        <Cover path={`${room.id}/card.webp`} />
        <strong>
          {decade && (
            <span className="gallery-decade">
              {decade}
              <Icon size={16} aria-hidden />
            </span>
          )}
          {titleOf(room)}
        </strong>
        <small>{room.about}</small>
        {!decade && room.host && <small>With {characterName(room.host)}</small>}
      </a>
    </li>
  )
}

function CompanionScenes({ scene }: Pick<GalleryProps, 'scene'>) {
  const heading = useId()
  const card = (room: SceneSpec) => <SceneCard key={room.id} room={room} current={room.id === scene.id} />
  return (
    <>
      <p>Opening a scene starts a new conversation.</p>
      <Group title="Interactive worlds">
        <ul className="gallery-scenes">{worlds.map(card)}</ul>
      </Group>
      <div role="group" aria-labelledby={heading}>
        <div className="gallery-history-heading">
          <h3 id={heading}>Computer history</h3>
          {guide && <small>With {characterName(guide)}</small>}
        </div>
        <ul className="gallery-scenes">{museum.map(card)}</ul>
      </div>
      <Group title="Other scenes">
        <ul className="gallery-scenes">{other.map(card)}</ul>
      </Group>
    </>
  )
}

function LocusScenes() {
  const notice = useId()
  return (
    <>
      <p id={notice}>Locus opens in a new tab.</p>
      <ul className="gallery-scenes" aria-label="Locus scenes">
        {LOCUS_SCENES.map(({ id, title, about }) => (
          <li key={id}>
            <a
              href={`https://web.enterlocus.com/?scene=${id}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-describedby={notice}
            >
              <Cover path={`locus/${id}.webp`} />
              <strong className="gallery-locus-title">
                {title}
                <ArrowUpRight size={16} aria-hidden />
              </strong>
              <small>{about}</small>
            </a>
          </li>
        ))}
      </ul>
    </>
  )
}

export function ScenesSection({ scene }: GalleryProps) {
  const [{ locus }] = useSimpleStore(GalleryState)
  return (
    <>
      <div className="gallery-collections" role="group" aria-label="Scene collection">
        <button type="button" aria-pressed={!locus} onClick={() => showSection('scenes', false)}>
          Open Companion <span>{SCENES.length}</span>
        </button>
        <button type="button" aria-pressed={locus} onClick={() => showSection('scenes', true)}>
          Locus <span>{LOCUS_SCENES.length}</span>
        </button>
      </div>
      {locus ? <LocusScenes /> : <CompanionScenes scene={scene} />}
    </>
  )
}

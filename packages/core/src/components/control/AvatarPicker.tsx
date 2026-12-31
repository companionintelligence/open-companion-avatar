import { useSimpleStore } from '@hexafield/simple-store/react'
import { Check, ChevronRight, PawPrint, Pencil, Search, UserRound, UserRoundPlus } from 'lucide-react'
import { lazy, Suspense, useId, useState } from 'react'

import { NeuralHeads } from './NeuralHeads'
import { isAnimalAvatar } from '../scene/avatar/animalCatalog'
import { localHeads } from '../scene/splats/localHeads'
import { ROSTER, characterFor, portraitOf, type Choice } from '../../services/characters'
import { library, type SavedAvatar } from '../studio/library'
import { isLocalRig } from '../studio/sessionRig'
import { AvatarOptions } from '../scene/avatar/AvatarOptions'

const Studio = lazy(() => import('../studio/Studio'))

// Match whole word starts. A query for “male” must not include “female”.
// Accept the upstream ID (Pilot_Male_01) as well as an in-app name or role.
const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
const index = ROSTER.flatMap(({ avatars, title }) =>
  avatars.map((avatar) => {
    const model = avatar.source.includes('/rocketbox/')
      ? 'Rocketbox ' + avatar.source.split('/').at(-1)?.split('.')[0]
      : ''
    const category =
      isAnimalAvatar(avatar.source) ? 'animals pet' : title === 'Neural heads' ? 'neural splat gsplat' : ''
    return { avatar, tokens: words([avatar.name, avatar.note, model, category].join(' ')) }
  })
)
function matchingAvatars(query: string) {
  const terms = words(query)
  if (!terms.length) return []
  return index
    .filter(({ tokens }) => terms.every((term) => tokens.some((token) => token.startsWith(term))))
    .map(({ avatar }) => avatar)
}

interface AvatarPickerProps {
  /** The avatar on screen: a path, an orb, or the address of somebody's own model. */
  current: string
  /** Who belongs to the open scene, if anybody does. */
  host?: string
  onChoose: (source: string) => void
}

/** Their picture. A model from an address has none, and a picture may not load. */
function Portrait({ source }: { source: string }) {
  const picture = portraitOf(source)
  const Fallback = isAnimalAvatar(source) ? PawPrint : UserRound
  const [missing, setMissing] = useState<string>()
  return (
    <span className="avatar-portrait" aria-hidden>
      {picture && picture !== missing ? (
        <img src={picture} alt="" width={160} height={200} loading="lazy" onError={() => setMissing(picture)} />
      ) : (
        <Fallback size="45%" />
      )}
    </span>
  )
}

interface CardsProps {
  title: string
  avatars: readonly Choice[]
  chosen: string
  onChoose: (source: string) => void
}

/**
 * One card each, of which one can be chosen. Every group is a set of radio buttons of its own: Tab stops at the chosen
 * one of a set only, and inside a section that is shut it could not.
 */
function Cards({ title, avatars, chosen, onChoose }: CardsProps) {
  const set = useId()
  return (
    <div className="avatar-cards" role="radiogroup" aria-label={title}>
      {avatars.map(({ source, name, note }) => (
        <label key={source}>
          <input type="radio" name={set} checked={source === chosen} onChange={() => onChoose(source)} />
          <Portrait source={source} />
          {source === chosen && <Check className="avatar-check" size={18} aria-hidden />}
          <strong>{name}</strong> {note && <small>{note}</small>}
        </label>
      ))}
    </div>
  )
}

function Shelf({ open, lazy, ...cards }: CardsProps & { open: boolean; lazy?: boolean }) {
  const [mounted, setMounted] = useState(open || !lazy)
  return (
    <details
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open) setMounted(true)
      }}
    >
      <summary>
        <ChevronRight size={16} aria-hidden />
        {cards.title} <small>{cards.avatars.length}</small>
      </summary>
      {mounted && <Cards {...cards} />}
    </details>
  )
}

/** Who is on screen, their other clothes, and everybody else there is. */
export function AvatarPicker({ current, host, onChoose }: AvatarPickerProps) {
  const [avatars] = useSimpleStore(library)
  const [editing, edit] = useState<SavedAvatar | 'new'>()
  const character = characterFor(current)
  const person = character?.source ?? current
  const own = avatars.find((avatar) => avatar.source === person)
  const personal = avatars.map(({ source, design }) => ({ source, name: design.name, note: design.role }))
  const shelf = ROSTER.find(({ avatars }) => avatars.some(({ source }) => source === person))
  const shown =
    isLocalRig(person)
      ? { name: 'Imported GLB', note: 'This tab only' }
      : personal.find((a) => a.source === person) ??
        shelf?.avatars.find(({ source }) => source === person) ??
        localHeads.get().find((h) => h.source === person)
  // The section of the first choice, and not of each one after it: the cards must stay where they are under a finger.
  const [open, setOpen] = useState(shelf ?? ROSTER[0])
  const [query, setQuery] = useState('')
  const matches = query.trim() ? [
    ...personal.filter(({ name, note }) => (name + ' ' + note).toLowerCase().includes(query.trim().toLowerCase())),
    ...matchingAvatars(query)
  ] : undefined

  return (
    <div className="avatar-picker">
      <div className="studio-launch">
        <button type="button" onClick={() => edit('new')}><UserRoundPlus size={17} aria-hidden />Create avatar</button>
        {own && <button type="button" onClick={() => edit(own)}><Pencil size={15} aria-hidden />Edit avatar</button>}
      </div>
      {editing && (
        <Suspense fallback={<p role="status">Opening studio…</p>}>
          <Studio saved={editing === 'new' ? undefined : editing} onClose={() => edit(undefined)}
            onUse={(source) => {
              setQuery('')
              edit(undefined)
              onChoose(source ?? AvatarOptions.Greg)
            }} />
        </Suspense>
      )}
      <div className="avatar-now">
        <Portrait source={current} />
        <div>
          <strong>{shown?.name ?? 'Your own model'}</strong>
          <small>{shown ? shown.note : current}</small>
          {character && <p>{`${character.about[0].toUpperCase()}${character.about.slice(1)}.`}</p>}
          {character?.dialogue && (
            <p>
              <span className="visually-hidden">Example reply from {character.name}. </span>
              <q>{character.dialogue.example}</q>
            </p>
          )}
          {character?.outfits && (
            <Cards title="Clothes" avatars={character.outfits} chosen={current} onChoose={onChoose} />
          )}
        </div>
      </div>
      {host && (
        <p>{host} is at home in this scene. Anyone else you choose takes over, until it is opened again.</p>
      )}
      {personal.length > 0 && !matches && (
        <div>
          <strong>My avatars</strong>
          <Cards title="My avatars" avatars={personal} chosen={person} onChoose={onChoose} />
        </div>
      )}
      <NeuralHeads current={current} onChoose={onChoose} />
      <label className="avatar-search">
        <Search size={16} aria-hidden />
        <input
          type="search"
          aria-label="Search avatars"
          placeholder="Name, animal, role or model"
          value={query}
          onChange={(event) => {
            const next = event.target.value
            setQuery(next)
            if (!next.trim() && shelf) setOpen(shelf)
          }}
        />
      </label>
      {matches ? (
        <div>
          <p role="status">{matches.length ? `${matches.length} found` : 'No matching avatars.'}</p>
          {matches.length > 0 && (
            <Cards title="Matching avatars" avatars={matches} chosen={person} onChoose={onChoose} />
          )}
        </div>
      ) : (
        <div>
          {ROSTER.map((each) => (
            <Shelf key={each.title} {...each} open={each === open} chosen={person} onChoose={onChoose} />
          ))}
        </div>
      )}
    </div>
  )
}

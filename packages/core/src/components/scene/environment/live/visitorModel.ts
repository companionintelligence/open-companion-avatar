import { AvatarOptions } from '../../avatar/AvatarOptions'
import { castFiles, ensembleSkin } from '../dioramas/cast'
import { isDiorama, type JourneyId } from '../environmentTypes'
import { castFor } from './sceneCast'
import { guestModels } from './guestModels'

const avatar = (key: string) => AvatarOptions[key as keyof typeof AvatarOptions]

export function visitorModel(from: JourneyId, id: JourneyId, away: boolean, selected: string, partner?: string) {
  // Match RoomPartner and Guest, including their substitution when the
  // visitor on the page has already picked somebody's usual face.
  const here = isDiorama(id)
    ? castFiles(id, selected).slice(0, 2)
    : partner
      ? [ensembleSkin(avatar(partner), selected)]
      : []
  if (away) here.push(ensembleSkin(AvatarOptions[guestModels[id]], selected, here))
  // The five dioramas store costume choices in their staged stories, separate from dialogue.
  const file = isDiorama(from) ? castFiles(from, '')[1] : avatar(castFor(from)!.people[1].model!)
  return ensembleSkin(file, selected, here)
}

import { expect, it } from 'vitest'

import { downloadGroup, keptAvatars } from '../../../../../scripts/phone-files.mjs'
import { ANIMAL_CHARACTERS } from '../../components/scene/avatar/animalCatalog'
import { AvatarOptions } from '../../components/scene/avatar/AvatarOptions'
import { neuralBodyFor } from '../../components/scene/avatar/orb/orbCatalog'
import { guestModels } from '../../components/scene/environment/live/guestModels'
import { sceneFor } from '../../components/scene/environment/scenes'
import { stories } from '../../components/scene/environment/dioramas/stories'

const islands = Object.keys(stories)
const file = (source: string) => source.replace(/^\/assets\/|\?.*$/g, '')

it('keeps the hosts and guests of the rooms in a phone app, and the bodies of the portraits', () => {
  const rooms = Object.keys(guestModels).filter((id) => !islands.includes(id)) as (keyof typeof guestModels)[]
  const needed = [
    AvatarOptions.Greg,
    ...rooms.flatMap((id) => [sceneFor(id)?.host, AvatarOptions[guestModels[id]]]),
    ...['jack', 'jane', 'john', 'sasha'].map((name) => neuralBodyFor('orb:' + name))
  ].filter((source): source is string => !!source?.startsWith('/assets/'))
  expect(needed.length).toBeGreaterThan(25)
  expect(needed.map(file).filter((name) => !keptAvatars.includes(name))).toEqual([])
})

it('downloads the other people and every animal, and never a program', () => {
  expect(downloadGroup('assets/avatars/humgen-aria-03.vrm')).toBe('avatar')
  for (const { source } of ANIMAL_CHARACTERS) expect(downloadGroup(source.slice(1))).toBe('avatar')
  for (const name of ['vision_wasm_internal.wasm', 'vision_wasm_internal.js', 'sprongmotion.wasm', 'avatar-workshop.html'])
    expect(downloadGroup('assets/studio-v1/' + name)).toBeUndefined()
  expect(downloadGroup('assets/avatars/drawn/gaussian-01/jane.splat')).toBeUndefined()
})

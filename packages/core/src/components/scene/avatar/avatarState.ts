import { createSimpleStore } from '@hexafield/simple-store'
import { useSyncExternalStore } from 'react'

import { isNativeShell } from '../../../config/nativeShell'
import { suggestedGuide } from '../environment/locus/visit'
import { sceneInUrl } from '../environment/scenes'
import { forgetScene, openScene } from '../environment/scenes/openScene'
import { AvatarOptions, isRocketboxAvatar } from './AvatarOptions'
import { latestModel } from '../../studio/library'
import { commitRigSelection, isLocalRig } from '../../studio/sessionRig'
import { ANIMAL_CHARACTERS } from './animalCatalog'
import retiredModels from './retiredModels.json'

export const AVATAR_SELECTION_STORAGE_KEY = 'ci_avatar_selected_model'

// Keep old choices from reopening retired models. Leave a visitor's unrelated custom URL alone.
const retired = new Set([...retiredModels.fixtures.map((file) => '/assets/' + file), ...retiredModels.remote])

/**
 * Catalog files that were replaced under a new name (/assets/ is cached for a year, so a changed file
 * needs one), or that were the same model twice. A selection stored under the old path loads the one that is left.
 */
const REPLACED_MODELS = new Map<string, string>([
  ['/assets/avatars/humgen-aria-01.vrm', AvatarOptions.Aria],
  ['/assets/avatars/humgen-aria-02.vrm', AvatarOptions.Aria],
  ['/assets/avatars/25-1-3_CI_model_male_Jack.glb', AvatarOptions.Noor],
  ['/assets/avatars/25-1-3_CI_model_male_Jack.hd.glb', AvatarOptions.Noor],
  // A rebuilt avatar has the name of the file it replaced, with `.hd` in it.
  ...Object.values(AvatarOptions)
    .filter((path) => path.endsWith('.hd.glb'))
    .map((path): [string, string] => [
      path.replace('.hd.glb', isRocketboxAvatar(path) ? '.mid.glb' : '.glb'),
      path
    ])
])

/** A standalone web link previews a bundled avatar for this page only. The entire query must
 * match so that gallery, room, account and review links keep their own cast and behavior. */
function linkedAvatar(): string | undefined {
  if (
    typeof window === 'undefined' ||
    isNativeShell() ||
    import.meta.env.VITE_JUNE_STORE === 'true' ||
    import.meta.env.VITE_MOBILE_STORE_BUILD === 'true'
  )
    return
  const { pathname, search, hash } = window.location
  if ((pathname !== '/' && pathname !== '/index.html') || hash) return
  const animal = ANIMAL_CHARACTERS.find(({ id }) => search === '?animal=' + id)
  if (animal) return animal.source
  const match = /^\?portrait=(jack|jane|john|sasha)$/.exec(search)
  return match ? 'orb:' + match[1] : undefined
}

function readSelectedModel(): string {
  // Studio starts with June when no personal guide is selected. Fetching the
  // room default first forces a second body, animation set and shader warmup.
  const locus = openScene()?.locus
  const fallback = locus ? suggestedGuide(locus) : typeof window === 'undefined'
    ? AvatarOptions.Greg
    : new URLSearchParams(window.location?.search).get('studio') === '1'
      ? AvatarOptions['Rocketbox Female 07']
      : AvatarOptions['Rocketbox Male 07']
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(AVATAR_SELECTION_STORAGE_KEY)
    const stored = value?.trim() || fallback
    if (stored.startsWith('blob:') || stored.startsWith('orb:local-') || isLocalRig(stored) || retired.has(stored)) return fallback
    return REPLACED_MODELS.get(stored) ?? latestModel(stored, AvatarOptions.Greg)
  } catch {
    return fallback
  }
}

/**
 * Which avatar is mounted, and which per-frame producers are live.
 *
 * Deliberately its own module rather than living beside the renderer: the
 * Settings panel needs to read and set it, and importing it from `AvatarModel`
 * dragged three.js into every consumer — including jsdom component tests, where
 * it fails to resolve outright.
 */
export const AvatarState = createSimpleStore({
  /**
   * A catalog path or any user-supplied GLB/VRM URL. See resolveAvatarSource. Scene links open with the cast.
   * The default app remembers a personal choice.
   */
  selectedModel: (openScene()?.host ??
    (typeof window !== 'undefined' && sceneInUrl(window.location?.search ?? '')
      ? AvatarOptions['Rocketbox Male 07']
      : linkedAvatar() ?? readSelectedModel())) as string,
  /** The model that could not be shown last, until another is chosen. The default stands in for it. */
  failedModel: null as string | null,
  visemesEnabled: true,
  selectedAnimation: '',
  emotesEnabled: true,
  animationsEnabled: true,
  dynamicsEnabled: true
})

/** Whether nobody can be shown: not even the default could be loaded, or there is no 3D view. */
export const nobodyHere = ({ selectedModel, failedModel } = AvatarState.get()): boolean =>
  failedModel === selectedModel

/** Settles for whoever stands in. A stored choice that cannot be shown is forgotten, or every visit would tell of it. */
export function keepStandIn(): void {
  const { failedModel } = AvatarState.get()
  AvatarState.set((now) => ({ ...now, failedModel: null }))
  try {
    if (readSelectedModel() === failedModel) localStorage.removeItem(AVATAR_SELECTION_STORAGE_KEY)
  } catch {
    // Nothing could have been stored.
  }
}
const chosenModel = () => AvatarState.get().selectedModel

/**
 * The chosen avatar, for the component that shows it. `useSimpleStore` listens only once it is mounted, and does not look
 * whether anything changed before that. An avatar can fail to load that early, and the default one would never come.
 */
export const useSelectedModel = (): string => useSyncExternalStore(AvatarState.subscribe, chosenModel)

/** Whether nobody can be shown, for the same component. */
export const useNobodyHere = (): boolean => useSyncExternalStore(AvatarState.subscribe, () => nobodyHere())

/** Applies and remembers a catalog selection or a validated custom avatar source. Choosing one clears a failure. */
export function setSelectedAvatarModel(selectedModel: string): void {
  const previousModel = AvatarState.get().selectedModel
  if (previousModel.startsWith('blob:') && selectedModel !== previousModel)
    URL.revokeObjectURL(previousModel.split('#')[0])
  AvatarState.set((previous) => ({ ...previous, selectedModel, failedModel: null }))
  commitRigSelection(selectedModel)
  // Local files and face data belong to this tab. Leave the last reusable selection intact.
  if (selectedModel.startsWith('blob:') || isLocalRig(selectedModel) || selectedModel.startsWith('orb:local-')) return
  forgetScene()
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(AVATAR_SELECTION_STORAGE_KEY, selectedModel)
  } catch {
    // The current visit still uses the selection when browser storage is unavailable.
  }
}

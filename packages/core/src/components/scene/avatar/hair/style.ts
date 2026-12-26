import { createSimpleStore } from '@hexafield/simple-store'
import { openScene } from '../../environment/scenes/openScene'

export const juneStyles = {
  original: 'Original',
  bob: 'Velvet bob',
  pony: 'High ponytail',
  waves: 'Long waves'
}
export type JuneStyle = keyof typeof juneStyles

function initialStyle(): JuneStyle {
  if (!openScene()?.id.startsWith('museum-')) return 'original'
  try {
    const saved = sessionStorage.getItem('june.museum.hair')
    if (saved && Object.hasOwn(juneStyles, saved)) return saved as JuneStyle
  } catch {
    // Room switches will start with the default in private browsers without storage.
  }
  return 'bob'
}

export const JuneHair = createSimpleStore({ style: initialStyle(), breeze: true, unavailable: false })

export function chooseJuneStyle(style: JuneStyle) {
  if (!Object.hasOwn(juneStyles, style)) return
  JuneHair.set((s) => ({ ...s, style, unavailable: false }))
  try {
    if (openScene()?.id.startsWith('museum-')) sessionStorage.setItem('june.museum.hair', style)
  } catch {
    // In-memory selection still works.
  }
}

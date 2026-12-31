import { createSimpleStore } from '@hexafield/simple-store'
import type { Object3D } from 'three'

export interface PortraitBinding {
  frame(dt: number, reduced: boolean): void
  dispose(): void
}

/** One local overlay per selected body. Never serialize model bytes or include them in a guide. */
export interface PortraitOverlay {
  source: string
  bind(body: Object3D): PortraitBinding
  release(): void
}

export const StudioPortrait = createSimpleStore<{ current?: PortraitOverlay }>({})

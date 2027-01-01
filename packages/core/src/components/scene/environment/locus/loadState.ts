import { createSimpleStore } from '@hexafield/simple-store'
import type { LocusId } from '../../../gallery/locusScenes'

interface Loading {
  id?: LocusId
  status: 'loading' | 'failed' | 'ready'
  progress?: number
}

export const LocusLoad = createSimpleStore<Loading>({ status: 'loading' })

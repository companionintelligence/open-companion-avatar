import { lazy } from 'react'

/** The portrait window uses the same face rig and speech clock as the 3D scene. */
export { AvatarBoundary } from '../scene/avatar/AvatarBoundary'
export { default as NeuralHead } from '../scene/avatar/orb/bodies/NeuralHead'
export { COMPANION_PALETTE } from '../scene/avatar/orb/orbCatalog'
export { createOrbUniforms } from '../scene/avatar/orb/orbUniforms'
export { lipsyncPreProcessText, lipsyncWordsToVisemes } from '../../services/visemes/lipsync/lipsyncQueue'

// Only the host's optional full-body view needs the GLB loader and motion set.
export const CallBody = lazy(() => import('./CallBody'))

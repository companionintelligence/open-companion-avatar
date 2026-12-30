import type { AnimalId } from './animalCatalog'

type Triple = [number, number, number]
interface AnimalView {
  /** Local coordinates in metres at the authored presentation scale. */
  face: Triple
  target: Triple
  camera: Triple
  phone: Triple
  touch: Triple
  shadow: Triple
  follow: number
  /** Studio distance from the target, camera height and focus height. */
  crop: Record<'head' | 'upper' | 'mid' | 'full', Triple>
}

// Centre a whole animal above an open transcript, leaving room for the ears.
// Aim closer to the muzzle in Studio. In particular, the alpaca's face is
// more than half a metre ahead of the centre of its stance.
export const animalViews: Record<AnimalId, AnimalView> = {
  'maine-coon': {
    face: [0, 0.48, 0.17], target: [0, 0.36, 0.09],
    camera: [0.69, 0.64, 1.72], phone: [0.69, 0.64, 1.84],
    touch: [0.36, 0.6, 0.68], shadow: [0.51, 0.75, 0.89], follow: 1.35,
    crop: {
      full: [1.58, 0.58, 0.345], mid: [1.19, 0.54, 0.38],
      upper: [0.83, 0.515, 0.414], head: [0.56, 0.488, 0.466]
    }
  },
  'labrador-retriever': {
    face: [0, 0.69, 0.48], target: [0, 0.42, 0.24],
    camera: [1.35, 0.85, 1.78], phone: [1.25, 0.85, 2.06],
    touch: [0.38, 0.82, 1.12], shadow: [0.67, 0.9, 1.1], follow: 1.8,
    crop: {
      full: [1.78, 0.78, 0.42], mid: [1.45, 0.75, 0.51],
      upper: [1, 0.72, 0.566], head: [0.75, 0.70, 0.64]
    }
  },
  alpaca: {
    face: [0, 1.36, 0.63], target: [0, 0.8, 0.34],
    camera: [1.55, 1.53, 2.86], phone: [1.52, 1.53, 3.28],
    touch: [0.56, 1.56, 1.48], shadow: [0.88, 1.08, 1.66], follow: 2.6,
    crop: {
      full: [2.93, 1.42, 0.82], mid: [1.96, 1.38, 1.07],
      upper: [1.44, 1.37, 1.18], head: [0.96, 1.355, 1.322]
    }
  }
}

import { Color, type Scene, type Skeleton } from 'three'
import type { Recipe } from './types'
import { Batch } from './headGeometry'
import { adorn } from './headExtras'
import { rigHair } from './hair'
import { eyes, mouth, shell, isAnimal, ageOf } from './headFace'
import { complexion, whiskerMotion, whiskers } from './headDetails'
import { ears, glasses, haircut, pods } from './headWear'

export function buildHead(scene: Scene, r: Recipe, skeleton: Skeleton) {
  const scale = 0.2 * (1 + r.headSize * 0.0014)
  const face = new Batch(skeleton, scale, (x, y, z) => {
    if (z < 0.25 || y > 0.15 || y < -0.8) return
    const cheek = Math.exp(-(((Math.abs(x) - 0.58) / 0.212) ** 2 + ((y + 0.309) / 0.17) ** 2))
    const wrinkle = (sign: number) =>
      Math.exp(-(((x - sign * 0.112) / 0.128) ** 2 + ((y + (isAnimal(r) ? 0.211 : 0.113)) / 0.13) ** 2))
    return {
      cheekPuff: [Math.sign(x) * 0.055 * cheek, 0.009 * cheek, 0.073 * cheek],
      noseSneerLeft: [0, 0.039 * wrinkle(1), 0.009 * wrinkle(1)],
      noseSneerRight: [0, 0.039 * wrinkle(-1), 0.009 * wrinkle(-1)]
    }
  })
  const human = r.family === 'person' || r.family === 'elf'
  const width = human ? 1 + (r.faceWidth ?? 0) * 0.0014 : 1
  face.width = width
  const front = shell(face, r)
  if (r.family !== 'robot') {
    ears(face, r)
    const animal = isAnimal(r)
    const fox = r.family === 'fox'
    const skin = new Color(r.skin)
    const nose = r.family === 'rabbit' ? new Color('#be7476') : new Color('#2b1d2a')
    if (animal) {
      face.oval([0, -0.255, front(0, -0.255) + 0.022], [fox ? 0.143 : 0.115, 0.086, 0.089], nose)
      face.oval(
        [-0.028, -0.217, front(0, -0.255) + 0.099],
        [0.042, 0.016, 0.011],
        nose.clone().lerp(new Color('#ffffff'), 0.185),
        0,
        12
      )
    } else {
      complexion(face, r, front)
      if (r.facialHair && r.facialHair !== 'none') {
        const tuft = new Batch(skeleton, scale, whiskerMotion)
        tuft.width = width
        whiskers(tuft, r, front)
        tuft.finish(scene, 'FacialHair')
      }
    }
    if (animal && r.family !== 'bear') {
      const spots = skin.clone().lerp(nose, 0.52)
      for (const side of [-1, 1])
        for (let j = 0; j < 3; j++) {
          const x = side * (0.25 + j * 0.064),
            y = -0.365 + (j === 1 ? 0.052 : 0)
          face.oval([x, y, front(x, y) + 0.007], [0.015, 0.015, 0.014], spots, 0, 8)
        }
    }
  }
  face.finish(scene, 'Face')
  const lids = new Batch(skeleton, scale),
    lips = new Batch(skeleton, scale)
  lids.width = lips.width = width
  eyes(lids, r, front)
  mouth(lips, r, front)
  lids.finish(scene, 'Eyes', 0.45)
  lips.finish(scene, 'Expression')
  const trim = new Batch(skeleton, scale)
  trim.width = width
  if (r.family === 'robot') pods(trim, r)
  if (r.glasses) glasses(trim, r)
  trim.finish(scene, 'Eyewear', 0.4, 0.22)
  const gems = new Batch(skeleton, scale)
  gems.width = width
  adorn(gems, r, front)
  gems.finish(scene, 'Jewelry', 0.32, 0.24)
  const hair = new Batch(skeleton, scale)
  hair.width = width
  hair.bindings = rigHair(skeleton, r, scale, width)
  const silver = Math.max(0, ageOf(r)) ** 2
  const salt = new Color(r.hairColor).lerp(new Color('#ded7d3'), 0.45 * silver)
  haircut(hair, silver > 0 && r.hair !== 'wrap' ? { ...r, hairColor: '#' + salt.getHexString() } : r)
  hair.finish(scene, 'Hairstyle', 0.63)
}

import { BufferAttribute, MathUtils, type SkinnedMesh } from 'three'
import type { Joint } from './body'

export const portraitVisemes = [
  'sil',
  'PP',
  'FF',
  'TH',
  'DD',
  'kk',
  'CH',
  'SS',
  'nn',
  'RR',
  'aa',
  'E',
  'I',
  'O',
  'U'
] as const
export type PortraitViseme = (typeof portraitVisemes)[number]

// The compositor has already applied timing, ramps and speaker emphasis. Combine
// anatomical controls without another time filter, preserving short consonants.
// Columns are jaw, round, wide, bite, tip forward, arch, curl.
const postures: Record<PortraitViseme, [number, number, number, number, number, number, number]> = {
  sil: [0, 0, 0, 0, 0, 0, 0],
  PP: [0, 0, 0, 0, 0, 0, 0],
  FF: [0.17, 0, 0.16, 1, 0, 0, 0],
  TH: [0.32, 0, 0.1, 0, 1, 0, 0],
  DD: [0.21, 0, 0.29, 0, 0, 0.24, 1],
  kk: [0.36, 0, 0.1, 0, 0, 1, 0],
  CH: [0.2, 0.53, 0, 0, 0, 0.32, 0.38],
  SS: [0.14, 0, 0.62, 0, 0, 0.29, 0.12],
  nn: [0.13, 0, 0.17, 0, 0, 0.5, 0.77],
  RR: [0.26, 0.43, 0, 0, 0, 0.23, 0.9],
  aa: [0.79, 0, 0.17, 0, 0, 0, 0],
  E: [0.33, 0, 0.81, 0, 0, 0.45, 0],
  I: [0.22, 0, 1, 0, 0, 0.8, 0],
  O: [0.55, 0.78, 0, 0, 0, 0.3, 0],
  U: [0.26, 1, 0, 0, 0, 0.63, 0]
}
const moving = portraitVisemes.slice(2).map((id) => ({ id, key: id.toLowerCase(), shape: postures[id] }))

export function mouthMixer(read: (key: string) => number) {
  const mix = new Float64Array(7)
  const weights = {
    jaw: 0,
    lipRound: 0,
    lipWide: 0,
    lipBite: 0,
    lipSeal: 0,
    tongueTip: 0,
    tongueArch: 0,
    tongueCurl: 0
  }
  return (pose?: PortraitViseme, jaw?: number) => {
    const manual = pose !== undefined || jaw !== undefined
    const seal = manual ? Number(pose === 'PP') : Math.max(read('pp'), read('mouthclose'))
    mix.fill(0)
    let total = 0
    for (const { id, key, shape } of moving) {
      const weight = manual ? Number(id === pose) : read(key)
      if (!weight) continue
      total += weight
      for (let i = 0; i < mix.length; i++) mix[i] += weight * shape[i]
    }
    // PP has priority over a fading vowel and any ARKit jaw fallback.
    const gain = Math.min(1, (1 - seal) / Math.max(total, 1e-6))
    const open = manual ? 0 : read('jawopen')
    const round = manual ? 0 : Math.max(read('mouthpucker'), read('mouthfunnel'))
    const wide = manual ? 0 : (read('mouthstretchleft') + read('mouthstretchright')) / 2
    weights.jaw = Math.max(mix[0] * gain, open * (1 - seal))
    weights.lipRound = Math.max(mix[1] * gain, round * (1 - seal))
    weights.lipWide = Math.max(mix[2] * gain, wide * (1 - seal)) * (1 - weights.lipRound)
    weights.lipBite = mix[3] * gain
    weights.lipSeal = seal
    weights.tongueTip = mix[4] * gain
    weights.tongueArch = mix[5] * gain
    weights.tongueCurl = mix[6] * gain
    return weights
  }
}

type Mouth = ReturnType<ReturnType<typeof mouthMixer>>
type Shape = Exclude<keyof Mouth, 'jaw'>
const smooth = MathUtils.smoothstep

/** Build additive controls once in bind space. The same procedure works on
 * the decimated portrait: no indices or captured geometry are baked in.
 * Offsets are in millimetres relative to the V4 eye midpoint, scaled by IPD.
 * The source jaw delta distinguishes the lip surfaces even when they touch. */
function prepare(mesh: SkinnedMesh, left: Joint, right: Joint, isTongue: boolean) {
  const original = mesh.geometry
  const names = mesh.morphTargetDictionary
  const weights = mesh.morphTargetInfluences
  const jaw = names && original.morphAttributes.position?.[names.jaw]
  if (!weights || !names || !original.morphTargetsRelative || !jaw) return
  // seatCollar already made a private skin. The tongue also needs its own
  // geometry, so rebinding never accumulates targets on the loaded asset.
  const g = isTongue ? original.clone() : original
  const positions = g.attributes.position
  const centre = left.position.clone().lerp(right.position, 0.5)
  const mm = left.position.distanceTo(right.position) / 59
  const targetNames: Shape[] = isTongue
    ? ['tongueTip', 'tongueArch', 'tongueCurl']
    : ['lipRound', 'lipWide', 'lipBite', 'lipSeal']
  const controls = targetNames.map((name) => {
    const target = new BufferAttribute(new Float32Array(positions.count * 3), 3)
    target.name = name
    return target
  })
  for (let i = 0; i < positions.count; i++) {
    const y = (positions.getY(i) - centre.y) / mm + 64.5
    if (y < -28 || y > 18) continue
    const z = (positions.getZ(i) - centre.z) / mm + 41
    const x = (positions.getX(i) - centre.x) / mm
    const side = Math.abs(x)
    if (isTongue) {
      // Form a narrow front edge between the incisors for TH. For alveolar
      // sounds lift the tip behind the teeth. Velars lift the back instead.
      // Exclude the floor of the mouth, which shares this mesh.
      const tip = smooth(z, 41, 60) * (1 - smooth(side, 3, 13)) * smooth(y, -13, -8)
      const arch = smooth(z, 8, 29) * (1 - smooth(z, 37, 52)) * (1 - smooth(side, 6, 23))
      controls[0].setXYZ(
        i,
        0,
        (-4.35 + (y + 5.7) * 0.69 - y - (jaw.getY(i) * postures.TH[0]) / mm) * tip * mm,
        14.6 * tip * mm
      )
      controls[1].setY(i, 5 * arch * mm)
      controls[2].setXYZ(i, 0, 6 * tip * mm, -2.5 * tip * mm)
      continue
    }
    if (side >= 38 || z <= 43) continue
    const width = 1 - smooth(side, 14, 38)
    const height = 1 - smooth(Math.abs(y), 6, 18)
    const face = smooth(z, 43, 61) * height * width
    const lip = face * (1 - smooth(side, 13, 23))
    const lower = smooth(-jaw.getY(i) / mm, 3, 15)
    // Corners draw inward and the centre projects for O/U. E/I stretch the
    // corners out and up, keeping the philtrum and chin outside the mask.
    controls[0].setXYZ(i, -0.35 * x * face * mm, 1.6 * lower * lip * mm, (3.1 * face + 2.65 * lip) * mm)
    controls[1].setXYZ(
      i,
      0.192 * x * face * mm,
      (1.7 * smooth(side, 5, 18) * face + 0.78 * (1 - 2 * lower) * lip) * mm,
      0
    )
    // FF rolls the lower lip against the upper incisors. PP compresses the
    // visible lips toward the seam without opening the existing jaw.
    controls[2].setXYZ(i, 0, (2.15 * (1 - lower) + 0.28 * lower) * lip * mm, -1.36 * lower * lip * mm)
    controls[3].setXYZ(i, 0, -0.23 * y * lip * mm, -0.85 * smooth(z, 71, 75) * lip * mm)
  }
  const bindings = { ...names }
  const values = weights.slice()
  const normal = g.morphAttributes.normal
  // All attributes must have the same target count. Preserve authored
  // normal deltas, sharing the zero normal offset on the new controls.
  const flat = normal ? new BufferAttribute(new Float32Array(positions.count * 3), 3) : undefined
  const base = values.length
  controls.forEach((attr, index) => {
    g.morphAttributes.position!.push(attr)
    if (flat) normal!.push(flat)
    bindings[targetNames[index]] = base + index
    values.push(0)
  })
  mesh.geometry = g
  mesh.morphTargetDictionary = bindings
  mesh.morphTargetInfluences = values
  return {
    apply(mouth: Mouth) {
      for (let i = 0; i < targetNames.length; i++) values[base + i] = mouth[targetNames[i]]
    },
    dispose() {
      mesh.morphTargetDictionary = names
      mesh.morphTargetInfluences = weights
      mesh.geometry = original
      if (isTongue) g.dispose()
    }
  }
}

export function mouthShapes(skin: SkinnedMesh, surfaces: SkinnedMesh[], left: Joint, right: Joint) {
  const lip = prepare(skin, left, right, false)
  const tongue = surfaces.find((mesh) => !Array.isArray(mesh.material) && mesh.material.name === 'tongue')
  const oral = tongue && prepare(tongue, left, right, true)
  return {
    apply(mouth: Mouth) {
      lip?.apply(mouth)
      oral?.apply(mouth)
    },
    dispose() {
      lip?.dispose()
      oral?.dispose()
    }
  }
}

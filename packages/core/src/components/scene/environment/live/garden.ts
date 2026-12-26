import * as T from 'three'
import { type Kit, type V, tau } from '../dioramas/kit'
import type { EnvironmentPreset } from '../environmentTypes'
import { shoreline } from './banks'
import { aquarium } from './aquarium'
import { undergrowth, plantBed, type Perch, type Plant } from './botany'
import { bedsFor, habitats } from './planting'
import { grade, surveys } from './places'
import { trees } from './trees'
import { wildlife } from './wildlife'
import { woodland } from './woodland'

const heights: Record<Plant, number> = {
  grass: 0.8,
  reed: 1.34,
  basil: 0.58,
  lettuce: 0.39,
  lavender: 0.66,
  fern: 0.77,
  ivy: 0.51,
  daisy: 0.68,
  lupine: 0.94,
  poppy: 0.73
}

// Caps and drip rings share the same batches as the ground planters.
// Only the thin translucent side walls need their own material.
function growLight(k: Kit, group: T.Group, [x, y, z]: V, r: number, color: string) {
  const h = 1.55 * r
  const pane = k.add(
    new T.Mesh(
      new T.CylinderGeometry(0.94 * r, 0.94 * r, h, 24, 1, true),
      new T.MeshStandardMaterial({
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        color: '#b4e7ef',
        roughness: 0.14,
        metalness: 0.4
      })
    ),
    [x, y + h / 2, z],
    group
  )
  pane.raycast = () => {}
  for (let i = 0; i < 3; i++) {
    const a = (i * tau) / 3 + 0.96
    k.drum([x + 0.955 * r * Math.sin(a), y + h / 2, z + 0.955 * r * Math.cos(a)], 0.016, 0.016, h, '#5a7181', 8, group)
  }
  k.drum([x, y + h, z], r, r, 0.072, '#d0d9cd', 24, group)
  k.drum([x, y + h - 0.042, z], 0.95 * r, 0.95 * r, 0.018, color, 24, group, true)
  k.drum([x, y + h + 0.045, z], 0.64 * r, 0.64 * r, 0.035, '#526570', 24, group)
}

export function garden(k: Kit, id: EnvironmentPreset) {
  const { vessel } = habitats[id]
  const { bend, accent } = surveys[id]
  const tufts: V[] = []
  const perches: Perch[] = []
  const group = k.add(new T.Group(), [0, 0, 0])
  group.name = 'garden-' + id
  const seed = id.split('').reduce((v, c) => Math.imul(v, 31) + c.charCodeAt(0), 19) >>> 0
  const greenhouses = vessel === 'glass'
  bedsFor(id).forEach(({ x, z, radius: r, plant, tree }, index) => {
    const y = grade(id, x, z)
    const wild = !!tree || vessel === 'rock'
    const clay = vessel === 'clay'
    const h = wild ? 0.21 * r : (clay ? 1.14 : greenhouses ? 0.93 : 0.78) * r
    const top = y + h
    const flat = z - r > -1 || z + r < -11
    // Bury the downhill edge of the footing and raise the planting surface
    // above the uphill edge. No tilted pots on the sloping promenade.
    const sink = flat ? 0.009 : grade(id, x, z - r) - grade(id, x, z + r)
    if (flat) k.shadow([x, y + 0.009, z], 3.4 * r, 3 * r)
    if (wild) {
      k.rock([x, y - 0.06 * r, z], [1.03 * r, 0.35 * r + sink * 0.46, r], '#54432f', [0.0, index, 0], group)
      for (let j = 0; j < 11; j++) {
        const a = (tau * j) / 11 + index
        const px = x + 0.86 * r * Math.sin(a),
          pz = z + 0.86 * r * Math.cos(a)
        const d = 0.13 + 0.058 * Math.cos(2 * j + index)
        k.rock(
          [px, grade(id, px, pz) + 0.032, pz],
          [r * 0.29, d, r * 0.17],
          ['#6d6957', '#84816b', '#685f4d'][j % 3],
          [0.25, a, 0.11],
          group
        )
      }
    } else {
      const skin = clay
        ? ['#b46143', '#8c472e', '#b56a50'][index % 3]
        : vessel === 'oak'
          ? '#66442d'
          : vessel === 'iron'
            ? '#466063'
            : greenhouses
              ? '#ced2c9'
              : '#79766e'
      const foot = clay ? r * 0.72 : r * 0.95
      if (greenhouses && index === 0) aquarium(k, id, [x, y, z], r, h)
      else k.drum([x, y + (h - sink) / 2, z], r, foot, h + sink, skin, 24, group)
      if (vessel === 'oak') {
        for (let j = 0; j < 22; j++) {
          const a = (tau * j) / 22
          k.box(
            [x + 0.962 * r * Math.sin(a), y + (h - sink) / 2, z + 0.962 * r * Math.cos(a)],
            [0.268 * r, h + sink, 0.1 * r],
            ['#915e38', '#795331', '#a27951'][j % 3],
            [0, a, 0],
            group
          )
        }
      }
      const rim = clay ? '#c37a55' : vessel === 'slate' ? '#a39983' : '#343f45'
      k.drum([x, top - 0.079 * r, z], 1.04 * r, 1.04 * r, clay ? 0.21 * r : 0.094 * r, rim, 24, group)
      k.drum(
        [x, y + 0.13 * h, z],
        foot * 1.075,
        foot * 1.075,
        0.068 * r,
        greenhouses ? accent : rim,
        24,
        group,
        greenhouses
      )
      k.drum([x, top + 0.009, z], 0.92 * r, 0.92 * r, 0.026, '#423025', 24, group)
      if (greenhouses) growLight(k, group, [x, top, z], r, '#ceffe6')
    }
    // Small traces of the incident the companion describes on arrival.
    if (index === 0) {
      const px = x - 0.26 * Math.sign(x),
        pz = z + 0.33
      if (['kitchen', 'museum-1970s', 'museum-1980s', 'datacenter-1970s', 'cinder-gate'].includes(id)) {
        k.box([px, top + 0.13, pz], [0.025, 0.32, 0.02], '#c9aa70', [0.18, -0.3, 0], group)
        k.box(
          [px, top + 0.26, pz + 0.03],
          [0.18, 0.107, 0.012],
          id === 'cinder-gate' ? '#b58739' : '#f3e2b5',
          [-0.2, -0.3, 0],
          group
        )
        for (let j = 0; j < 3; j++)
          k.box(
            [px, top + 0.28 - j * 0.016, pz + 0.039 + j * 0.003],
            [0.09 - j * 0.014, 0.006, 0.009],
            '#633f2b',
            [-0.2, -0.3, 0],
            group
          )
      }
      if (['museum-1990s', 'tidewatch', 'workshop'].includes(id))
        k.ring(
          [px, top + 0.088, pz],
          0.142,
          0.015,
          id === 'museum-1990s' ? '#2e77d5' : '#cb452c',
          [-1.08, 0, 0.23],
          group
        )
      if (id === 'storm-orchard') {
        k.rock([px, top + 0.037, pz], [0.086, 0.081, 0.082], '#c5441c', undefined, group)
        k.beam([px, top + 0.1, pz], [px + 0.024, top + 0.145, pz], 0.006, '#533720', group)
      }
    }
    if (!greenhouses) {
      const density = wild ? 46 : 21
      for (let j = 0; j < density; j++) {
        const a = j * 2.4 + index
        const dist = r * (0.27 + 0.53 * Math.sqrt(j / density))
        const px = x + dist * Math.sin(a),
          pz = z + dist * Math.cos(a)
        const py = wild ? Math.max(grade(id, px, pz), y + 0.19 * r * (1 - (dist / r) ** 2)) : top + 0.02
        tufts.push([px, py, pz])
      }
    }
    const width = r * (wild ? 1.49 : greenhouses ? 0.97 : 1.2)
    const height = greenhouses
      ? Math.min(heights[plant], r * 0.98)
      : heights[plant] * (index === 0 ? 1.19 : 0.88 + 0.16 * Math.cos(index + bend))
    plantBed(
      k,
      plant,
      [x, top + (wild ? -0.042 : 0.018), z],
      width,
      width,
      greenhouses && index > 0 ? height * 0.41 : height,
      seed + index * 73
    )
    // Flower drifts grow out of the same soil as the original story plants,
    // without consuming a new patch of the walking floor.
    if (index === 0 || (index < 6 && !greenhouses)) {
      const { flower } = wildlife[id]
      const h = greenhouses ? 0.56 * r : flower === 'thrift' ? 0.39 : flower === 'nasturtium' ? 0.52 : 0.77
      const direction = index === 0 ? bend * 0.37 : index * 2.4 + bend
      const reach = greenhouses ? 0.54 : index === 0 ? 0.61 : 0.47
      const perch = plantBed(
        k,
        flower,
        [x + r * reach * Math.sin(direction), top + (wild ? -0.056 : 0.015), z + r * reach * Math.cos(direction)],
        r * 0.66,
        r * 0.48,
        h,
        seed + 444 + index
      )
      if (perch && z > 2) perches.push(perch)
    }
  })
  if (id === 'storm-orchard') {
    // Preserve the bare tracks the cart wore through the grass.
    for (let i = 0; i < 130; i++) {
      const cx = k.random() * 27 - 13.5,
        cz = k.random() * 28 - 17
      for (let j = 0; j < 12; j++) {
        const x = cx + k.random() * 1.77 - 0.9,
          z = cz + k.random() * 1.35 - 0.67
        const track = 4 * Math.sin(1.72 + z * 0.27) + 0.37 * z
        if (Math.abs(x - track) < 1.33 || Math.abs(x) < 1.85) continue
        tufts.push([x, grade(id, x, z), z])
      }
    }
  }
  undergrowth(k, tufts, seed)
  const dry = ['record-shop', 'museum-1990s', 'retrofutura', 'cinder-gate'].includes(id)
  undergrowth(k, shoreline(id), seed + 737, dry ? 1.63 : 2.23, dry ? '#675932' : '#354b20', dry ? '#ead38b' : '#98b659')
  trees(k, woodland(id))
  return perches
}

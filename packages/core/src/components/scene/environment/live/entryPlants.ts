import { CylinderGeometry, Mesh, MeshStandardMaterial } from 'three'
import { elevation } from '../dioramas/ground'
import { polar, tau, type Kit, type V } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { birds } from './birds'
import { aquarium } from './aquarium'
import { wildlife } from './wildlife'
import { plantBed, type Plant, type Specimen } from './botany'
import { habitats } from './planting'

// Keep the saucer on the measured support surface. Offset the planting plane
// slightly below the lip so the roots disappear into the compost.
function pot(k: Kit, plant: Specimen, [x, y, z]: V, r: number, height: number, glaze: string, seed: number) {
  const top = y + 1.34 * r
  k.drum([x, y + 0.06 * r, z], 0.94 * r, 0.87 * r, 0.12 * r, glaze, 24)
  k.drum([x, y + 0.71 * r, z], r, 0.68 * r, 1.26 * r, glaze, 24)
  k.ring([x, top - 0.12 * r, z], r, 0.06 * r, glaze)
  k.drum([x, top, z], 0.98 * r, 0.98 * r, 0.17 * r, glaze, 24)
  k.drum([x, top + 0.05 * r, z], 0.88 * r, 0.88 * r, 0.08 * r, '#3d2e21', 24)
  plantBed(k, plant, [x, top + 0.09 * r, z], 1.12 * r, 1.12 * r, height, seed)
}

// Small insulated propagators. The station and flight crews can see the
// seedlings through the clear sides, under a strip light in the lid.
function nursery(k: Kit, plant: Plant, [x, y, z]: V, seed: number, aquaponic = false) {
  const shell = '#d5dcd4'
  if (aquaponic) aquarium(k, 'star-ferry', [x, y, z], 0.313, 0.15)
  else k.drum([x, y + 0.075, z], 0.32, 0.26, 0.15, shell, 24)
  k.drum([x, y + 0.15, z], 0.29, 0.29, 0.01, '#372e31')
  for (let i = 0; i < 3; i++) {
    const [dx, , dz] = polar((tau * i) / 3 + 0.53, 0.303, 0)
    k.drum([x + dx, y + 0.36, z + dz], 0.013, 0.013, 0.46, '#647185', 8)
  }
  const glass = new MeshStandardMaterial({
    color: '#b8daeb',
    transparent: true,
    opacity: 0.16,
    roughness: 0.17,
    depthWrite: false
  })
  k.add(new Mesh(new CylinderGeometry(0.3, 0.3, 0.42, 24, 1, true), glass), [x, y + 0.36, z])
  k.drum([x, y + 0.59, z], 0.29, 0.32, 0.057, shell, 24)
  k.ring([x, y + 0.556, z], 0.253, 0.012, '#c2ffe3', undefined, undefined, true)
  plantBed(k, plant, [x, y + 0.155, z], 0.37, 0.37, 0.29, seed)
}

// Echo the botanical clue at the far destination in the opening set. The
// desks, benches and loudspeaker use the baked room's world-space heights.
export function entryPlants(k: Kit, id: JourneyId) {
  const { flower } = wildlife[id]
  const [plant, companion] = habitats[id].greens
  // Over the outdoor clearings the same species can be seen before
  // travelling. The pier already has its own flock of sea birds.
  if (id === 'storm-orchard' || id === 'cinder-gate' || id === 'aurora-post') birds(k, id, 'story')
  switch (id) {
    case 'old-gate':
      for (const side of [-1, 1]) {
        plantBed(k, plant, [side * 2.84, 0.01, -2.8], 0.81, 0.31, 0.44, 68 + side)
        plantBed(k, flower, [side * 2.56, 0.01, -2.61], 0.32, 0.27, 0.32, 14 + side)
      }
      return
    case 'northern-lights':
      nursery(k, plant, [-2.44, 0, -1.54], 32)
      return nursery(k, companion, [-2.38, 0, -2.28], 43)
    case 'star-deck':
      nursery(k, plant, [2.74, 0, -2.5], 54)
      return nursery(k, companion, [2.77, 0, -1.74], 34)
    case 'concert-stage':
      for (const s of [-1, 1]) {
        pot(k, plant, [s * 3.4, 0, -3.14], 0.24, 1.02, '#445965', 62 + s)
        pot(k, flower, [s * 3.06, 0, -2.82], 0.17, 0.48, '#5a483b', 17 + s)
      }
      return
    case 'kitchen':
      pot(k, flower, [-1.88, 0.9, -1.81], 0.146, 0.4, '#386159', 30)
      return pot(k, plant, [-1.53, 0.9, -1.83], 0.136, 0.37, '#b55d3a', 43)
    case 'workshop':
      pot(k, 'palm', [2.78, 0.92, -2.79], 0.168, 0.87, '#7b4734', 63)
      return pot(k, plant, [2.42, 0.92, -2.9], 0.126, 0.48, '#798889', 37)
    case 'observatory':
      pot(k, 'palm', [2.59, 0.776, -0.943], 0.158, 0.86, '#506a85', 19)
      return pot(k, plant, [2.33, 0.776, -1.21], 0.119, 0.36, '#506a85', 16)
    case 'record-shop':
      plantBed(k, 'pothos', [-1.8, 1.398, -3.15], 0.28, 0.26, 0.61, 132)
      return pot(k, plant, [-1.8, 1.205, -3.15], 0.137, 0.45, '#c68647', 51)
    case 'retrofutura':
      pot(k, 'palm', [-2.21, 0.803, -0.67], 0.145, 0.72, '#a2b8b4', 81)
      return pot(k, plant, [-1.915, 0.803, -0.615], 0.098, 0.32, '#d78649', 64)
    case 'datacenter-1970s':
      pot(k, 'palm', [-1.13, 0.74, -1.53], 0.147, 0.67, '#cc6d36', 794)
      return pot(k, plant, [-0.81, 0.74, -1.51], 0.128, 0.43, '#e2c998', 71)
    case 'gaussian-workshop':
      pot(k, flower, [-0.25, 0.923, -1.85], 0.13, 0.49, '#c97451', 36)
      return pot(k, plant, [-0.54, 0.923, -1.94], 0.125, 0.38, '#596871', 85)
    case 'none':
      for (const s of [-1, 1]) pot(k, 'palm', [s * 3.92, 0, -2.69], 0.285, 1.85, '#804236', 85 + s)
      for (const side of [-1, 1]) pot(k, plant, [side * 3.95, 0, -1.94], 0.26, 0.72, '#b06b48', 59 + side)
      return
    case 'museum-1960s':
    case 'museum-1970s':
    case 'museum-1980s':
    case 'museum-1990s': {
      // Suspend the pots from the gallery ceiling above the side exhibits.
      const palette = {
        'museum-1960s': ['#9b7954', 1960],
        'museum-1970s': ['#bf6029', 1970],
        'museum-1980s': ['#606387', 1980],
        'museum-1990s': ['#90acac', 1990]
      } as const satisfies Record<typeof id, readonly [string, number]>
      const [glaze, era] = palette[id]
      for (const side of [-1, 1]) {
        const x = side * 2.48,
          z = -2.35,
          y = side < 0 ? 2.09 : 2.22
        pot(k, side < 0 ? plant : companion, [x, y, z], 0.215, 0.53, glaze, era + side)
        plantBed(k, 'pothos', [x, y + 0.303, z], 0.44, 0.44, 0.7 + 0.063 * side, era * 11 + side)
        for (let i = 0; i < 3; i++) {
          const [dx, , dz] = polar((tau * i) / 3, 0.21, 0)
          k.beam([x + dx, y + 0.27, z + dz], [x, 3.59, z], 0.006, '#725943')
        }
      }
      return
    }
    case 'star-ferry':
      plantBed(k, flower, [-2.52, 0.625, -1.59], 0.145, 0.128, 0.235, 31)
      nursery(k, plant, [-2.67, 0.47, -1.58], 99)
      nursery(k, companion, [2.65, 0.47, -1.58], 42, true)
      return
    case 'aurora-post':
      plantBed(k, flower, [2.52, elevation(2.66, -1.6, id) + 0.155, -1.57], 0.136, 0.14, 0.255, 16)
      nursery(k, plant, [2.66, elevation(2.66, -1.6, id), -1.6], 14)
      return
    case 'tidewatch':
      // Reed baskets strapped over the outer pilings, clear of the rope.
      for (const z of [-0.78, 0.12]) {
        k.beam([-2.08, 0.08, z], [-2.44, 0.08, z], 0.067, '#74523c')
        plantBed(k, flower, [-2.42, 0.42, z + 0.092], 0.19, 0.14, 0.33, z > 0 ? 46 : 148)
        pot(k, plant, [-2.42, 0.14, z], 0.198, 0.64, '#906348', Math.round(z * 100) + 100)
      }
      return
    case 'storm-orchard':
    case 'cinder-gate':
      // Scatter small patches along the rear verge. Sample terrain for each
      // pocket instead of stretching one flat bed across the bank.
      for (let i = 0; i < 8; i++) {
        const x = id === 'storm-orchard' ? -3.44 + i * 0.58 : (i % 2 ? 1 : -1) * (1.63 + 0.43 * Math.floor(i / 2))
        const z = (id === 'cinder-gate' ? -2.71 : -4.48) + 0.33 * Math.sin(i * 2.17)
        plantBed(
          k,
          i % 3 ? plant : companion,
          [x, elevation(x, z, id) - 0.025, z],
          0.61,
          0.43,
          0.36 + 0.11 * (i % 3),
          211 + i
        )
        if (i % 2 === 1) {
          const dz = id === 'storm-orchard' ? 0.35 : -0.33
          plantBed(
            k,
            flower,
            [x + 0.14, elevation(x + 0.14, z + dz, id) - 0.028, z + dz],
            0.52,
            0.36,
            id === 'storm-orchard' ? 0.67 : 0.49,
            312 + i
          )
        }
      }
  }
}

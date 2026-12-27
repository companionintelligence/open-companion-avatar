import type { JourneyId } from '../environmentTypes'
import { bankHeight } from './banks'
import { bedsFor, habitats } from './planting'
import { grade } from './places'
import { treeRandom, type TreeSite } from './trees'

type Palette = [TreeSite['kind'], string, TreeSite['kind'], string]

// The second canopy rises above the local dominant tree. The understory
// is also used around its roots, so these colours repeat at walking height.
const companions: Record<JourneyId, Palette> = {
  'old-gate': ['cypress', '#435039', 'juniper', '#757d51'],
  'northern-lights': ['birch', '#85a368', 'juniper', '#507757'],
  'star-deck': ['lemon', '#65a23d', 'hazel', '#71b94b'],
  'concert-stage': ['alder', '#687342', 'dogwood', '#a34c39'],
  kitchen: ['cypress', '#3c6741', 'lemon', '#649333'],
  workshop: ['poplar', '#638032', 'dogwood', '#a94027'],
  observatory: ['cedar', '#407573', 'juniper', '#708d7a'],
  'record-shop': ['cypress', '#375b52', 'buckthorn', '#94a978'],
  retrofutura: ['poplar', '#889548', 'juniper', '#3e6161'],
  'datacenter-1970s': ['alder', '#637b48', 'hazel', '#979e53'],
  'museum-1960s': ['alder', '#477941', 'dogwood', '#933a29'],
  'museum-1970s': ['poplar', '#bc963a', 'hazel', '#748b3e'],
  'museum-1980s': ['cypress', '#3d644e', 'dogwood', '#b56150'],
  'museum-1990s': ['birch', '#889546', 'buckthorn', '#809578'],
  'gaussian-workshop': ['cedar', '#386860', 'hazel', '#91a946'],
  none: ['cedar', '#2f5851', 'dogwood', '#b45729'],
  'cinder-gate': ['poplar', '#d3882b', 'hazel', '#849242'],
  tidewatch: ['pine', '#3a6150', 'juniper', '#658576'],
  'aurora-post': ['birch', '#98b947', 'juniper', '#477b63'],
  'storm-orchard': ['alder', '#446747', 'hazel', '#9aa53b'],
  'star-ferry': ['lemon', '#6a9229', 'hazel', '#8cad53']
}

export function woodland(id: JourneyId): TreeSite[] {
  const { grove, vessel } = habitats[id]
  const [canopy, tall, bush, low] = companions[id]
  const sites: TreeSite[] = []
  const seed = id.split('').reduce((v, c) => Math.imul(v, 31) + c.charCodeAt(0), 19) >>> 0
  const random = treeRandom(seed)
  function add(x: number, y: number, z: number, height: number, shrub: boolean, mixed: boolean, distant = false) {
    const [kind, color] = shrub ? ([bush, low] as const) : mixed || !grove ? ([canopy, tall] as const) : grove
    sites.push({
      at: [x, y, z],
      height,
      kind,
      color,
      seed: seed ^ Math.imul(Math.round(100 * x), 73856093) ^ Math.imul(Math.round(100 * z), 19349663),
      shrub,
      distant
    })
  }

  // Keep the botanical clue and approach open. Only use existing reserved
  // beds on the floor. A dwarf tree stays inside the propagation cylinder.
  for (const { x, z, radius, tree } of bedsFor(id).slice(1)) {
    const y = grade(id, x, z)
    if (vessel === 'glass') {
      add(x, y + radius * 0.93, z, radius * (1.05 + 0.12 * random()), sites.length % 3 === 1, true)
    } else if (tree) {
      add(x, y, z, tree, false, false)
      for (let j = 0; j < 2; j++) {
        const a = random() * 2 + Math.PI * j
        const px = x + 0.52 * radius * Math.sin(a)
        const pz = z + 0.52 * radius * Math.cos(a)
        add(px, Math.max(y + radius * 0.09, grade(id, px, pz)), pz, 0.87 + random() * 0.75, true, true)
      }
    } else if (id === 'tidewatch' && Math.abs(x) > 5) {
      const sheltered = radius > 0.84
      add(x, y + radius * 0.12, z, (sheltered ? 2.4 : 0.89) + random() * 0.62, !sheltered, true)
    }
  }
  if (!grove) return sites
  const height = grove[2]
  for (const side of [-1, 1]) {
    // The far lip is level between the back walk boundary (-18) and
    // the folded edge (-19.2). Leave an open window onto the landmark.
    for (let j = 0; j < 4; j++) {
      const x = side * (6.41 + 2.46 * j + random() * 0.88)
      const z = -18.45 - random() * 0.45
      const mixed = (j === 0 && side > 0) || j === 2
      add(x, grade(id, x, z), z, height * (0.67 + 0.43 * random()) * (mixed ? 1.28 : 1), false, mixed, true)
    }
    // Loose groups of three with a gap between groups. Ask the renderer's
    // bank profile for every root, including the saplings next to the stream.
    for (let cluster = 0; cluster < 5; cluster++) {
      const center = 6.13 - cluster * 4.99 + (random() - 0.5) * 2.26
      const x = 16.32 + 0.84 * random()
      for (let j = 0; j < 3; j++) {
        const px = side * (j === 0 ? x : j === 1 ? 20.23 + random() * 0.76 : x + 0.65)
        const z = center + (j - 1) * (1.11 + random() * 0.43)
        const y = bankHeight(id, px, z)
        if (y === undefined) continue
        const scale = j === 0 ? 0.79 : j === 1 ? 1.15 : 0.22
        add(
          px,
          y - 0.22,
          z,
          height * scale * (0.84 + 0.45 * random()),
          false,
          j === 2 || (j === 1 && random() < 0.73),
          true
        )
      }
    }
  }
  return sites
}

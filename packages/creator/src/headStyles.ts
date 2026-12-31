import { Color } from 'three'
import { Batch, tau, type XYZ } from './headGeometry'
import type { Recipe } from './types'

// Both styles wrap around to the nape. A deep lower hem rolls into the
// head below the visible edge to keep the profile closed in a back view.
export function crown(m: Batch, r: Recipe) {
  const fabric = r.hair === 'wrap',
    hue = new Color(r.hairColor),
    trim = new Color(r.accent)
  const machine = r.family === 'robot'
  const width = machine ? 1.167 : r.family === 'bear' ? 1.2 : 1.137
  const depth = machine ? 1.069 : 1.059
  const highlight = hue.clone().lerp(new Color('#ffebe5'), 0.064)
  const shade = hue.clone().multiplyScalar(0.52)
  const rows = fabric ? 48 : 24
  m.rings(
    fabric ? 66 : 96,
    rows,
    (a, v) => {
      const row = Math.round(v * rows)
      const t = Math.max(0, (row - 2) / (rows - 2))
      const front = Math.cos(a),
        side = Math.sin(a)
      const earGap = r.family === 'person' || r.family === 'elf' ? 0.347 * side ** 6 : 0
      const rim = 1.775 - 0.876 * front + 0.036 * Math.sin(a * 2) - earGap
      const fan = 1 - t
      const phi = fan * rim + (fabric ? 0.204 * Math.sin(Math.PI * t) * Math.sin(a + 0.85) : 0)
      const fullness = Math.sin(phi)
      const press = fabric ? Math.cos(tau * 4.1 * t - 0.1) : Math.cos(24 * a + 1.45 * Math.sin(t * Math.PI))
      const texture = fabric ? 0.039 * press : 0.047 * press * fullness
      const hem = row === 0 ? 0.73 : row === 1 ? 0.965 : 1
      // Fit the boxy robot casing by projecting the unit sphere to its superellipsoid.
      const flat = machine
        ? (Math.abs(fullness * side) ** 3.45 + Math.abs(fullness * front) ** 3.45 + Math.abs(Math.cos(phi)) ** 3.45) **
          (-1 / 3.45)
        : 1
      const radius = hem * (1 + texture) * flat
      const x = width * fullness * side * radius
      const y = (fabric ? 1.256 : 1.14) * Math.cos(phi) * radius + 0.02
      const z = depth * front * fullness * radius - 0.018
      const line = fabric && (row === 3 || row === 4 || row === 14 || row === 15)
      const color = line
        ? trim
        : hue.clone().lerp(press < 0 ? shade : highlight, (press < 0 ? 0.73 : fabric ? 0.35 : 0.2) * Math.abs(press))
      m.point([x, y, z], color)
    },
    false,
    true
  )
  if (fabric) {
    // A gathered rosette and folded fabric end at one temple.
    const x = -0.43,
      y = 1.04,
      z = machine ? 0.822 : 0.635
    for (let i = 0; i < 7; i++) {
      const a = (tau * i) / 7
      m.oval(
        [x + 0.222 * Math.sin(a), y + 0.203 * Math.cos(a), z],
        [0.128, 0.236, 0.132],
        i % 2 ? highlight : hue,
        -a + 0.4,
        14
      )
    }
    m.oval([x, y, z + 0.106], [0.201, 0.184, 0.157], hue, 0.52)
    m.sweep(
      [
        [x - 0.159, y + 0.13, z + 0.183],
        [x, y, z + 0.27],
        [x + 0.15, y - 0.106, z + 0.157]
      ],
      0.018,
      trim,
      14
    )
    m.sweep(
      [
        [x - 0.114, y + 0.138, z + 0.182],
        [x + 0.049, y + 0.017, z + 0.262],
        [x + 0.169, y - 0.091, z + 0.157]
      ],
      0.012,
      trim,
      14
    )
    return
  }
  for (const s of [-1, 1]) {
    m.section = ''
    const wide = machine || r.family === 'bear'
    const x0 = wide ? 1.173 : 1.087
    // Feed parallel front sections into the two side plaits.
    for (let lane = 0; lane < 3; lane++) {
      const lateral = lane * 0.146
      const p: XYZ[] = [
        [s * 0.019, 0.749 + lane * 0.14, 0.733 - lane * 0.157],
        [s * 0.456, 0.68 + lateral, 0.684 - lateral * 0.95],
        [s * 0.797, 0.522 + lateral, 0.518 - lateral],
        [s * (width - 0.113), 0.249 + lateral, 0.21 - lateral],
        [s * (width - 0.09), 0.209, -0.188 - lateral],
        [s * x0, -0.149, -0.524]
      ]
      if (machine)
        for (let i = 0; i < 3; i++) {
          p[i][2] += 0.173 + 0.049 * i
          p[i][1] += 0.09 + 0.026 * i
        }
      m.sweep(
        p,
        (t) => (0.12 + 0.049 * Math.sin(Math.PI * t)) * (0.88 + lane * 0.02),
        hue.clone().lerp(highlight, 0.065 * lane),
        23,
        1,
        10
      )
    }
    // A three-strand braid alternates the over and under crossings.
    // The lower section hangs behind the shoulders, away from the neck.
    m.section = s > 0 ? 'HairLeft' : 'HairRight'
    const axis = (t: number): XYZ => [
      s * (x0 + 0.111 * Math.sin(Math.PI * t) - 0.061 * t),
      0.073 - 1.422 * t,
      -0.46 - 0.565 * Math.sin(t * 1.57)
    ]
    for (let strand = 0; strand < 3; strand++) {
      const path: XYZ[] = Array.from({ length: 61 }, (_, i) => {
        const t = i / 60,
          a = tau * (1.98 * t + strand / 3),
          scale = 0.148 - 0.068 * t
        const [x, y, z] = axis(t)
        return [x + s * scale * Math.cos(a), y, z + 0.6 * scale * Math.sin(2 * a)]
      })
      m.sweep(
        path,
        (t) => 0.102 - 0.044 * t,
        [hue, hue.clone().lerp(highlight, 0.44), hue.clone().lerp(shade, 0.44)][strand],
        72,
        1,
        9
      )
    }
    const [x, y, z] = axis(1)
    m.sweep(
      [
        [x, y + 0.121, z],
        [x, y - 0.13, z],
        [x - 0.044 * s, y - 0.295, z - 0.04],
        [x - 0.143 * s, y - 0.388, z - 0.018]
      ],
      (t) => 0.131 * (1 - t ** 3),
      hue,
      12,
      1,
      10
    )
    m.oval([x, y, z], [0.146, 0.101, 0.143], shade)
    for (const dy of [-0.046, 0.025]) m.oval([x, y + dy, z], [0.154, 0.043, 0.152], trim, 0, 14)
    m.oval([x - 0.157 * s, y - 0.354, z - 0.014], [0.051, 0.067, 0.061], trim, 0, 12)
  }
}

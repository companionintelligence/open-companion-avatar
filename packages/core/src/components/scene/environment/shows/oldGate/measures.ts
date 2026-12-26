/**
 * Where things stand in the courtyard, metres. They are the numbers at the top of `scripts/rooms/old_gate.py`, and
 * change only together with it.
 */

/** The plane of the opening, how high its threshold is, half its width, and how high its straight sides are. */
export const gate = { z: -4.2, foot: 0.3, half: 1.1, sides: 2.1 } as const

/**
 * The front of the stones, the bottom of the hollows that the signs are carved in, and how far those are from the
 * middle.
 */
const hollow = -3.815
const ring = 1.35

export interface Place {
  at: readonly [number, number, number]
  /** Radians, about the way it faces, counterclockwise. */
  turn: number
  /** Radians, about the upright. */
  yaw: number
  /** Radians that it leans back. */
  lean?: number
  /** Metres across. */
  size: number
  /** 0 for the first to wake, 1 for the last. */
  rank: number
}

/**
 * The seventeen signs: three on each side from the foot up, then the wedges of the arch from both ends to the keystone.
 */
export const signs: readonly Place[] = [
  ...[0.65, 1.35, 2.05].flatMap((y, k) =>
    [-1, 1].map((side): Place => ({ at: [side * ring, y, hollow], turn: 0, yaw: 0, size: 0.26, rank: k / 8 }))
  ),
  ...Array.from({ length: 11 }, (_, i): Place => {
    const angle = ((i + 0.5) * Math.PI) / 11
    return {
      at: [ring * Math.cos(angle), gate.foot + gate.sides + ring * Math.sin(angle), hollow],
      turn: angle - Math.PI / 2,
      yaw: 0,
      size: 0.26,
      rank: (3 + Math.min(i, 10 - i)) / 8
    }
  })
]

/** The round hollow for a palm, in the slope of the marker stone. It answers first. */
export const palm: Place = {
  at: [-2.168, 1.022, -2.837],
  turn: 0,
  yaw: Math.PI / 5,
  lean: 0.512,
  size: 0.2,
  rank: -0.15
}

/** The fire bowls: their middle on the floor, how high the coals and the rim are, and how wide the bowl is there. */
export const bowls = [
  [-1.18, -2.9],
  [1.18, -2.9]
] as const
export const bowl = { coals: 0.95, rim: 1.0, radius: 0.32 } as const

/** The lower step under the arch, with the same middle as the gate: half its width and half its depth. */
export const step = { wide: 2.2, deep: 0.85 } as const

/** Where the paving ends: left and back, right and front. Outside it the ground rises. */
export const yard = { from: [-4.5, -5.6], to: [4.5, 4.7] } as const

/**
 * What else stands in the yard, each as a round on the floor: across, along, and its radius. They are the bowls, the
 * marker stone, the fallen capital, the column, the stump behind the marker, and the seat.
 */
export const standing = [
  ...bowls.map(([x, z]) => [x, z, 0.3]),
  [-2.25, -2.95, 0.3],
  [2.92, -3.7, 0.6],
  [3.5, -2.7, 0.55],
  [-3.7, -4.4, 0.55],
  [2.3, -0.42, 0.6]
]

/** The Moon: degrees to the right, degrees up, and its radius. */
export const moon = { right: 26, up: 14.5, radius: 1.6 } as const

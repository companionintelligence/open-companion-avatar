// Keep both actors in the same room. Narrow formats need a wider vertical
// field of view and a lower camera so that the second actor stays in shot.
export const cameraDistance = 3.3
export const frameNames = ['wide', 'square', 'portrait'] as const
export type Frame = (typeof frameNames)[number]

export const framing = {
  wide: { label: 'Wide', ratio: '16:9', height: 1.49, fov: 17, spacing: 0.4 },
  square: { label: 'Square', ratio: '1:1', height: 1.3, fov: 24, spacing: 0.33 },
  portrait: { label: 'Portrait', ratio: '9:16', height: 0.96, fov: 39, spacing: 0.3 }
}

export function clockLabel(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

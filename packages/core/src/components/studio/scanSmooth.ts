import type { Surface } from './scanSurface'

// Suppress short terraces in the chin, neck and scalp before unwrapping.
// Paired positive and negative Laplacian passes retain broad curvature.
// Never move measured finger patches or the denser eyelid and lip samples.
export function smoothProfile({ positions: p, indices: tri, fingerTags }: Surface) {
  const n = p.length / 3
  const weight = new Float32Array(n),
    target = new Float32Array(n)
  const count = new Uint16Array(n)
  const links: number[] = []
  const clamp = (x: number) => Math.max(0, Math.min(1, x))
  for (let i = 0; i < n; i++) {
    if (fingerTags?.[i]) continue
    weight[i] = clamp((p[3 * i + 1] - 1.36) / 0.11) * clamp((0.27 - Math.abs(p[3 * i])) / 0.08)
  }
  // Accumulate both outgoing directions so inconsistent face winding
  // does not bias the silhouette. Freeze open boundaries.
  const boundary = new Int32Array(n)
  for (let k = 0; k < tri.length; k++) {
    const a = tri[k]
    if (!weight[a]) continue
    const b = tri[k % 3 === 2 ? k - 2 : k + 1],
      c = tri[k % 3 === 0 ? k + 2 : k - 1]
    boundary[a] ^= b ^ c
    links.push(a, b, c)
    target[a] += Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2])
    count[a] += 2
  }
  const active: number[] = []
  for (let i = 0; i < n; i++) {
    if (!count[i] || boundary[i]) {
      weight[i] = 0
      continue
    }
    weight[i] *= clamp(((2 * target[i]) / count[i] - 0.0017) / 0.002)
    if (weight[i]) active.push(i)
  }
  const temp = new Float32Array(p.length)
  const initial = p.slice()
  for (let pass = 0; pass < 8; pass++) {
    for (const i of active) temp[3 * i] = temp[3 * i + 1] = temp[3 * i + 2] = 0
    for (let k = 0; k < links.length; k += 3) {
      const a = 3 * links[k],
        b = 3 * links[k + 1],
        c = 3 * links[k + 2]
      for (let j = 0; j < 3; j++) temp[a + j] += p[b + j] + p[c + j]
    }
    for (const i of active) {
      const k = 3 * i
      for (let j = k; j < k + 3; j++) p[j] += (temp[j] / count[i] - p[j]) * weight[i] * (pass % 2 ? -0.53 : 0.59)
    }
  }
  for (const i of active) {
    const a = 3 * i
    const dist = Math.hypot(p[a] - initial[a], p[a + 1] - initial[a + 1], p[a + 2] - initial[a + 2])
    if (dist > 0.002) for (let j = a; j < a + 3; j++) p[j] = initial[j] + (0.002 * (p[j] - initial[j])) / dist
  }
}

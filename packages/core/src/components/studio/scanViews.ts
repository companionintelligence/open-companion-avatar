// Reserve full-size spare tiles for the highest resolution face views.
// The smaller charts for other angles occupy a separate strip.
export function atlasLayout(count: number, detail: boolean) {
  const slots = count + Number(detail)
  const cols = Math.ceil(Math.sqrt(slots * 1.5)),
    rows = Math.ceil(slots / cols)
  const priorities = Array.from({ length: detail ? cols * rows - count : 0 }, (_, j) =>
    j % 2 ? count - (j + 1) / 2 : j / 2
  )
  return { cols, rows, priorities }
}

// Choose a photograph per triangle, then minimise changes of photograph
// across shared edges. A weak view cannot win by outvoting the only
// camera with line of sight. Alternate the traversal to avoid bias.
export function coherentViews(indices: Uint32Array, scores: Float32Array[]) {
  const n = indices.length / 3
  const neighbor = new Int32Array(indices.length).fill(-1)
  const side = new Map<number, number>()
  const vertices = scores[0].length
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1]
    const key = Math.min(a, b) * vertices + Math.max(a, b)
    const other = side.get(key)
    if (other === undefined) side.set(key, i)
    else {
      neighbor[i] = Math.floor(other / 3)
      neighbor[other] = Math.floor(i / 3)
      side.delete(key)
    }
  }
  const chosen = new Uint8Array(n),
    weights = new Float32Array(scores.length * n)
  for (let i = 0; i < n; i++) {
    const a = indices[i * 3],
      b = indices[i * 3 + 1],
      c = indices[i * 3 + 2]
    let best = -1
    for (let j = 0; j < scores.length; j++) {
      const s = scores[j]
      const w = s[a] + s[b] + s[c] + 3 * Math.min(s[a], s[b], s[c])
      weights[i * scores.length + j] = w
      if (w > best) {
        best = w
        chosen[i] = j
      }
    }
    for (let j = 0; j < scores.length; j++) weights[i * scores.length + j] /= Math.max(0.000001, best)
  }
  for (let pass = 0; pass < 5; pass++) {
    let changes = 0
    for (let r = 0; r < n; r++) {
      const i = pass % 2 ? r : n - r - 1
      const a = neighbor[3 * i],
        b = neighbor[3 * i + 1],
        c = neighbor[3 * i + 2]
      const original = chosen[i]
      let best = -1
      for (let j = 0; j < scores.length; j++) {
        const value = weights[i * scores.length + j]
        if (value < 0.27) continue
        const same = Number(chosen[a] === j) + Number(chosen[b] === j) + Number(chosen[c] === j)
        const cost = value + 0.19 * same
        if (cost > best) {
          chosen[i] = j
          best = cost
        }
      }
      if (original !== chosen[i]) changes++
    }
    if (!changes) break
  }
  return chosen
}

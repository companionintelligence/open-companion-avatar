import { type BufferGeometry, SkinnedMesh, type AnimationClip, type Object3D } from 'three'

// Keep the solver's actual snapshots, including their normal deltas. Pick
// the worst represented fold across *all* takes, then project every sample
// onto a segment between two chosen folds (or the rest shape). Convex
// interpolation avoids extrapolating a sleeve through its pinned shoulder.
// Two adjacent keys need at most four active shapes / eight attributes.
function palette(frames: Float32Array[]) {
  const n = frames.length
  const count = frames[0].length / 3
  const probes = Math.min(count, 384)
  const samples = frames.map((frame) => {
    const sample = new Float32Array(3 * probes)
    for (let i = 0; i < probes; i++) {
      const start = Math.floor(((i + 0.5) * count) / probes) * 3
      for (let d = 0; d < 3; d++) sample[3 * i + d] = frame[start + d]
    }
    return sample
  })
  const selected: number[] = []
  // Index -1 denotes the undeformed mesh and needs no glTF target.
  const fit = samples.map((a) => ({
    left: -1,
    right: -1,
    weight: 0,
    error: a.reduce((sum, x) => sum + x * x, 0),
  }))
  const rest = new Float32Array(3 * probes)
  while (selected.length < Math.min(n, 8)) {
    let worst = -1
    for (let i = 0; i < n; i++) {
      if (!selected.includes(i) && (worst < 0 || fit[i].error > fit[worst].error)) worst = i
    }
    const right = selected.length
    const b = samples[worst]
    for (let left = -1; left < right; left++) {
      const a = left < 0 ? rest : samples[selected[left]]
      const delta = b.map((v, k) => v - a[k])
      const length2 = delta.reduce((sum, v) => sum + v * v, 0)
      if (!length2) continue
      for (let i = 0; i < n; i++) {
        let dot = 0,
          distance = 0
        for (let k = 0; k < a.length; k++) {
          const diff = samples[i][k] - a[k]
          dot += diff * delta[k]
          distance += diff * diff
        }
        const weight = Math.min(1, Math.max(0, dot / length2))
        const error = Math.max(0, distance - weight * (2 * dot - weight * length2))
        if (error < fit[i].error) fit[i] = { left, right, weight, error }
      }
    }
    fit[worst] = { left: -1, right, weight: 1, error: 0 }
    selected.push(worst)
  }
  return { selected, fit }
}

// Called only on an export copy after recording. Never compress facial shapes,
// authored morph targets or the full-resolution recording requested by the user.
export function compactClothPlayback(root: Object3D, clips: AnimationClip[]) {
  root.traverse((mesh) => {
    if (!(mesh instanceof SkinnedMesh) || !mesh.userData.workshopFabric) return
    const shapes = (mesh.geometry as BufferGeometry).morphAttributes
    const n = shapes.position?.length ?? 0
    if (n <= 8 || !shapes.position!.every((frame) => /^Cloth_\d+$/.test(frame.name))) return
    const tracks = clips.flatMap((clip) =>
      clip.tracks.filter((t) => t.name === mesh.name + '.morphTargetInfluences'),
    )
    if (!tracks.length || tracks.some((track) => track.getValueSize() !== n)) return
    const { selected, fit } = palette(shapes.position!.map((shape) => shape.array as Float32Array))
    for (const track of tracks) {
      const values = new Float32Array(track.times.length * selected.length)
      for (let i = 0; i < track.times.length; i++) {
        const row = i * selected.length
        for (let j = 0; j < n; j++) {
          const amount = track.values[i * n + j]
          if (!amount) continue
          const { left, right, weight } = fit[j]
          if (left >= 0) values[row + left] += amount * (1 - weight)
          if (right >= 0) values[row + right] += amount * weight
        }
      }
      track.values = values
    }
    for (const key of ['position', 'normal'] as const) {
      const layer = shapes[key]
      if (layer) shapes[key] = selected.map((i) => layer[i])
    }
    mesh.updateMorphTargets()
  })
}

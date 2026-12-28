// Run from the project root. Compare recorded shape weights with an independent
// solver replay of the original skeleton. Everything remains in local memory.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, basename } from 'node:path'
import { build } from 'esbuild'

const file = process.argv[2]
assert(file, 'Use node scripts/verify-cloth-recording.mjs FILE.glb')
const { outputFiles } = await build({
  stdin: {
    resolveDir: resolve('packages/core'),
    contents: `
      export { AnimationMixer, LoopOnce, NumberKeyframeTrack } from 'three'
      export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
      export { attachCloth } from './src/components/studio/liveCloth'
    `
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false
})
const { AnimationMixer, LoopOnce, NumberKeyframeTrack, GLTFLoader, attachCloth } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

const bytes = await readFile(file)
const header = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
assert(![...header.buffers, ...(header.images ?? [])].some((entry) => 'uri' in entry))
const loader = new GLTFLoader().register((parser) => ({
  name: 'MeasurementSkipMaterials',
  beforeRoot() {
    // The live skeleton, animation channels, base vertices and all loaded
    // morph buffers are unmodified. No browser or texture decode needed.
    for (const mesh of parser.json.meshes) for (const primitive of mesh.primitives) delete primitive.material
  }
}))
const { scene, animations } = await loader.parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  ''
)
const clip = animations[0]
assert(clip && clip.duration > 0 && clip.duration <= 120, 'Missing animation')
const steps = Math.round(60 * clip.duration)
const recorded = []
for (const spec of scene.userData.companionClothSolver.panels) {
  const mesh = scene.getObjectByName(spec.node)
  const g = mesh.geometry
  assert(g.morphTargetsRelative)
  const track = clip.tracks.find((t) => t.name === spec.node + '.morphTargetInfluences')
  assert(track, 'Missing recorded target weights for ' + spec.node)
  const recordedCurve = track.createInterpolant()
  const targets = g.morphAttributes.position.map((target) => {
    assert(target.isBufferAttribute && !target.normalized && target.itemSize === 3)
    return target.array
  })
  const base = g.attributes.position.array.slice()
  const count = targets.length
  assert.equal(track.getValueSize(), count)
  assert(count > 1 && count <= steps + 1)
  // Exactly the old bake policy, with the original file's shape count K.
  // Sample the same live replay at round(k*steps/(K-1)) and interpolate
  // one-hot shape weights between those times as a glTF player would.
  const keys = Array.from({ length: count }, (_, i) => Math.round((i * steps) / (count - 1)))
  const times = Float32Array.from(keys, (k) => (k * clip.duration) / steps)
  const values = new Float32Array(count * count)
  keys.forEach((_, i) => (values[i * (count + 1)] = 1))
  const baseline = new NumberKeyframeTrack('uniform', times, values).createInterpolant()
  const pose = new Float64Array(base.length)
  const metrics = {
    name: spec.node,
    vertices: base.length / 3,
    shapes: count,
    weightKeys: track.times.length,
    live: 0,
    recorded: 0,
    uniform: 0
  }
  assert(
    (Math.ceil(steps / (count - 1)) + 1) * base.byteLength < 384 * 1024 * 1024,
    'This recording exceeds the reference measurement memory limit.'
  )
  let samples = [],
    next = 1
  recorded.push({
    metrics,
    frame(i, t) {
      const weights = recordedCurve.evaluate(t)
      pose.fill(0)
      for (let k = 0; k < count; k++) {
        const w = weights[k]
        if (!w) continue
        const target = targets[k]
        for (let j = 0; j < pose.length; j++) pose[j] += w * target[j]
      }
      const current = new Float32Array(base.length)
      const position = g.attributes.position.array
      for (let j = 0; j < base.length; j++) {
        current[j] = position[j] - base[j]
        metrics.live += current[j] * current[j]
        const err = current[j] - pose[j]
        metrics.recorded += err * err
      }
      samples.push(current)
      if (i !== keys[next]) return
      for (let k = next === 1 ? 0 : 1; k < samples.length; k++) {
        const time = ((keys[next - 1] + k) * clip.duration) / steps
        const w = baseline.evaluate(time)
        const left = w[next - 1],
          right = w[next]
        const first = samples[0],
          now = samples[k]
        for (let j = 0; j < base.length; j++) {
          const err = now[j] - first[j] * left - current[j] * right
          metrics.uniform += err * err
        }
      }
      samples = [current]
      next++
    }
  })
}
const live = attachCloth(scene)
const skeleton = live.liveClip(clip)
assert.equal(clip.tracks.length - skeleton.tracks.length, recorded.length)
const mixer = new AnimationMixer(scene)
const action = mixer.clipAction(skeleton)
action.setLoop(LoopOnce, 1)
action.clampWhenFinished = true
action.play()
for (let i = 0; i <= steps; i++) {
  const time = (i * clip.duration) / steps
  mixer.setTime(time)
  if (i) live.update(1 / 60)
  for (const part of recorded) part.frame(i, time)
}
const combined = { name: 'Combined', vertices: 0, shapes: 0, weightKeys: 0, live: 0, recorded: 0, uniform: 0 }
for (const part of recorded)
  for (const key of ['vertices', 'shapes', 'weightKeys', 'live', 'recorded', 'uniform'])
    combined[key] += part.metrics[key]
const rows = recorded
  .map((p) => p.metrics)
  .concat(combined)
  .map((m) => {
    const rms = (sum) => 1000 * Math.sqrt(sum / (m.vertices * (steps + 1)))
    const live = rms(m.live),
      exported = rms(m.recorded),
      baseline = rms(m.uniform)
    assert([live, exported, baseline].every(Number.isFinite))
    return {
      garment: m.name,
      vertices: m.vertices,
      shapes: m.shapes,
      weightKeys: m.weightKeys,
      liveDisplacementMM: +live.toFixed(5),
      recordedErrorMM: +exported.toFixed(5),
      uniformErrorMM: +baseline.toFixed(5),
      reductionPercent: baseline > 1e-7 ? +(100 * (1 - exported / baseline)).toFixed(2) : null
    }
  })
console.log(
  JSON.stringify(
    {
      file: basename(file),
      duration: clip.duration,
      steps,
      samples: steps + 1,
      metric: 'RMS of bind-space displacement vectors, all garment vertices and 60 Hz samples including both endpoints',
      rows
    },
    null,
    2
  )
)

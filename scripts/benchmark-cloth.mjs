// Run with local Studio exports. Measures cloth stepping (including normals),
// excluding GLB parsing, animation sampling, geometry upload and rendering.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { createCloth, createPose, readStudioGLB } from '../packages/core/studio-assets/CompanionClothPortable.mjs'

const files = process.argv.slice(2)
assert(files.length, 'Supply one or more Studio GLBs')
const warmup = 30
const frames = 180
for (const file of files) {
  const model = readStudioGLB(await readFile(file))
  const pose = createPose(model)
  const clip = model.clips[0]
  const enabled = createCloth(model)
  const disabled = createCloth({
    ...model,
    profile: {
      ...model.profile,
      panels: model.profile.panels.map((panel) => ({ ...panel, selfCollisionDistance: 0 }))
    }
  })
  const timings = [[], []]
  const stats = enabled.panels.map((p) => ({
    mesh: p.name,
    faces: p.collision?.faces ?? 0,
    maxChecks: 0,
    contacts: 0,
    edgeContacts: 0,
    betweenGarments: 0,
    crossings: 0,
    cappedSteps: 0
  }))
  for (let i = -warmup; i < frames; i++) {
    if (i === 0) {
      enabled.reset()
      disabled.reset()
    }
    const world = pose.sample(clip, Math.max(i, 0) / 60)
    for (let round = 0; round < 2; round++) {
      // Alternate the order each frame so the same solver does not always go first.
      const index = (i + round) & 1,
        solver = index ? enabled : disabled
      const start = performance.now()
      solver.update(1 / 60, world)
      const elapsed = performance.now() - start
      if (i >= 0) timings[index].push(elapsed)
    }
    if (i < 0) continue
    enabled.panels.forEach(({ collision: c, positions }, j) => {
      if (!c) return
      assert(positions.every(Number.isFinite))
      const report = stats[j]
      report.maxChecks = Math.max(report.maxChecks, c.candidates)
      report.contacts += c.contacts
      report.edgeContacts += c.edgeContacts
      report.betweenGarments += c.betweenGarments
      report.crossings += c.crossings
      report.cappedSteps += Number(c.limited)
    })
  }
  console.log(basename(file), frames, 'steps at 60 Hz', clip?.name ?? 'rest pose')
  for (const [i, times] of timings.entries()) {
    times.sort((a, b) => a - b)
    const percentile = (q) => times[Math.floor(q * times.length)].toFixed(3)
    console.log(
      i ? 'With self-collision' : 'Without self-collision',
      'median',
      percentile(0.5),
      'ms, p95',
      percentile(0.95),
      'ms'
    )
  }
  console.table(stats)
}

#!/usr/bin/env node
// Validate the actual animated geometry without a GPU or a browser.
// Usage: node scripts/turnexport/check.mjs /private/JOB_DIR
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readProfile } from './profile.mjs'

const web = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { GLTFLoader } = await import(pathToFileURL(web.resolve('three/examples/jsm/loaders/GLTFLoader.js')))
const { MeshoptDecoder } = await import(pathToFileURL(web.resolve('three/examples/jsm/libs/meshopt_decoder.module.js')))
const { Box3, AnimationMixer } = await import(pathToFileURL(join(web.resolve('three'), '../three.module.js')))
const job = process.argv[2]
if (!job) throw Error('Pass a private turntable job directory')
const { height } = readProfile(job)
const out = join(job, 'export')
const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))
const counts = []
for (const filename of ['avatar.glb', 'avatar-low.glb', 'avatar-portable.glb']) {
  const item = manifest.files.find((f) => f.filename === filename)
  const bytes = readFileSync(join(out, filename))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256)
  const end = 20 + bytes.readUInt32LE(12)
  const json = JSON.parse(bytes.subarray(20, end).toString())
  assert.ok(!JSON.stringify(json).includes('"uri":'))
  if (filename === 'avatar-portable.glb') assert.ok(!json.extensionsRequired?.length)
  // Omit materials in memory for Node. Browser rendering is covered by views.mjs.
  for (const m of json.meshes) for (const p of m.primitives) delete p.material
  const raw = Buffer.from(JSON.stringify(json))
  assert.ok(raw.length <= end - 20)
  bytes.fill(32, 20, end)
  raw.copy(bytes, 20)
  const { scene, animations } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(await new Blob([bytes]).arrayBuffer(), '')
  scene.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(scene, true)
  const measured = bounds.max.y - bounds.min.y
  assert.ok(
    Math.abs(bounds.min.y) < 0.004 && Math.abs(measured - height) < 0.005,
    'unexpected height or foot placement'
  )
  const face = [],
    body = []
  let triangles = 0
  scene.traverseVisible((o) => {
    if (!o.isSkinnedMesh) return
    assert.equal(o.skeleton.bones.length, 80)
    const g = o.geometry
    triangles += g.index.count / 3
    if (o.morphTargetInfluences?.length) face.push(o)
    else body.push(o)
  })
  assert.ok(face.length && body.length)
  const names = Object.keys(face[0].morphTargetDictionary)
  assert.equal(names.length, 67)
  const cues = names.filter((s) => /^AA_VI_/.test(s) && !/_sil$/i.test(s))
  assert.equal(cues.length, 14)
  for (const name of cues) {
    const active = face.some((m) => {
      const delta = m.geometry.morphAttributes.position[m.morphTargetDictionary[name]]
      return delta.array.some((x) => Math.abs(x) > 1e-6)
    })
    assert.ok(active, 'No movement for ' + name)
  }
  const head = scene.getObjectByName('Bip01_Head')
  for (const name of ['Listen', 'Nod']) {
    const anim = animations.find((clip) => clip.name === name)
    assert.ok(anim)
    const before = head.quaternion.clone()
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(anim).play()
    mixer.update(0.36 * anim.duration)
    assert.ok(before.angleTo(head.quaternion) > 0.005, 'No head motion in ' + name)
    mixer.stopAllAction()
  }
  assert.equal(triangles, item.triangles)
  counts.push(triangles)
  console.log(
    filename,
    measured.toFixed(4) + ' m',
    triangles + ' triangles',
    cues.length + ' spoken shapes moved',
    animations.length + ' working clips'
  )
}
assert.ok(counts[0] === counts[2] && counts[1] < counts[0] * 0.75)

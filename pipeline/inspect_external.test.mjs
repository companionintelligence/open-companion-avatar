import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { inspect } from './inspect_external.mjs'

const here = (name) => fileURLToPath(new URL(name, import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'avatar-preflight-'))
after(() => rmSync(dir, { recursive: true, force: true }))

// Tiny binary fixtures. The inspector reads the scene and accessor metadata only.
function glb(update = () => {}) {
  const mesh = { primitives: [{ attributes: { POSITION: 0 } }] }
  const g = {
    asset: { version: '2.0' },
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    meshes: [mesh],
    buffers: [{ byteLength: 96 }],
    bufferViews: [{ buffer: 0, byteLength: 96 }],
    accessors: [
      { bufferView: 0, count: 3, componentType: 5126, type: 'VEC3' },
      { bufferView: 0, count: 3, componentType: 5121, type: 'VEC4', byteOffset: 36 },
      { bufferView: 0, count: 3, componentType: 5126, type: 'VEC4', byteOffset: 48 }
    ]
  }
  update(g, mesh.primitives[0])
  const str = JSON.stringify(g)
  const json = Buffer.from(str.padEnd(Math.ceil(str.length / 4) * 4))
  const bytes = Buffer.alloc(28 + json.length + 96)
  ;[0x46546c67, 2, bytes.length, json.length, 0x4e4f534a].forEach((v, i) => bytes.writeUInt32LE(v, 4 * i))
  json.copy(bytes, 20)
  bytes.writeUInt32LE(96, 20 + json.length)
  bytes.write('BIN', 24 + json.length)
  const file = join(dir, 'sample.glb')
  writeFileSync(file, bytes)
  return file
}

function skin(g, names) {
  const joints = names.map((name) => g.nodes.push({ name }) - 1)
  g.scenes[0].nodes.push(...joints)
  g.nodes[0].skin = 0
  g.skins = [{ joints }]
  Object.assign(g.meshes[0].primitives[0].attributes, { JOINTS_0: 1, WEIGHTS_0: 2 })
}

test('the local RPM reference has a complete set of 22 motion joints and 15 named visemes', () => {
  const report = inspect(here('rpm-mixamo-t-posed.glb'))
  assert.equal(report.kind, 'body-rig')
  assert.equal(report.rig.matched, 22)
  assert.equal(report.face.visemes.length, 15)
  assert.equal(report.face.blinks, 2)
  assert.deepEqual(report.blockers, [])
})

test('Humanoit A-pose profile with mixamorig: names is a retarget candidate', () => {
  const report = inspect(
    glb((g) => {
      const side = (s) => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((n) => s + n)
      const bones = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...side('Left'), ...side('Right')]
      skin(
        g,
        bones.map((b) => 'mixamorig:' + b)
      )
      g.nodes[0].extras = { ultrahuman: { bind: 'A', version: 1 } }
    })
  )
  assert.equal(report.kind, 'body-rig')
  assert.equal(report.rig.profile, 'Mixamo')
  assert.equal(report.face.visemes.length, 0)
  assert.equal(report.humanoitMetadata, true)
})

test('charbaby and Humanoit UE layouts use different spine segments', () => {
  for (const spines of [
    ['01', '02', '03'],
    ['01', '03', '05']
  ]) {
    const report = inspect(
      glb((g) => {
        const side = (s) =>
          ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball'].map((n) => n + '_' + s)
        skin(g, ['pelvis', ...spines.map((s) => 'spine_' + s), 'neck_01', 'head', ...side('l'), ...side('r')])
      })
    )
    assert.equal(report.kind, 'body-rig')
    assert.equal(report.rig.matched, 22)
    assert.match(report.rig.profile, spines.includes('05') ? /UE5/ : /charbaby/)
  }
})

test('Anyone3D-style channels require actual targets on a visible mesh, not names or unused skins', () => {
  for (const active of [false, true]) {
    const report = inspect(
      glb((g, p) => {
        g.meshes[0].extras = { targetNames: ['smile', 'jawOpen'] }
        g.meshes.push({ extras: { targetNames: ['viseme_aa'] }, primitives: [{ targets: [{ POSITION: 0 }] }] })
        g.skins = [{ joints: [1] }]
        g.nodes.push({ name: 'Hips' })
        if (active) p.targets = [{ POSITION: 0 }, { POSITION: 0 }]
      })
    )
    assert.equal(report.kind, active ? 'expression-mesh' : 'static-mesh')
    assert.deepEqual(report.face.visemes, [])
    assert.equal(report.face.smileJaw, active)
  }
})

test('URI buffers and images including data URIs are refused without following or echoing them', () => {
  const report = inspect(
    glb((g) => {
      g.images = [{ uri: 'data:image/png;base64,AA==' }]
      g.buffers[0].uri = '../private.bin'
    })
  )
  assert.equal(report.blockers.length, 1)
  assert.equal(report.uriCount, 2)
  assert.doesNotMatch(JSON.stringify(report), /private.bin|base64/)
})

test('mismatched weights, broken references and corrupt GLB headers do not pass', () => {
  const report = inspect(
    glb((g) => {
      skin(g, ['Hips', 'Spine'])
      g.accessors[2].count = 1
    })
  )
  assert.equal(report.blockers.length, 1)
  assert.notEqual(report.kind, 'body-rig')
  assert.throws(
    () =>
      inspect(
        glb((g) => {
          g.bufferViews[0].byteLength = 1
        })
      ),
    /exceeds/
  )
  const file = glb()
  writeFileSync(file, 'glTF')
  assert.throws(() => inspect(file), /binary glTF/)
})

test('a static 3DGS portrait needs its own viewer and cannot advertise a talking head', () => {
  const file = join(dir, 'sample.ply')
  const fields = 'x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3'.split(' ')
  for (const columns of [fields, fields.slice(0, 3)]) {
    const header = [
      'ply',
      'format binary_little_endian 1.0',
      'element vertex 2',
      ...columns.map((name) => 'property float ' + name),
      'end_header',
      ''
    ].join('\n')
    writeFileSync(file, Buffer.concat([Buffer.from(header), Buffer.alloc(8 * columns.length)]))
    const report = inspect(file)
    assert.equal(report.kind, columns.length === 3 ? 'other-ply' : 'gaussian-ply')
    assert.equal(report.points, 2)
    writeFileSync(file, header)
    assert.throws(() => inspect(file), /PLY length/)
  }
})

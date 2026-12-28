#!/usr/bin/env node
// Read only bounded metadata. Never resolve a URI, instantiate a model or send an asset anywhere.
// Exit 0 = inspected, 1 = blockers, 2 = malformed input or usage. No result certifies a rig or usage rights.
import { openSync, fstatSync, readSync, closeSync } from 'node:fs'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'

const MiB = 1024 * 1024
const check = (ok, message) => {
  if (!ok) throw new Error(message)
}
const integer = (n) => Number.isSafeInteger(n) && n >= 0
function at(list, i, label) {
  check(Array.isArray(list) && integer(i) && list[i], 'Invalid ' + label + ' reference')
  return list[i]
}

// Each row follows Studio retarget.ts's 22 joints, grouped by region here.
// Sources: azakhary/humanoit src/rig/game.js and directed-games/charbaby src/charbaby/anim/retarget.py.
const sides = (limbs, format) => ['Left', 'Right'].flatMap((side) => limbs.split(' ').map((bone) => format(side, bone)))
const rpm = sides('Shoulder Arm ForeArm Hand UpLeg Leg Foot ToeBase', (side, bone) => side + bone)
const godot = sides('Shoulder UpperArm LowerArm Hand UpperLeg LowerLeg Foot Toes', (side, bone) => side + bone)
const ue = sides(
  'clavicle upperarm lowerarm hand thigh calf foot ball',
  (side, bone) => bone + '_' + side[0].toLowerCase()
)
const rocketbox = sides('Clavicle UpperArm Forearm Hand Thigh Calf Foot Toe0', (side, bone) => side[0] + ' ' + bone)
const profiles = {
  RPM: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...rpm],
  Godot: ['Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head', ...godot],
  'UE5 / charbaby': ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', ...ue],
  'Humanoit UE5': ['pelvis', 'spine_01', 'spine_03', 'spine_05', 'neck_01', 'head', ...ue],
  Rocketbox: ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...rocketbox].map((name) => 'Bip01 ' + name)
}
const vrmJoints = profiles.Godot.map((name) => name[0].toLowerCase() + name.slice(1))

function coverage(names, vrmRoles) {
  const joints = new Set(names)
  function compare(profile, required, available = joints) {
    const missing = required.filter((name) => !available.has(name))
    return { profile, matched: required.length - missing.length, missing }
  }
  const rows = Object.entries(profiles).map(([profile, required]) => compare(profile, required))
  rows.push(compare('Mixamo', profiles.RPM, new Set(names.map((name) => name.replace(/^mixamorig:?/, '')))))
  if (vrmRoles.size) rows.push(compare('VRM humanoid', vrmJoints, vrmRoles))
  return rows.sort((a, b) => b.matched - a.matched)[0]
}

// Only count joints on instantiated skins and named, backed position targets in the default scene.
// A skinned hat plus a disconnected armature must not add up to one walking body.
function inspectScene(g, blockers) {
  const scene = at(g.scenes, g.scene ?? 0, 'scene')
  const vrm = new Map()
  for (const { bone, node } of g.extensions?.VRM?.humanoid?.humanBones ?? []) vrm.set(node, bone)
  for (const [key, { node }] of Object.entries(g.extensions?.VRMC_vrm?.humanoid?.humanBones ?? {})) vrm.set(node, key)
  const queue = [...(scene.nodes ?? [])]
  const visible = new Set()
  while (queue.length) {
    const i = queue.pop()
    check(!visible.has(i), 'Repeated or cyclic scene node')
    visible.add(i)
    const node = at(g.nodes, i, 'node')
    for (const child of node.children ?? []) queue.push(child)
  }
  function attribute(index, type) {
    const a = at(g.accessors, index, 'accessor')
    check(a.type === type && integer(a.count) && a.count > 0, 'Invalid ' + type + ' accessor')
    if (a.bufferView !== undefined) {
      const view = at(g.bufferViews, a.bufferView, 'buffer view')
      const bytes = new Map([
        [5120, 1],
        [5121, 1],
        [5122, 2],
        [5123, 2],
        [5126, 4]
      ]).get(a.componentType)
      const width = bytes * Number(type.at(-1))
      const stride = view.byteStride ?? width
      const offset = a.byteOffset ?? 0
      check(
        integer(offset) &&
          integer(stride) &&
          stride >= width &&
          offset + (a.count - 1) * stride + width <= view.byteLength,
        'Accessor exceeds buffer view'
      )
    } else {
      check(integer(a.sparse?.count) && a.sparse.count > 0 && a.sparse.count <= a.count, 'Missing attribute data')
      at(g.bufferViews, a.sparse.indices?.bufferView, 'sparse index')
      at(g.bufferViews, a.sparse.values?.bufferView, 'sparse value')
    }
    return a
  }

  const morphs = new Set()
  const rigs = new Map()
  const inspected = new Set()
  let vertices = 0,
    primitives = 0,
    smileJaw = false,
    humanoitMetadata = scene.extras?.ultrahuman?.version === 1
  for (const i of visible) {
    const node = g.nodes[i]
    if (node.extras?.ultrahuman?.version === 1) humanoitMetadata = true
    if (node.mesh === undefined) continue
    const mesh = at(g.meshes, node.mesh, 'mesh')
    const skinned = node.skin !== undefined
    const key = [node.mesh, node.skin].join('/')
    if (inspected.has(key)) continue
    inspected.add(key)
    for (const p of mesh.primitives) {
      const attrs = p.attributes
      const positions = attribute(attrs?.POSITION, 'VEC3')
      vertices += positions.count
      primitives++
      if (skinned) {
        const j = attribute(attrs.JOINTS_0, 'VEC4')
        const w = attribute(attrs.WEIGHTS_0, 'VEC4')
        if (
          j.count !== positions.count ||
          w.count !== positions.count ||
          ![5121, 5123].includes(j.componentType) ||
          j.normalized ||
          !(w.componentType === 5126 || (w.normalized && [5121, 5123].includes(w.componentType)))
        ) {
          blockers.add('Re-export with paired, four-component joint indices and weights for every vertex.')
        } else if (!rigs.has(node.skin)) {
          const { joints } = at(g.skins, node.skin, 'skin')
          check(
            Array.isArray(joints) &&
              joints.length &&
              new Set(joints).size === joints.length &&
              joints.every((joint) => visible.has(joint)),
            'Invalid or disconnected skin joints'
          )
          const names = joints.map((joint) => g.nodes[joint].name ?? '')
          const roles = new Set(joints.map((id) => vrm.get(id)).filter(Boolean))
          rigs.set(node.skin, { index: node.skin, joints: joints.length, ...coverage(names, roles) })
        }
        if (attrs.WEIGHTS_1 !== undefined || attrs.JOINTS_1 !== undefined)
          blockers.add('Reduce to four influences per vertex for Three.js. In Humanoit choose Portable.')
      }
      const names = mesh.extras?.targetNames ?? p.extras?.targetNames
      if (!Array.isArray(names) || names.length !== p.targets?.length) continue
      const local = new Set()
      p.targets.forEach((target, n) => {
        if (target.POSITION === undefined || typeof names[n] !== 'string' || !names[n]) return
        // glTF permits implicit all-zero targets for parts untouched by a shape.
        const targetData = at(g.accessors, target.POSITION, 'morph target')
        if (targetData.bufferView === undefined && !targetData.sparse) return
        check(attribute(target.POSITION, 'VEC3').count === positions.count, 'Mismatched morph size')
        local.add(names[n])
        morphs.add(names[n])
      })
      if (local.has('smile') && local.has('jawOpen')) smileJaw = true
    }
  }
  const rig = [...rigs.values()].sort((a, b) => b.matched - a.matched)[0] ?? null
  const face = {
    smileJaw,
    blinks: ['eyeBlinkLeft', 'eyeBlinkRight'].filter((name) => morphs.has(name)).length,
    visemes: [...morphs].filter((name) => name.startsWith('viseme_')).sort()
  }
  return { primitives, vertices, skins: rigs.size, rig, humanoitMetadata, morphs: morphs.size, face }
}

function kindOf(scene, clips) {
  if (scene.rig) return scene.rig.matched === 22 ? 'body-rig' : 'partial-rig'
  if (scene.face.smileJaw) return 'expression-mesh'
  if (scene.morphs) return 'morph-mesh'
  if (scene.primitives) return 'static-mesh'
  return clips ? 'animation-only' : 'empty'
}

function inspectGlb(g, bytes, bin) {
  check(g?.asset?.version === '2.0', 'Expected glTF 2.0')
  const blockers = new Set()
  if (bytes > 96 * MiB) blockers.add('Reduce the Studio GLB to 96 MiB or less.')
  const uriCount = [...(g.buffers ?? []), ...(g.images ?? [])].filter((item) => item.uri !== undefined).length
  if (uriCount)
    blockers.add('Embed buffers and images into the GLB. Studio rejects URI references, including data URIs.')
  for (const [i, b] of (g.buffers ?? []).entries()) {
    check(integer(b.byteLength), 'Invalid buffer size')
    if (b.uri === undefined && !b.extensions?.EXT_meshopt_compression?.fallback)
      check(i === 0 && b.byteLength <= bin, 'Missing or short GLB binary chunk')
  }
  for (const v of g.bufferViews ?? []) {
    const buffer = at(g.buffers, v.buffer, 'buffer')
    const start = v.byteOffset ?? 0
    check(
      integer(start) && integer(v.byteLength) && start + v.byteLength <= buffer.byteLength,
      'Buffer view exceeds declared buffer'
    )
  }
  const scene = inspectScene(g, blockers)
  const clips = g.animations?.length ?? 0
  const kind = kindOf(scene, clips)
  const next = {
    'body-rig':
      'Check rest pose and axes, map joints to Studio names, then run node pipeline/validate_avatar.mjs on the adapted GLB. Open Studio GLB also checks garment bindings.',
    'partial-rig':
      'Review the missing joints on the best matching skin. Bind or retarget to the RPM reference before testing motion.',
    'expression-mesh':
      'Check smile and jawOpen together in Blender. For Anyone3D keep their sum at most one. A walking avatar needs a body rig.',
    'morph-mesh': 'Inspect the shape keys in Blender and bind to a body before testing character motion.',
    'static-mesh':
      'Use as geometry or attach a weighted skeleton. In Humanoit choose Build rig and Export animation rig.',
    'animation-only': 'Try Load animation GLB on an existing Studio rig after checking joint tracks.',
    empty: 'Export a visible mesh or animation.'
  }[kind]
  return {
    kind,
    ...scene,
    clips,
    uriCount,
    requiredExtensions: g.extensionsRequired ?? [],
    blockers: [...blockers],
    next
  }
}

// Mirror the layout constraints of scene/splats/gaussian.ts without loading millions of samples.
export const gaussianFields =
  'x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3'.split(' ')
export function plyLayout(prefix, bytes) {
  const header = prefix.toString('latin1')
  const end = /^end_header\r?\n/m.exec(header)
  check(
    end && /^ply\r?\nformat binary_little_endian 1\.0\r?\n/.test(header),
    'Expected binary little-endian PLY with a header up to 16 KiB'
  )
  let points = 0
  const fields = new Set()
  for (const raw of header.slice(0, end.index).split(/\r?\n/).slice(2)) {
    const line = raw.trim()
    if (!line || /^(?:comment|obj_info)(?:\s|$)/.test(line)) continue
    if (line.startsWith('element ')) {
      check(!points, 'Only vertex data is supported for scene splats')
      points = Number(/^element vertex (\d+)$/.exec(line)?.[1])
      check(integer(points) && points > 0, 'Expected positive PLY vertex count')
    } else if (line.startsWith('property ')) {
      const name = /^property float(?:32)? (\w+)$/.exec(line)?.[1]
      check(points && name && !fields.has(name), 'Expected unique float vertex fields')
      fields.add(name)
    } else throw new Error('Unsupported PLY declaration')
  }
  check(points && fields.size && bytes === end.index + end[0].length + 4 * points * fields.size, 'Invalid PLY length')
  return {
    points,
    columns: [...fields],
    start: end.index + end[0].length,
    missing: gaussianFields.filter((field) => !fields.has(field))
  }
}

function inspectPly(prefix, bytes) {
  const { points, missing, columns } = plyLayout(prefix, bytes)
  const extraSH = columns.filter((name) => /^f_rest_\d+$/.test(name)).length
  const blockers = []
  if (missing.length) blockers.push('The Gaussian scene importer needs trained Gaussian fields.')
  if (points > 500000 || bytes > 128 * MiB)
    blockers.push(
      'Reduce to 500,000 Gaussians and 128 MiB or less with node pipeline/reduce_gaussians.mjs input.ply preview.ply.'
    )
  return {
    kind: missing.length ? 'other-ply' : 'gaussian-ply',
    points,
    missing,
    extraSH,
    blockers,
    next: missing.length
      ? 'Export a trained Gaussian PLY with the missing fields.'
      : 'Preview under Studio → Settings → Scene → Gaussian scene. Only static colour is used. A talking head needs a separate face rig.'
  }
}

export function inspect(path) {
  const fd = openSync(path, 'r')
  try {
    const stat = fstatSync(fd)
    check(stat.isFile(), 'Expected a regular file')
    const bytes = stat.size
    function read(offset, n) {
      const out = Buffer.alloc(n)
      check(readSync(fd, out, 0, n, offset) === n, 'Truncated file')
      return out
    }
    const header = read(0, Math.min(16384, bytes))
    const file = basename(path)
    if (header.toString('ascii', 0, 3) === 'ply') return { file, bytes, ...inspectPly(header, bytes) }
    check(
      bytes >= 24 &&
        header.readUInt32LE(0) === 0x46546c67 &&
        header.readUInt32LE(4) === 2 &&
        header.readUInt32LE(8) === bytes &&
        header.toString('ascii', 16, 20) === 'JSON',
      'Expected binary glTF 2.0 or PLY'
    )
    const length = header.readUInt32LE(12)
    const next = 20 + length
    check(length <= 16 * MiB && length % 4 === 0 && next <= bytes, 'Invalid GLB JSON size or exceeds 16 MiB')
    let bin = 0
    if (next !== bytes) {
      const chunk = read(next, 8)
      bin = chunk.readUInt32LE(0)
      check(chunk.readUInt32LE(4) === 0x004e4942 && bin % 4 === 0 && next + 8 + bin === bytes, 'Invalid GLB BIN chunk')
    }
    const g = JSON.parse(read(20, length).toString('utf8'))
    return { file, bytes, ...inspectGlb(g, bytes, bin) }
  } finally {
    closeSync(fd)
  }
}

function main(args) {
  const json = args.includes('--json')
  const paths = args.filter((value) => value !== '--json')
  try {
    check(paths.length === 1, 'Usage: node pipeline/inspect_external.mjs [--json] <file.glb|file.vrm|file.ply>')
    const report = inspect(paths[0])
    if (json) console.log(JSON.stringify(report, null, 2))
    else {
      console.log(JSON.stringify(report.file), '·', report.kind, '·', report.bytes, 'bytes · metadata only')
      if (report.points)
        console.log(
          report.points,
          'points ·',
          report.extraSH,
          'higher SH fields · missing',
          report.missing.join(', ') || 'none'
        )
      else {
        console.log(
          report.primitives,
          'primitives ·',
          report.vertices,
          'vertices ·',
          report.skins,
          'skins ·',
          report.clips,
          'clips'
        )
        if (report.rig)
          console.log(report.rig.profile, report.rig.matched + '/22 · missing', report.rig.missing.join(', ') || 'none')
        console.log(
          report.morphs,
          'named morphs ·',
          report.face.blinks,
          'blink channels ·',
          report.face.visemes.length,
          'viseme_ names'
        )
      }
      for (const issue of report.blockers) console.log('Blocked ·', issue)
      console.log(report.next)
    }
    if (report.blockers.length) process.exitCode = 1
  } catch (error) {
    const message = error instanceof SyntaxError ? 'Invalid glTF JSON' : error.message
    if (json) console.log(JSON.stringify({ error: message }))
    else console.error(message)
    process.exitCode = 2
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main(process.argv.slice(2))

import { inspect } from './inspect'
import { workshopPortrait } from './portrait/workshop'

export const WORKSHOP_RIG = '#/workshop/human.glb'

// A local preview must not allow the loader to fetch textures, buffers or
// extension payloads from another origin. Accept embedded GLB assets only.
export async function privateModel(input: Blob) {
  const rig = await inspect(input)
  if (rig.vrm || rig.quadruped || !rig.slots.includes('head') || !rig.slots.includes('hips'))
    throw Error('Choose a human GLB with a head and hips. Use Inspect for other rigs.')
  const meta = new DataView(await input.slice(0, 20).arrayBuffer())
  const end = 20 + meta.getUint32(12, true)
  const json = JSON.parse(await input.slice(20, end).text(), (key, value) => {
    if (key.toLowerCase() === 'uri')
      throw Error('Embed all textures and buffers in one GLB before previewing.')
    return value
  })
  if (end + 8 > input.size) throw Error('Missing embedded model data.')
  const chunk = new DataView(await input.slice(end, end + 8).arrayBuffer())
  // Meshopt reserves a URI-less logical buffer for decoded vertices.
  // Only compressed views backed by the embedded binary may target it.
  let decoded = 0
  for (const view of json.bufferViews ?? []) {
    const compressed = view.extensions?.EXT_meshopt_compression
    if (!compressed) continue
    const { count, byteStride, buffer } = compressed
    if (
      buffer !== 0 ||
      !Number.isSafeInteger(count) ||
      !Number.isSafeInteger(byteStride) ||
      count <= 0 ||
      byteStride <= 0 ||
      byteStride > 256 ||
      count * byteStride !== view.byteLength
    )
      throw Error('Invalid compressed mesh data.')
    decoded += count * byteStride
    if (decoded > 128 * 1024 * 1024) throw Error('Decoded mesh exceeds 128 MiB.')
  }
  const fallback = json.buffers?.[1]
  const embeddedMeshopt =
    json.buffers?.length === 2 &&
    json.extensionsRequired?.includes('EXT_meshopt_compression') &&
    fallback?.extensions?.EXT_meshopt_compression?.fallback === true &&
    fallback.byteLength > 0 &&
    fallback.byteLength <= 128 * 1024 * 1024 &&
    json.bufferViews?.every(
      (v: { buffer: number; extensions?: { EXT_meshopt_compression?: { buffer: number } } }) =>
        v.buffer === 0 || (v.buffer === 1 && v.extensions?.EXT_meshopt_compression?.buffer === 0)
    )
  if (
    chunk.getUint32(4, true) !== 0x004e4942 ||
    end + 8 + chunk.getUint32(0, true) !== input.size ||
    (json.buffers?.length !== 1 && !embeddedMeshopt) ||
    !(json.buffers[0].byteLength > 0 && json.buffers[0].byteLength <= input.size - end - 8)
  )
    throw Error('Choose a self-contained binary GLB.')
  type Node = { name?: string; mesh?: number; skin?: number }
  const nodes: Node[] = json.nodes
  const drawables = nodes.filter((n) => n.mesh !== undefined)
  if (!drawables.some((n) => n.skin !== undefined && json.meshes?.[n.mesh!]?.primitives?.length))
    throw Error('No skinned mesh found.')
  // Turntable's sample exporter includes the far meshes in the same GLB.
  // Drop only the render bindings of paired low nodes. Keep indices stable
  // for animated parents, joints, and models supplied as a separate low GLB.
  const names = new Set(drawables.map((n) => n.name))
  let dropped = 0
  for (const node of drawables) {
    if (node.name?.endsWith('_low') && names.has(node.name.slice(0, -4))) {
      delete node.mesh
      delete node.skin
      dropped++
    }
  }
  let file = input
  if (dropped) {
    const encoded = new TextEncoder().encode(JSON.stringify(json))
    const padded = Math.ceil(encoded.length / 4) * 4
    const header = new DataView(meta.buffer)
    header.setUint32(8, input.size - end + 20 + padded, true)
    header.setUint32(12, padded, true)
    file = new Blob([header, encoded, ' '.repeat(padded - encoded.length), input.slice(end)], {
      type: 'model/gltf-binary'
    })
  }
  const rocket = nodes.some((n) => /^Bip01[ _]Head$/i.test(n.name ?? ''))
  const expression = drawables.find((node) => node.name === 'Expression' && node.skin !== undefined)
  const mesh = expression && json.meshes[expression.mesh!]
  const joints = expression && json.skins[expression.skin!]?.joints
  const recipe =
    Array.isArray(joints) &&
    Array.isArray(mesh?.extras?.targetNames) &&
    mesh.primitives?.some(
      (p: { material?: number }) => p.material !== undefined && json.materials?.[p.material]?.name === 'Complexion'
    )
      ? workshopPortrait(
          json.scenes?.[json.scene ?? 0]?.extras?.avatarWorkshop,
          names,
          new Set(joints.map((index: number) => nodes[index]?.name)),
          new Set(mesh.extras.targetNames)
        )
      : undefined
  return {
    file,
    rocket,
    dropped,
    recipe,
    workshop: !!recipe,
    fitted: json.asset.generator === 'Companion Avatar Studio • turntable'
  }
}

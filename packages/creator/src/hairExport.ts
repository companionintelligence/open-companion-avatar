import {
  AnimationClip,
  AnimationMixer,
  Bone,
  LoopOnce,
  PropertyBinding,
  QuaternionKeyframeTrack,
  type Object3D
} from 'three'
import type { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { hairSprings, updateHair } from './hair'
import { clothSprings, updateCloth } from './cloth'
import type { Recipe } from './types'

type Springs = NonNullable<ReturnType<typeof hairSprings>>
// Resolve indices when all glTF nodes exist. A host may have already
// registered a spring solver for the same character's clothing.
export function registerHairSprings(exporter: GLTFExporter, recipe: Recipe) {
  exporter.register((writer) => ({
    afterParse() {
      const { json, extensionsUsed } = writer as unknown as {
        json: { nodes: { name?: string }[]; extensions?: { VRMC_springBone?: Partial<Springs> } }
        extensionsUsed: Record<string, boolean>
      }
      for (const layer of [hairSprings(json.nodes, recipe), clothSprings(json.nodes, recipe)]) {
        if (!layer) continue
        json.extensions ??= {}
        const merged = (json.extensions.VRMC_springBone ??= { specVersion: '1.0' })
        const groups = (merged.colliderGroups ??= [])
        const colliders = (merged.colliders ??= [])
        const springs = (merged.springs ??= [])
        // Rebase both tables independently. Joint and collider nodes already
        // reference the writer's final node indices.
        for (const spring of layer.springs) {
          spring.colliderGroups = spring.colliderGroups.map((i) => i + groups.length)
          springs.push(spring)
        }
        for (const group of layer.colliderGroups) {
          group.colliders = group.colliders.map((i) => i + colliders.length)
          groups.push(group)
        }
        colliders.push(...layer.colliders)
        extensionsUsed.VRMC_springBone = true
      }
    }
  }))
}

// Bake a bounded motion onto an export copy. Never replace an authored
// guide track or feed sampled rotations back to the interactive editor.
export function bakeHairMotion(root: Object3D, clip: AnimationClip, wind = 0) {
  if (!Number.isFinite(clip.duration) || clip.duration <= 0 || clip.duration > 120) return clip
  const all: Bone[] = []
  root.traverse((node) => {
    if (
      node instanceof Bone &&
      /^(Hair(Left|Right|Crest|Fringe|Bob\d+|Guide\d+)|Hem_\d+)_\d+$/.test(node.name) &&
      node.children.some((c) => c instanceof Bone)
    )
      all.push(node)
  })
  if (!all.length) return clip
  // Authored locks are indivisible. The solver cannot drive children of a
  // manually rotated guide without accounting for its authored transform.
  const chain = (g: Bone) => g.name.slice(0, g.name.lastIndexOf('_'))
  const authored = new Set<string>()
  for (const track of clip.tracks) {
    const binding = PropertyBinding.parseTrackName(track.name)
    const name = binding.objectName === 'bones' ? binding.objectIndex : binding.nodeName
    const guide = all.find((g) => g.name === name || g.uuid === name)
    if (guide) authored.add(chain(guide))
  }
  const guides = all.filter((g) => !authored.has(chain(g)))
  if (!guides.length) return clip
  const original = all.map((g) => g.quaternion.clone())
  const frames = Math.ceil(clip.duration * 30)
  const times = Float32Array.from({ length: frames + 1 }, (_, i) => (i / frames) * clip.duration)
  const values = guides.map(() => new Float32Array(times.length * 4))
  const mixer = new AnimationMixer(root)
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  try {
    times.forEach((t, i) => {
      mixer.setTime(t)
      root.updateMatrixWorld(true)
      updateHair(root, t, i === 0, wind, false)
      updateCloth(root, t, i === 0)
      guides.forEach((g, k) => g.quaternion.toArray(values[k], i * 4))
    })
    const tracks = guides.map((g, i) => new QuaternionKeyframeTrack(g.name + '.quaternion', times, values[i]))
    return new AnimationClip(clip.name, clip.duration, [...clip.tracks, ...tracks], clip.blendMode)
  } finally {
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    updateHair(root, 0, true, 0, false)
    updateCloth(root, 0, true)
    all.forEach((g, i) => g.quaternion.copy(original[i]))
    root.updateMatrixWorld(true)
  }
}

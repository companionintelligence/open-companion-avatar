import { MeshStandardMaterial, Scene, SkinnedMesh } from 'three'
import { expect, it } from 'vitest'
import { humanForm } from './realBody'
import { people } from './portraits'
import { realExpressions } from './realExpressions'
import { poseHumanFace } from './humanFaceMotion'
import { createVoiceClip } from './humanVoice'

function faceRig(n = 0) {
  const scene = new Scene()
  const recipe = people[n].recipe
  const { points, skeleton, body } = humanForm(scene, recipe)
  const { geometry, ids } = body()
  const details = realExpressions(
    geometry,
    ids,
    points,
    skeleton,
    recipe.iris,
    recipe.hairColor,
    recipe.eyeliner,
  )
  const face = new SkinnedMesh(geometry, new MeshStandardMaterial({ vertexColors: true }))
  face.name = 'Expression'
  face.bind(skeleton)
  scene.add(face, ...details)
  const get = (name: string) => scene.getObjectByName(name) as SkinnedMesh
  const channel = (name: string, key: string) =>
    get(name).morphTargetInfluences![get(name).morphTargetDictionary![key]]
  return { scene, ids, face, get, channel, details }
}

it('binds all face units and visemes to the current topology, including copies at UV seams', () => {
  const { ids, face, details } = faceRig()
  const keys = Object.keys(face.morphTargetDictionary!)
  expect(keys.filter((k) => k.startsWith('viseme_'))).toHaveLength(14)
  expect(keys.filter((k) => !k.startsWith('viseme_'))).toHaveLength(52)
  for (const mesh of [face, ...details]) {
    const g = mesh.geometry
    const count = g.attributes.position.count
    expect(g.index!.array.every((i) => i < count)).toBe(true)
    expect(g.attributes.position.array.every(Number.isFinite)).toBe(true)
    if (mesh !== face) {
      const normal = g.attributes.normal
      let maxError = 0
      for (let i = 0; i < count; i++) {
        const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
        maxError = Math.max(maxError, Math.abs(length - 1))
      }
      expect(maxError, mesh.name + ' normal length').toBeLessThan(1e-3)
    }
    expect(g.morphTargetsRelative).toBe(true)
    for (const target of g.morphAttributes.position!) {
      expect(target.count).toBe(count)
      expect(target.array.every(Number.isFinite)).toBe(true)
      // Additional surface transfers can be a fraction of a source unit.
      // Keep the minimum displacement for every original expression target.
      const transfer =
        mesh.name === 'Brows' || (mesh.name === 'Lashes' && !/^(eye|cheekSquint)/.test(target.name))
      expect(
        target.array.some((v) => Math.abs(v) > (transfer ? 0 : 0.0001)),
        target.name,
      ).toBe(true)
    }
  }
  const copies = ids.flatMap((id, i) => (id === 540 ? [i] : []))
  expect(copies.length).toBeGreaterThan(1)
  const color = face.geometry.attributes.color
  expect(color.array.every((v) => v > 0 && v <= 1)).toBe(true)
  expect(color.getX(copies[0])).toBe(color.getX(copies[1]))
  expect(color.getX(copies[0])).toBeGreaterThan(color.getY(copies[0]))
  const jaw = face.geometry.morphAttributes.position![face.morphTargetDictionary!.jawOpen]
  expect(jaw.getY(copies[0])).toBeLessThan(-0.01)
  expect(jaw.getY(copies[0])).toBe(jaw.getY(copies[1]))
})

it.each(people.map((_, i) => i))(
  'seals the resting lip line and shuts the eyelids on face %s',
  (n) => {
    const { ids, face, channel, scene } = faceRig(n)
    const g = face.geometry
    const y = (id: number, key?: string) => {
      const i = ids.indexOf(id)
      return (
        g.attributes.position.getY(i) +
        (key ? g.morphAttributes.position![face.morphTargetDictionary![key]].getY(i) : 0)
      )
    }
    expect(y(474) - y(493)).toBeLessThan(0.00045)
    expect(y(474, 'viseme_aa') - y(493, 'viseme_aa')).toBeGreaterThan(0.011)
    expect(y(6785)).toBeGreaterThan(y(6828))
    expect(y(6785, 'eyeBlinkLeft')).toBeLessThan(y(6828, 'eyeBlinkLeft'))
    poseHumanFace(scene, 'Wink')
    for (const part of ['Expression', 'Eyes', 'Lashes']) {
      expect(channel(part, 'eyeBlinkLeft')).toBe(1)
      expect(channel(part, 'eyeBlinkRight')).toBe(0)
    }
    poseHumanFace(scene, 'Look left')
    expect(channel('Eyes', 'eyeLookOutLeft')).toBe(1)
    expect(channel('Eyes', 'eyeLookInRight')).toBe(1)
  },
)

it('keeps the upper teeth fixed and moves mandible, tongue and lips together during local speech', () => {
  const { scene, get, channel } = faceRig()
  const mouth = get('Mouth')
  const delta = mouth.geometry.morphAttributes.position![mouth.morphTargetDictionary!.viseme_aa]
  expect(delta.getY(2041 - 1852)).toBeLessThan(-0.01)
  expect(delta.getY(3301 - 1852)).toBe(0)
  expect(delta.array.slice(32 * 63 * 3).some((d) => d < -0.005)).toBe(true)
  poseHumanFace(scene, 'Talk', 0.25)
  expect(channel('Mouth', 'viseme_aa')).toBe(1)
  expect(channel('Expression', 'viseme_aa')).toBe(1)
  const clip = createVoiceClip(scene, new Float32Array(1600), 16000)
  expect(clip.validate()).toBe(true)
  for (const name of ['Expression', 'Mouth', 'Lashes', 'Eyes']) {
    expect(clip.tracks.some((t) => t.name === name + '.morphTargetInfluences')).toBe(true)
  }
})

it('keeps the rounded biting edge cooler than the neck of each crown in speech', () => {
  const { get } = faceRig()
  const { color } = get('Mouth').geometry.attributes
  let cool = Infinity
  let warm = 0
  // The upper arcade in the MakeHuman binding, excluding the tongue.
  for (let i = 16 * 63; i < 32 * 63; i++) {
    const rb = color.getX(i) / color.getZ(i)
    cool = Math.min(rb, cool)
    warm = Math.max(rb, warm)
  }
  expect(cool).toBeLessThan(1.26)
  expect(warm).toBeGreaterThan(1.82)
})

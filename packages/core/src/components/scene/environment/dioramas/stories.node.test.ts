import { readFileSync } from 'node:fs'
import { Group, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import type { DioramaId } from '../environmentTypes'
import { castFiles, makeActor } from './cast'
import { duration, stories, storyAt } from './stories'
import { buildStage } from './stage'
import { centre } from './view'

const ids = Object.keys(stories) as DioramaId[]
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
// Load the shipped skins, joints and clips. There is no image decoder in Node.
loader.register(() => ({ name: 'skipTextures', loadMaterial: async () => new MeshStandardMaterial() }))
function load(path: string) {
  const data = readFileSync(new URL('../../../../../../..' + path, import.meta.url))
  return loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '')
}

it('keeps ten distinct supporting models across the five worlds', () => {
  const models = ids.flatMap(id => castFiles(id, '').slice(0, 2))
  expect(new Set(models).size).toBe(10)
  for (const path of models) expect(path).toMatch(/rocketbox\/.*\.(hd|low)\.glb$/)
})

describe.each(ids)('%s story', id => {
  const { cast, take, pass, install, start, socket, lines } = stories[id]
  const at = (t: number) => storyAt(id, t)
  it('keeps both walkers on the set, clear of each other, the host and both prop stands', () => {
    for (let i = 0; i <= duration * 20; i++) {
      const { a, b } = at(i / 20)
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.55)
      for (const { x, z, yaw, weight } of [a, b]) {
        expect(Number.isFinite(x + z + yaw + weight)).toBe(true)
        expect(Math.hypot(x + centre[0], z + centre[2])).toBeGreaterThan(0.59)
        for (const [sx, , sz] of [start, socket]) expect(Math.hypot(x - sx, z - sz)).toBeGreaterThan(0.31)
        if (id === 'tidewatch') {
          const quay = x >= -1.96 && x <= -0.14 && z >= -1.59 && z <= 1.9
          const dock = x >= -0.94 && x <= 0.97 && z >= 1.5 && z <= 2.32
          expect(quay || dock).toBe(true)
        } else expect(Math.hypot(x, z)).toBeLessThan(2.48)
      }
    }
    for (const part of ['a', 'b'] as const) {
      const end = at(duration - 0.001)[part]
      expect(end.distance).toBeGreaterThan(3)
      expect({ ...end, distance: 0 }).toEqual(at(0)[part])
    }
  })

  it('passes one prop without a jump and fires the reveal only after the receiving actor installs it', () => {
    const stage = buildStage(id)
    const names = { 'cinder-gate': 'Return flight', tidewatch: 'Port flare', 'aurora-post': 'Glacier shield',
      'storm-orchard': 'Harvest lanterns', 'star-ferry': 'Transit rift' }
    const reveal = stage.root.getObjectByName(names[id])!
    try {
      expect(at(take).prop).toEqual(start)
      expect(at(pass)).toMatchObject({ firstGrip: 1, secondGrip: 1, a: { yaw: id === 'storm-orchard' ? -Math.PI / 2 : Math.PI / 2 }, b: { yaw: id === 'storm-orchard' ? Math.PI / 2 : -Math.PI / 2 } })
      expect(at(install).prop).toEqual(socket)
      expect([0, take, pass, install].map(t => at(t).owner)).toEqual(['stand', 'first', 'second', 'socket'])
      for (const t of [take, pass, install]) {
        const p = new Vector3(...at(t - 0.001).prop)
        expect(p.distanceTo(new Vector3(...at(t + 0.001).prop))).toBeLessThan(0.005)
        expect(stage.update(t).effect).toBe(0)
        expect(reveal.visible).toBe(false)
      }
      expect(stage.update(install + 4).effect).toBeCloseTo(4)
      expect(reveal.visible).toBe(true)
      expect(stage.update(0)).toEqual(at(0))
      expect(reveal.visible).toBe(false)
      expect(at(duration)).toEqual(at(0))
    } finally {
      stage.dispose()
    }
  })

  it('keeps the subject in view for the response and holds the skiff at the dock', () => {
    const stage = buildStage(id)
    try {
      const reacting = cast.find(person => person.reaction)!
      const [, from, until] = reacting.reaction!
      stage.update((from + until) / 2)
      expect(stage.focus.position.toArray().every(Number.isFinite)).toBe(true)
      const frame = stage.update(until)
      expect(frame.effect).toBeGreaterThan(0)
      if (id === 'tidewatch') {
        stage.update(install + 7)
        const moored = stage.focus.position.clone()
        expect(moored.z).toBeGreaterThan(1.4)
        stage.update(duration - 1.25)
        expect(stage.focus.position.distanceTo(moored)).toBeLessThan(0.11)
      }
    } finally {
      stage.dispose()
    }
  })

  it('gives each actor spoken turns and cues exactly one host reaction', () => {
    expect(new Set(lines.map(([, who]) => who)).size).toBe(2)
    expect(lines.filter(([t]) => at(t).line.activation)).toHaveLength(1)
    lines.forEach(([time, speaker, words], index) => {
      expect(at(time).line).toMatchObject({ id, index, speaker: cast[speaker].name, role: cast[speaker].role, words })
    })
  })

  it.each([0, 1] as const)('poses actor %i on the actual rig and can seek back to the exchange', async index => {
    const paths = castFiles(id, '')
    const file = paths[index]
    expect(castFiles(id, file)).not.toContain(file)
    const [avatar, ...clips] = await Promise.all([file, ...paths.slice(2)].map(load))
    const stage = new Group()
    stage.rotation.y = 1.73
    stage.position.set(...centre)
    const player = makeActor(stage, avatar, clips, index, id)
    const position = (name: string) => stage.worldToLocal(
      player.actor.getObjectByName(name)!.getWorldPosition(new Vector3()))
    const wrist = index ? 'Bip01_L_Hand' : 'Bip01_R_Hand'
    const hand = (t: number) => {
      player.pose(at(t))
      return position(wrist)
    }
    // A uniform from the extended catalog still needs animated eyes and
    // visible vowel articulation on the actual shipped actor.
    const faces: SkinnedMesh[] = []
    player.actor.traverse(node => {
      if (node instanceof SkinnedMesh && node.morphTargetDictionary?.AA_VI_10_aa !== undefined) faces.push(node)
    })
    expect(faces.length).toBeGreaterThan(0)
    for (const face of faces) {
      expect(face.geometry.morphAttributes.position).toHaveLength(67)
      expect(face.morphTargetDictionary).toHaveProperty('AK_09_EyeBlinkLeft')
      expect(face.morphTargetDictionary).toHaveProperty('AK_10_EyeBlinkRight')
      const vowel = () => face.morphTargetInfluences![face.morphTargetDictionary!.AA_VI_10_aa]
      const frame = { ...at(1), speaker: index }
      player.pose(frame, undefined, { amplitude: 1, round: 0, fricative: 0 })
      expect(vowel()).toBeGreaterThan(0.5)
      player.pose(frame, undefined, { amplitude: 0, round: 0, fricative: 0 })
      expect(vowel()).toBe(0)
    }
    const initial = hand(pass)
    expect(initial.distanceTo(new Vector3(...at(pass).prop))).toBeLessThan(0.17)
    const reach = index ? install : take
    expect(hand(reach).distanceTo(new Vector3(...at(reach).prop))).toBeLessThan(0.17)
    for (let t = 0; t < duration; t += 0.25) {
      player.pose(at(t))
      const foot = Math.min(...['Bip01_R_Toe0', 'Bip01_L_Toe0', 'Bip01_L_Foot', 'Bip01_R_Foot'].map(name => position(name).y))
      expect(foot).toBeGreaterThanOrEqual(0)
      expect(foot).toBeLessThan(0.08)
    }
    const reaction = cast[index].reaction
    if (reaction) {
      const [, start, end] = reaction
      const high = []
      for (let t = start; t < end; t += 0.06) {
        player.pose(at(t), new Vector3(1.8, 2.8, 0.2))
        high.push(position('Bip01_R_Hand').y, position('Bip01_L_Hand').y)
      }
      expect(Math.max(...high)).toBeGreaterThan(1.06)
    }
    expect(initial.distanceTo(hand(pass))).toBeLessThan(0.001)
    const endPose = hand(duration - 0.01)
    expect(endPose.distanceTo(hand(0))).toBeLessThan(0.001)
    player.dispose()
    expect(stage.children).toHaveLength(0)
    expect(avatar.scene.getObjectByName(wrist)?.parent).toBeDefined()
  })
})

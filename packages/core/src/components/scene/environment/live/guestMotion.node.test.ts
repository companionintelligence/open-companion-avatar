import { readFileSync } from 'node:fs'
import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import { free } from '@ci-avatar/engine/walk'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import { castMoves, makeActor } from '../dioramas/cast'
import type { EnvironmentPreset } from '../environmentTypes'
import { fieldScene } from './episodes'
import { guestModels } from './guestModels'
import { guestMotion } from './guestMotion'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(() => ({ name: 'skipTextures', loadMaterial: async () => new MeshStandardMaterial() }))
function load(path: string) {
  const bytes = readFileSync(new URL('../../../../../../..' + path, import.meta.url))
  return loader.parseAsync(new Uint8Array(bytes).buffer, '')
}
const clips = Promise.all(castMoves().map(load))
const table = [2, 1, 3] as const
const near = { x: 2, z: 4.05 }
const away = { x: 7, z: -2 }

describe.each(Object.entries(guestModels))('%s attendant', (id, key) => {
  it('stays in the service aisle, comes forward for company and reaches for the table', () => {
    const move = guestMotion(table, id)
    let z = 2
    let distance = 0
    for (let i = 0; i < 600; i++) {
      const { mark } = move(1 / 30, away, undefined, false, false)
      if (Math.abs(mark.x - 2) > 0.46 || mark.z < 1.16 || mark.z > 2 || mark.distance - distance > 0.034)
        throw Error(JSON.stringify(mark))
      z = Math.min(mark.z, z)
      distance = mark.distance
    }
    expect(z).toBeLessThan(1.28)
    for (let i = 0; i < 120; i++) move(1 / 30, away, near, false, false)
    for (let i = 0; i < 15; i++) move(1 / 30, near, undefined, true, true)
    const { mark, grip, visitor } = move(1 / 30, near, undefined, true, true)
    expect(mark.z).toBeGreaterThan(1.91)
    expect(Math.abs(mark.yaw)).toBeLessThan(0.13)
    expect(grip).toBeGreaterThan(0.64)
    expect(visitor).toEqual(near)
  })
  it('returns to the table before handling a cue received while away from it', () => {
    const { stage } = fieldScene(id as EnvironmentPreset)
    const item = stage.things.find((t) => t.id === 'guest')!
    const move = guestMotion(item.at, id)
    const [x, , z] = item.at
    const far = { x: x + 5, z: z + 2 }
    let steppedAway = false
    for (let i = 0; i < 540; i++) {
      const { mark } = move(1 / 30, far, undefined, false, false)
      if (mark.z < z - 1.75) {
        expect(free(mark, stage.floor)).toBe(false)
        steppedAway = true
        break
      }
    }
    expect(steppedAway).toBe(true)
    let reach = 0
    for (let i = 0; i < 120; i++) {
      const { mark, grip } = move(1 / 30, item.stand!, undefined, true, true)
      if (grip > 0.6) expect(mark.z).toBeGreaterThan(z - 1.09)
      reach = Math.max(reach, grip)
    }
    expect(reach).toBeGreaterThan(0.8)
  })
  it('poses the actual skin and releases only its own rig', async () => {
    const path = AvatarOptions[key]
    const avatar = await load(path)
    const stage = new Group()
    const player = makeActor(stage, avatar, await clips, 0, { model: path, scale: 1 })
    try {
      const move = guestMotion(table, id)
      for (let i = 0; i < 25; i++) {
        const { mark, prop, grip } = move(1 / 30, near, undefined, true, true)
        player.pose(
          {
            t: i / 30,
            a: mark,
            b: { ...near, weight: 0, distance: 0, yaw: 0 },
            live: true,
            exploring: true,
            line: {},
            speaker: 0,
            speaking: i / 30,
            fixture: prop,
            firstGrip: grip,
            secondGrip: 0,
            prop,
            effect: 0,
            attention: 0,
            asideTime: 0
          },
          undefined,
          { amplitude: 0.7, round: 0.2, fricative: 0.05 }
        )
      }
      const hand = player.actor.getObjectByName('Bip01_R_Hand')!.getWorldPosition(new Vector3())
      expect(hand.distanceTo(new Vector3(1.84, 1.04, 2.62))).toBeLessThan(0.33)
      let mouth = 0,
        eyes = 0
      player.actor.traverse((n) => {
        if (n instanceof Mesh && n.morphTargetDictionary && n.morphTargetInfluences) {
          const weights = n.morphTargetInfluences
          mouth = Math.max(mouth, weights[n.morphTargetDictionary.AA_VI_10_aa] ?? 0)
          eyes = Math.max(eyes, weights[n.morphTargetDictionary.AK_11_EyeLookDownLeft] ?? 0)
        }
      })
      expect(mouth).toBeGreaterThan(0.2)
      expect(eyes).toBeGreaterThan(0.02)
    } finally {
      player.dispose()
    }
    expect(stage.children).toHaveLength(0)
    expect(avatar.scene.getObjectByName('Bip01_R_Hand')).toBeDefined()
  })
})

import { readFileSync } from 'node:fs'
import { AnimationClip, AnimationMixer, Bone, Quaternion, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import { handBank, handFixture } from '../../../../../tests/support/handcraft'
import { handcraftClips, handcraftTracks, maxHandBytes } from './handcraft'

type Sample = ReturnType<typeof handBank>

describe('Handcraft finger layer', () => {
  it('ships six complete left and right pairs and their licence with the optional example', () => {
    const read = (name: string) => readFileSync(new URL('../../../studio-assets/' + name, import.meta.url))
    const glb = read('handcraft-gestures.glb')
    const bank = handcraftClips(Uint8Array.from(glb).buffer)
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
    expect(json.asset.copyright).toEqual(read('NOTICE-handcraft.txt').toString())
    const gestures = ['Approve', 'Beckon', 'Fidget', 'Pinch', 'Point', 'Wave']
    expect(bank.map(({ name }) => name).sort()).toEqual(gestures.flatMap((name) => [name + '_l', name + '_r']))
  })

  it('reads an entire bank, separating left and right curves and ignoring wrist actions', () => {
    expect(handcraftClips(handFixture().buffer).map((c) => [c.name, c.side, c.duration, c.curves.length])).toEqual([
      ['Point_l', 'Left', 2, 15],
      ['Point_r', 'Right', 2, 15],
      ['Fist_r', 'Right', 2, 15]
    ])
  })

  it.each(['l', 'r'] as const)('fits %s to a real RPM palm without turning or translating the wrist', async (side) => {
    const path = new URL('../../../../../assets/avatars/25-1-3_CI_model_female_Cara.hd.glb', import.meta.url)
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
    const { scene } = await loader.parseAsync(Uint8Array.from(readFileSync(path)).buffer, '')
    const sample = handBank()
    sample.bank.animations = [sample.clip('Point_' + side + '_with_wrist', side === 'l' ? 0 : 16, 16)]
    const [clip] = handcraftClips(sample.encode())
    const hand = scene.getObjectByName(clip.side + 'Hand')!
    const wrist = hand.quaternion.clone()
    const tracks = handcraftTracks(clip, hand, 6)
    expect(tracks).toHaveLength(15)
    for (const t of tracks) {
      expect(t.name).toMatch(new RegExp('^' + hand.name + '(Index|Middle|Pinky|Ring|Thumb)[123]\\.quaternion$'))
      expect([...t.times]).toEqual([0, 1.5, 6])
      const q = new Quaternion()
      for (const i of [0, 4, 8]) {
        const next = new Quaternion().fromArray(t.values, i)
        expect(next.length()).toBeCloseTo(1, 6)
        if (i) expect(next.dot(q)).toBeGreaterThan(0)
        q.copy(next)
      }
    }
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(new AnimationClip('layer', 6, tracks)).play()
    const tip = (digit: string) =>
      hand.worldToLocal(scene.getObjectByName(hand.name + digit + '4')!.getWorldPosition(new Vector3()))
    mixer.setTime(0)
    const index = tip('Index')
    const middle = tip('Middle')
    mixer.setTime(1.5)
    expect(hand.quaternion.toArray()).toEqual(wrist.toArray())
    expect(index.distanceTo(tip('Index'))).toBeLessThan(0.0001)
    expect(tip('Middle').z - middle.z).toBeGreaterThan(0.04)
    expect(index.y - tip('Middle').y).toBeGreaterThan(0.025)
    mixer.stopAllAction()
  })

  it('rejects partial, mixed-side and malformed data before preview', () => {
    for (const corrupt of [
      ({ bank }: Sample) => bank.animations[0].channels.pop(),
      ({ bank }: Sample) => bank.animations.push(bank.animations[0]),
      ({ bank }: Sample) => (bank.animations[0].channels[0].target.node = 0),
      ({ bank }: Sample) => (bank.animations[0].channels[0].target.path = 'translation'),
      ({ bank }: Sample) => (bank.nodes[0].name = 'index_01_r'),
      ({ bank }: Sample) => Object.assign(bank.nodes[0], { rotation: [0, 0, 0, 0] }),
      ({ bank }: Sample) => (bank.animations[0].samplers[4].input = 2),
      ({ bank }: Sample) => (bank.animations[0].samplers[4].interpolation = 'CUBICSPLINE'),
      ({ bank }: Sample) => (bank.bufferViews[0].byteLength = 4),
      ({ bank }: Sample) => (bank.bufferViews[1].byteOffset = -4),
      ({ bank }: Sample) => (bank.accessors[2].count = 40000000),
      ({ bank }: Sample) => Object.assign(bank.buffers[0], { uri: 'https://example.invalid/external.bin' }),
      ({ bank }: Sample) => Object.assign(bank, { images: [{ uri: 'external.png' }] }),
      ({ chunks }: Sample) => (chunks[0][1] = 0),
      ({ chunks }: Sample) => (chunks[1][0] = NaN),
      ({ chunks }: Sample) => (chunks[2][3] = 0)
    ]) {
      const data = handBank()
      corrupt(data)
      expect(() => handcraftClips(data.encode())).toThrow(/Finger layer/)
    }
    expect(() => handcraftClips(new ArrayBuffer(maxHandBytes + 1))).toThrow(/16 MB/)
    expect(() => handcraftClips(handBank().encode().slice(0, -4))).toThrow(/Finger layer/)
  })

  it('fails clearly on a missing finger rig or a mismatched hand', () => {
    const [, clip] = handcraftClips(handFixture().buffer)
    const hand = new Bone()
    hand.name = 'LeftHand'
    expect(() => handcraftTracks(clip, hand, 6)).toThrow(/matching/)
    hand.name = 'RightHand'
    expect(() => handcraftTracks(clip, hand, 6)).toThrow(/articulated/)
    expect(() => handcraftTracks(clip, hand, Infinity)).toThrow(/duration/)
  })
})

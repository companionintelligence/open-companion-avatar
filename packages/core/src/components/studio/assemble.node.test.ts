import { readFileSync } from 'node:fs'
import {
  AnimationMixer,
  Quaternion,
  Scene,
  Texture,
  Vector3,
  type SkinnedMesh,
  AnimationClip,
  VectorKeyframeTrack,
  Mesh,
  MeshStandardMaterial
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { prepareExport } from './exportModel'
import { bakeCloth, clothTest } from './bakeCloth'
import { describe, expect, it, vi } from 'vitest'
import { measureClips, readRig, JOINTS } from '@ci-avatar/engine'
import { assemble, stature } from './assemble'
import { changeFace, frames, start, type Design, type Hair, type Outfit } from './design'
import { attachCloth } from './liveCloth'
import { cloth } from './cloth'
import { rowSize } from './cape'
import { instructions, matchMotion } from './motionMatch'
import { loadGenerator } from './motionInference'
import { planMotion, motionGoal } from './motionPlan'
import { retarget } from './retarget'
import { touchPads } from './touchPads'
import { bindAnimationClipToModel } from '../scene/avatar/animationTrackBinding'

async function fromDisk(loader: GLTFLoader, path: string) {
  loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
  const bytes = readFileSync(new URL('../../../../..' + path, import.meta.url))
  return loader.parseAsync(Uint8Array.from(bytes).buffer, '')
}

describe('Studio parts on the shipped skeletons', () => {
  for (const group of frames) {
    const hair = Object.keys(group.cuts) as Hair[]
    const outfits = Object.keys(group.looks) as Outfit[]
    for (let i = 0; i <= Math.max(group.faces.length, outfits.length); i++) {
      const design: Design = {
        ...start,
        face: group.faces[i % group.faces.length],
        hair: i === hair.length ? 'none' : hair[(i + 1) % hair.length],
        outfit: outfits[(i + 2) % outfits.length],
        glasses: i % 2 === 0,
        height: 100
      }
      it(`fits ${design.face} with ${design.hair} hair and ${design.outfit} clothing`, async () => {
        const {
          gltf: { scene },
          style
        } = await assemble(design, fromDisk)
        const rig = readRig(scene)!
        expect(rig.order.length).toBe(JOINTS.length)
        const meshes: SkinnedMesh[] = []
        scene.traverse((obj) => {
          if ('isSkinnedMesh' in obj) meshes.push(obj as SkinnedMesh)
        })
        expect(meshes).toHaveLength(8 + Number(design.glasses) + Number(design.hair !== 'none'))
        expect(meshes.every((part) => part.skeleton === meshes[0].skeleton)).toBe(true)
        const face = scene.getObjectByName('Wolf3D_Head') as SkinnedMesh
        for (const morph of ['eyeBlinkLeft', 'mouthClose', 'viseme_PP', 'jawOpen'])
          expect(face.morphTargetDictionary![morph]).toBeDefined()
        expect(scene.getObjectByName('LeftEye')!.getWorldPosition(new Vector3()).y).toBeCloseTo(
          group.eyes * stature(design),
          2
        )
        const points = face.geometry.attributes.position.array
        const before = points.slice()
        style({ ...design, jaw: 90, width: -60 })
        expect(points.some((x, j) => x !== before[j])).toBe(true)
        style(design)
        expect(points.every((x, j) => x === before[j])).toBe(true)
        if (i === 0) {
          const clip = await fromDisk(
            new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
            '/assets/animations/Waving.glb'
          )
          const wave = bindAnimationClipToModel(clip.animations[0], scene, 'Wave', { sourceRoot: clip.scene })
          expect(wave.tracks.length).toBeGreaterThan(20)
          expect(
            wave.tracks.every((t) => t.values.every(Number.isFinite) && scene.getObjectByName(t.name.split('.')[0]))
          ).toBe(true)
        }
      })
    }
  }

  it('exports standard cloth weights and replays the same garment motion without a running solver', async () => {
    const design = { ...start, cape: true, breeze: 80 }
    const {
      gltf: { scene }
    } = await assemble(design, fromDisk)
    const hips = scene.getObjectByName('Hips')!.position.clone()
    expect(clothTest(scene).duration).toBe(4)
    const clip = new AnimationClip('Drift', 1, [
      new VectorKeyframeTrack(
        'Hips.position',
        [0, 0.5, 1],
        [...hips.toArray(), hips.x + 0.3, hips.y, hips.z, ...hips.toArray()]
      )
    ])
    expect(await bakeCloth(scene, { ...design, fabric: 'Off' }, clip)).toBe(clip)
    const baked = await bakeCloth(scene, design, clip)
    expect(scene.getObjectByName('Hips')!.position).toEqual(hips)
    expect(baked.tracks.filter((t) => t.name.endsWith('.morphTargetInfluences'))).toHaveLength(3)
    // Node has no texture decoder or FileReader. Only the encoder's Blob conversion
    // needs a shim. Use the real mesh serializers, loader, skin and animation mixer.
    scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.material = new MeshStandardMaterial()
      }
    })
    vi.stubGlobal(
      'FileReader',
      class {
        result?: ArrayBuffer
        onloadend?: () => void
        async readAsArrayBuffer(blob: Blob) {
          this.result = await blob.arrayBuffer()
          this.onloadend?.()
        }
      }
    )
    try {
      const output = new Scene()
      output.add(scene)
      prepareExport(output, design)
      expect(output.getObjectByName('Studio_Cape')!.parent).toBe(output)
      const bytes = await new GLTFExporter().parseAsync(output, { binary: true, trs: true, animations: [baked] })
      expect(bytes).toBeInstanceOf(ArrayBuffer)
      const reload = await new GLTFLoader().parseAsync(bytes as ArrayBuffer, '')
      const mixer = new AnimationMixer(reload.scene)
      mixer.clipAction(reload.animations[0]).play()
      for (const name of ['Studio_Cape', 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom']) {
        const mesh = reload.scene.getObjectByName(name) as SkinnedMesh
        expect(mesh.geometry.morphAttributes.normal).toHaveLength(21)
        mixer.setTime(0.525)
        expect(mesh.morphTargetInfluences![10]).toBeCloseTo(0.5)
        expect(mesh.morphTargetInfluences![11]).toBeCloseTo(0.5)
        expect(mesh.geometry.morphAttributes.position![10].array.some((v) => Math.abs(v) > 0.0005)).toBe(true)
      }
      const cape = reload.scene.getObjectByName('Studio_Cape') as SkinnedMesh
      const edge = () => cape.getVertexPosition(cape.geometry.attributes.position.count - 1, new Vector3())
      mixer.setTime(0)
      const startHem = edge()
      mixer.setTime(0.9)
      expect(edge().distanceTo(startHem)).toBeGreaterThan(0.1)
      mixer.stopAllAction()
      mixer.uncacheRoot(reload.scene)
      expect(reload.scene.userData.companionCloth).toEqual({
        version: 1,
        face: design.face,
        breeze: 80,
        fabric: 'Cotton'
      })
      const live = attachCloth(reload.scene)
      expect(live.liveClip(reload.animations[0]).tracks.some((t) => t.name.endsWith('morphTargetInfluences'))).toBe(
        false
      )
      expect(cape.geometry.morphAttributes.position).toBeUndefined()
      expect((reload.scene.getObjectByName('Wolf3D_Head') as SkinnedMesh).morphTargetDictionary!.jawOpen).toBeDefined()
      expect(live.breeze).toBe(80)
      live.setBreeze(0)
      live.setFabric('Silk')
      const attribute = cape.geometry.attributes.position
      const rest = attribute.array.slice()
      const run = (dx: number) => {
        const newClip = new AnimationClip('Other', 1, [
          new VectorKeyframeTrack('Hips.position', [0, 1], [...hips.toArray(), hips.x + dx, hips.y, hips.z])
        ])
        mixer.clipAction(newClip).play()
        for (let i = 0; i < 27; i++) {
          mixer.update(1 / 60)
          live.update(1 / 60)
        }
        const last = attribute.getX(attribute.count - 1)
        mixer.stopAllAction()
        live.reset()
        expect(attribute.array).toEqual(rest)
        return last
      }
      expect(Math.abs(run(1) - run(-1))).toBeGreaterThan(0.03)
      live.setFabric('Off')
      expect(run(1)).toBe(run(-1))
      // Replay a fast turn on the reloaded rig. Keep the upper panel behind
      // the shirt, even when the shoulder moves into the previous cloth pose.
      live.setFabric('Silk')
      const pivot = reload.scene.getObjectByName('Hips')!
      const base = pivot.quaternion.clone()
      const axis = new Vector3(0, 1, 0)
      let intrusion = -Infinity
      for (let f = 0; f < 60; f++) {
        pivot.quaternion.setFromAxisAngle(axis, f / 29).multiply(base)
        live.update(1 / 60)
        for (let i = rowSize; i < rowSize * 7; i++) {
          intrusion = Math.max(intrusion, attribute.getZ(i) - rest[i * 3 + 2])
        }
      }
      expect(intrusion).toBeLessThan(0.005)
    } finally {
      vi.unstubAllGlobals()
    }
  }, 15000)

  it('allocates unequal prompt times and carries distance and turn constraints through a fitted rig', async () => {
    expect(planMotion('walk for 1.5 seconds then clap then pause', 5).ticks).toEqual([15, 18, 17])
    expect(() => planMotion('step for 3s then pause', 3)).toThrow('one second')
    expect(() => planMotion('walk for 7s then dance for 4s', 5)).toThrow('10 seconds')
    expect(motionGoal('step right 50 cm')).toEqual({ metres: 0.5, bearing: -Math.PI / 2 })
    expect(motionGoal('walk on a tightrope').relaxed).toBeUndefined()
    expect(motionGoal('walk and wave').relaxed).toBeUndefined()
    expect(motionGoal('turn right 90°').turn).toBeCloseTo(-Math.PI / 2)
    expect(motionGoal('turn your head left by 90 degrees').turn).toBeUndefined()
    const read = (file: string) =>
      Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + file, import.meta.url)))
    const generate = await loadGenerator(read('sprongmotion.wasm').buffer, [read('sprongmotion-14m-v1.gguf')])
    const prompt = 'walk forward 2 m for 2.5s then turn left 90 degrees for 1.5s'
    const take = generate({ prompt, seed: 73, seconds: 6 })
    expect(take.starts).toEqual([0, 50, 80])
    // A walking candidate can balance with both arms stretched out for
    // dozens of frames. Keep a plain walk relaxed even for that sample.
    for (let f = 0; f < 50; f++)
      for (const index of [0, 1]) {
        const shoulder = (f * 22 + 16 + index) * 3
        for (const k of [1, 2]) {
          const hand = shoulder + k * 6
          take.joints.set(take.joints.subarray(shoulder, shoulder + 3), hand)
          take.joints[hand] += (index === 0 ? 1 : -1) * k * 0.27
        }
      }
    const {
      gltf: { scene }
    } = await assemble({ ...start, height: 85 }, fromDisk)
    const clip = retarget(take, scene)
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(clip).play()
    const hips = scene.getObjectByName('Hips')!
    const point = (f: number) => {
      mixer.setTime(f / take.fps)
      const pos = hips.getWorldPosition(new Vector3())
      const dir = new Vector3(0, 0, 1).applyQuaternion(hips.getWorldQuaternion(new Quaternion()))
      return { pos: pos.setY(0), angle: Math.atan2(dir.x, dir.z) }
    }
    const a = point(0),
      b = point(49),
      c = point(50),
      d = point(79)
    expect(a.pos.distanceTo(b.pos)).toBeCloseTo(2, 4)
    expect(Math.sin(d.angle - c.angle)).toBeCloseTo(1, 4)
    for (const f of [0, 10, 25, 36, 48]) {
      point(f)
      const center = hips.getWorldPosition(new Vector3())
      for (const side of ['Left', 'Right']) {
        const hand = scene
          .getObjectByName(side + 'Hand')!
          .getWorldPosition(new Vector3())
          .sub(center)
        expect(hand.y).toBeLessThan(0.16)
        expect(Math.hypot(hand.x, hand.z)).toBeLessThan(0.54)
      }
    }
    mixer.stopAllAction()
    const centered = retarget(take, scene, true)
    expect(centered.tracks[0].values[2]).toEqual(centered.tracks[0].values[49 * 3 + 2])
    expect(centered.tracks[1].values).toEqual(clip.tracks[1].values)
  }, 30000)

  it('compares three local takes and follows ordered actions, handedness and travel', async () => {
    const read = (name: string) =>
      Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + name, import.meta.url)))
    const generate = await loadGenerator(read('sprongmotion.wasm').buffer, [read('sprongmotion-14m-v1.gguf')])
    const options = { prompt: 'A person walks forward then waves with their left hand', seconds: 4, seed: 42 }
    const parts = instructions(options.prompt)
    expect(parts).toEqual(['A person walks forward', 'waves with their left hand'])
    expect(instructions('walk and wave, followed by a bow')).toEqual(['walk and wave', 'a bow'])
    expect(() => generate({ ...options, seconds: 1 })).toThrow('one second')
    expect(() => generate({ ...options, prompt: 'stand;wave;turn;jump;sit', seconds: 10 })).toThrow('four actions')
    const single = generate(options)
    const calls: number[] = []
    const take = generate({ ...options, precise: true }, (i, n) => {
      expect(n).toBe(3)
      calls.push(i)
    })
    expect(calls).toEqual([1, 2, 3])
    expect(take.starts).toEqual([0, 40, 80])
    expect(take.contacts).toHaveLength(80 * 4)
    expect(take.waves).toEqual(['none', 'left'])
    expect(matchMotion(parts, take)).toBeGreaterThanOrEqual(matchMotion(parts, single))
    const at = (i: number, j: number, k: number) => take.joints[(i * 22 + j) * 3 + k]
    const height = (hand: number, f: number) =>
      Math.max(...Array.from({ length: 40 }, (_, i) => at(f + i, hand, 1) - at(f + i, 0, 1)))
    expect(at(39, 0, 2) - at(0, 0, 2)).toBeGreaterThan(1)
    expect(height(20, 40)).toBeGreaterThan(height(20, 0) + 0.3)
    expect(height(20, 40)).toBeGreaterThan(height(21, 40) + 0.3)
    // The source model ends at the wrist. Check the actual hand on the target rig.
    const {
      gltf: { scene }
    } = await assemble(changeFace(start, 'Greg'), fromDisk)
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(retarget(take, scene)).play()
    const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    const tips: number[] = []
    for (let f = 49; f <= 70; f++) {
      mixer.setTime(f / take.fps)
      const wrist = point('LeftHand')
      const finger = point('LeftHandMiddle1').sub(wrist).normalize()
      expect(finger.y).toBeGreaterThan(0.56)
      expect(wrist.y).toBeGreaterThan(point('LeftForeArm').y + 0.12)
      tips.push(finger.x)
    }
    expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(0.37)
  }, 60000)

  it('generates novel text-conditioned motion locally and maps the same take to either rig', async () => {
    const read = (name: string) =>
      Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + name, import.meta.url)))
    const weights = read('sprongmotion-14m-v1.gguf')
    const generate = await loadGenerator(read('sprongmotion.wasm').buffer, [
      weights.subarray(0, 1 << 24),
      weights.subarray(1 << 24)
    ])
    const options = { prompt: 'A person walks forward', seconds: 3, seed: 42 }
    expect(() => generate({ ...options, seconds: 11 })).toThrow()
    expect(() => generate({ ...options, prompt: ' ' })).toThrow()
    const walk = generate(options)
    const wave = generate({ ...options, prompt: 'A person stands still and waves their right hand' })
    expect(wave.frames).toBe(60)
    expect(wave.joints.length).toBe(60 * 22 * 3)
    expect(wave.rotations.every(Number.isFinite)).toBe(true)
    const travel = (j: Float32Array) => Math.hypot(j.at(-66)! - j[0], j.at(-64)! - j[2])
    expect(travel(walk.joints)).toBeGreaterThan(travel(wave.joints) + 0.35)
    for (const face of ['Cara', 'Toby'] as const) {
      const {
        gltf: { scene }
      } = await assemble(changeFace(start, face), fromDisk)
      const hip = scene.getObjectByName('Hips')!
      const before = hip.position.clone()
      const clip = retarget(walk, scene)
      expect(hip.position).toEqual(before)
      const inPlace = retarget(walk, scene, true)
      expect(clip.duration).toBe(3)
      expect(
        clip.tracks.every((t) => t.values.every(Number.isFinite) && !!scene.getObjectByName(t.name.split('.')[0]))
      ).toBe(true)
      expect(inPlace.tracks[0].values.at(-1)).toBeCloseTo(before.z)
      expect(clip.tracks[0].values.at(-1)).not.toBeCloseTo(before.z)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      for (let i = 0; i < 60; i++) {
        mixer.update(1 / 20)
        const sole = Math.min(
          ...['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].map(
            (name) => scene.getObjectByName(name)!.getWorldPosition(new Vector3()).y
          )
        )
        expect(sole).toBeGreaterThan(-0.01)
        expect(sole).toBeLessThan(0.16)
        // The tips and heels extend well beyond the two joints above. Measure
        // the actual animated surface, including the sole tipped at toe-off.
        scene.updateMatrixWorld(true)
        const shoes = scene.getObjectByName('Wolf3D_Outfit_Footwear') as SkinnedMesh
        let floor = Infinity
        const v = new Vector3()
        for (let j = 0; j < shoes.geometry.attributes.position.count; j++)
          floor = Math.min(floor, shoes.getVertexPosition(j, v).applyMatrix4(shoes.matrixWorld).y)
        expect(floor).toBeGreaterThan(-0.003)
        expect(floor).toBeLessThan(0.065)
      }
    }
  }, 30000)

  it.each(['Cara', 'Toby'] as const)(
    'simulates the fitted clothes and cape on %s, including gusts and teleports',
    async (face) => {
      const design = { ...changeFace(start, face), cape: true }
      const {
        gltf: { scene }
      } = await assemble(design, fromDisk)
      const vertices = (name: string) => (scene.getObjectByName(name) as SkinnedMesh).geometry.attributes.position.array
      const cape = vertices('Studio_Cape'),
        top = vertices('Wolf3D_Outfit_Top'),
        pants = vertices('Wolf3D_Outfit_Bottom')
      const original = cape.slice(),
        shirt = top.slice(),
        bottom = pants.slice()
      expect(cloth(scene, { ...design, fabric: 'Off' })).toBeUndefined()
      const solver = cloth(scene, design)!
      for (let i = 0; i < 15; i++) solver.update(1 / 30)
      expect(cape.slice(0, 3 * rowSize)).toEqual(original.slice(0, 3 * rowSize))
      expect(top.some((x, i) => Math.abs(x - shirt[i]) > 0.001)).toBe(true)
      expect(pants.some((x, i) => Math.abs(x - bottom[i]) > 0.001)).toBe(true)
      const calm = cape.slice()
      solver.update(0)
      expect(cape).toEqual(calm)
      solver.setBreeze(100)
      for (let i = 0; i < 30; i++) solver.update(1 / 30)
      expect(cape.some((v, i) => Math.abs(v - calm[i]) > 0.1)).toBe(true)
      const end = new Vector3(),
        pin = new Vector3()
      for (let i = 0; i < rowSize; i++) {
        pin.fromArray(cape, i * 3)
        end.fromArray(cape, cape.length - (rowSize - i) * 3)
        expect(pin.distanceTo(end)).toBeLessThan(1.08)
      }
      scene.position.set(-4, 8, 2)
      solver.update(10)
      expect(cape.every((v, i) => Number.isFinite(v) && Math.abs(v - original[i]) < 0.25)).toBe(true)
      solver.restore()
      expect(cape).toEqual(original)
      expect(top).toEqual(shirt)
      expect(pants).toEqual(bottom)
    }
  )

  it.each([
    { face: 'Brit', height: -100, build: 100, set: 'female' },
    { face: 'Greg', height: 100, build: -100, set: 'male' }
  ] as const)('$face can reach both objects at height $height', async ({ face, height, build, set }) => {
    const design = { ...changeFace(start, face), height, build }
    const {
      gltf: { scene }
    } = await assemble(design, fromDisk)
    const file = (name: string) =>
      fromDisk(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), '/assets/animations/' + name + '.glb')
    const clips = await file('rocketbox/rocketbox-anims-' + set)
    const idle = await file('idle-stable')
    const pads = touchPads(scene, measureClips(clips.animations, clips.scene)!)
    const mixer = new AnimationMixer(scene)
    const bound = bindAnimationClipToModel(idle.animations[0], scene, 'Idle', {
      sourceRoot: idle.scene,
      grown: stature(design),
      dropHeadAndNeck: true
    })
    mixer.clipAction(bound).play()
    const contacts = new Set<string>()
    for (let i = 0; i < 96; i++) {
      pads.restore()
      mixer.update(0.05)
      const contact = pads.update(0.05)
      if (contact) contacts.add(contact)
    }
    expect([...contacts]).toEqual(['right', 'left'])
    pads.dispose()
  })
})

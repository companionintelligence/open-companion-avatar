import { readFileSync } from 'node:fs'
import {
  AnimationMixer,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Vector3
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { describe, expect, it, vi } from 'vitest'
import { JOINTS, readRig } from '@ci-avatar/engine'
import { rigScan } from './scanRig'
import { loadGenerator } from './motionInference'
import { retarget } from './retarget'

// Rings around asymmetric landmark chains. Each ring duplicates one vertex
// across the texture seam, just as the projected scan atlas does.
function fixture(scale = 1) {
  const p = Array.from({ length: 33 }, () => new Vector3())
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  function tube(nodes: Vector3[], radius: number) {
    let row = 0
    for (let n = 1; n < nodes.length; n++) {
      const a = nodes[n - 1],
        b = nodes[n]
      const rows = Math.ceil(a.distanceTo(b) / 0.014)
      for (let j = n === 1 ? 0 : 1; j <= rows; j++, row++) {
        const center = a.clone().lerp(b, j / rows)
        for (let i = 0; i <= 16; i++) {
          const theta = ((i % 16) * Math.PI) / 8
          const k = positions.length / 3
          positions.push(
            (center.x + Math.cos(theta) * radius) * scale,
            center.y * scale,
            (center.z + Math.sin(theta) * radius) * scale
          )
          uv.push(i / 16, row / 110)
          if (row && i) indices.push(k - 18, k - 1, k, k - 18, k, k - 17)
        }
      }
    }
  }
  p[0].set(0.002, 1.64, 0.105)
  tube([new Vector3(0, 0.87, 0), new Vector3(0, 1.79, 0)], 0.122)
  for (const i of [0, 1]) {
    const side = i ? -1 : 1
    p[2 + 3 * i].set(side * 0.034, 1.67, 0.094)
    p[7 + i].set(side * 0.072, 1.65, 0.01)
    p[11 + i].set(side * 0.183, 1.47 - i * 0.013, 0)
    p[13 + i].set(side * (0.3 + i * 0.012), 1.2, -0.029)
    p[15 + i].set(side * 0.407, 0.978, 0.044)
    p[17 + i].set(side * 0.45, 0.85, 0.054)
    p[19 + i].set(side * 0.45, 0.864, 0.09)
    p[23 + i].set(side * 0.095, 0.968, 0.017)
    p[25 + i].set(side * (0.13 - i * 0.01), 0.55, 0.041)
    p[27 + i].set(side * 0.156, 0.093, -0.023)
    p[31 + i].set(side * 0.16, 0.028, 0.16)
    tube([p[11 + i], p[13 + i], p[15 + i], p[17 + i]], 0.047)
    tube([p[23 + i], p[25 + i], p[27 + i], p[31 + i]], 0.065)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return { geometry, joints: p.map((v) => v.multiplyScalar(scale)), material: new MeshStandardMaterial() }
}

describe('Measured scan rig', () => {
  it('fits both limbs independently and splits all original triangles without changing the bind surface', () => {
    const { geometry, material, joints } = fixture(0.89)
    const scene = rigScan(geometry, material, joints)
    const rig = readRig(scene)!
    expect(rig.order).toHaveLength(JOINTS.length)
    // glTF rejects components even one ULP beyond the closed unit interval.
    scene.traverse((node) => {
      expect(node.quaternion.toArray().every((n) => Math.abs(n) <= 1)).toBe(true)
      expect(node.quaternion.length()).toBeCloseTo(1, 12)
    })
    for (const [marker, index] of [
      ['LeftArm', 11],
      ['RightForeArm', 14],
      ['LeftHand', 15],
      ['RightUpLeg', 24],
      ['LeftLeg', 25],
      ['RightFoot', 28]
    ] as const) {
      const at = scene.getObjectByName(marker)!.getWorldPosition(new Vector3())
      expect(at.distanceTo(joints[index])).toBeLessThan(1e-6)
    }
    const meshes = scene.children.filter((node) => node instanceof SkinnedMesh)
    expect(meshes.map((m) => m.name)).toEqual(['Wolf3D_Body', 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom'])
    expect(meshes.reduce((n, m) => n + m.geometry.index!.count, 0)).toBe(geometry.index!.count)
    const signature = (g: BufferGeometry, i: number) =>
      ['position', 'normal', 'uv']
        .flatMap((name) => {
          const attr = g.attributes[name]
          return Array.from({ length: attr.itemSize }, (_, k) => attr.getComponent(i, k))
        })
        .join('/')
    const source = new Set(Array.from({ length: geometry.attributes.position.count }, (_, i) => signature(geometry, i)))
    const shared = new Map<string, Set<string>>()
    let maxOffset = 0,
      maxWeightError = 0,
      missing = 0
    for (const mesh of meshes) {
      expect(mesh.skeleton).toBe(meshes[0].skeleton)
      expect(mesh.material).toBe(material)
      const g = mesh.geometry
      const { position, skinIndex, skinWeight } = g.attributes
      expect(skinWeight.array.every((w: number) => w >= 0 && w <= 1)).toBe(true)
      expect(skinIndex.array.every((i: number) => i < mesh.skeleton.bones.length)).toBe(true)
      for (let i = 0; i < position.count; i++) {
        if (!source.has(signature(g, i))) missing++
        const rest = new Vector3().fromBufferAttribute(position, i)
        maxOffset = Math.max(maxOffset, mesh.getVertexPosition(i, new Vector3()).distanceTo(rest))
        const sum = [0, 1, 2, 3].reduce((n, k) => n + skinWeight.getComponent(i, k), 0)
        maxWeightError = Math.max(maxWeightError, Math.abs(sum - 1))
        const key = rest.toArray().join('/')
        const pieces = shared.get(key) ?? new Set()
        pieces.add(mesh.name)
        shared.set(key, pieces)
      }
    }
    expect(missing).toBe(0)
    expect(maxOffset).toBeLessThan(1e-6)
    expect(maxWeightError).toBeLessThan(1e-6)
    // Bend only one side. All coincident vertices must still agree, even
    // where UV seams cross a panel boundary. Pins are local vertex indices.
    scene.getObjectByName('LeftLeg')!.rotateX(0.9)
    scene.getObjectByName('LeftForeArm')!.rotateZ(0.7)
    scene.getObjectByName('Spine')!.rotateZ(0.2)
    scene.updateMatrixWorld(true)
    const bent = new Map<string, Vector3>()
    let maxGap = 0,
      left = 0,
      right = 0
    for (const mesh of meshes) {
      const { position } = mesh.geometry.attributes
      const pins: number[] = []
      for (let i = 0; i < position.count; i++) {
        const from = new Vector3().fromBufferAttribute(position, i)
        const key = from.toArray().join('/')
        if (shared.get(key)!.size > 1) pins.push(i)
        const to = mesh.getVertexPosition(i, new Vector3())
        if (bent.has(key)) maxGap = Math.max(maxGap, to.distanceTo(bent.get(key)!))
        bent.set(key, to)
        if (from.y < 0.075) {
          if (from.x > 0) left = Math.max(left, to.distanceTo(from))
          else right = Math.max(right, to.distanceTo(from))
        }
      }
      if (mesh.name !== 'Wolf3D_Body') {
        expect(pins.length).toBeGreaterThan(16)
        expect(mesh.userData.scanPins).toEqual(pins)
      }
    }
    expect(maxGap).toBeLessThan(1e-6)
    expect(left).toBeGreaterThan(0.2)
    expect(right).toBeLessThan(1e-5)
  })

  it('generates a left-hand wave locally and replays it on the exported scan skin', async () => {
    const { geometry, material, joints } = fixture()
    const scene = rigScan(geometry, material, joints)
    const read = (file: string) =>
      Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + file, import.meta.url)))
    const generate = await loadGenerator(read('sprongmotion.wasm').buffer, [read('sprongmotion-14m-v1.gguf')])
    const motion = generate({ prompt: 'wave with the left hand', seconds: 2, seed: 42 })
    const clip = retarget(motion, scene)
    expect(clip.tracks.every((t) => t.values.every(Number.isFinite))).toBe(true)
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
      const data = await new GLTFExporter().parseAsync(scene, { binary: true, trs: true, animations: [clip] })
      const loaded = await new GLTFLoader().parseAsync(data as ArrayBuffer, '')
      const root = loaded.scene
      expect(readRig(root)!.order).toHaveLength(JOINTS.length)
      const mixer = new AnimationMixer(root)
      mixer.clipAction(loaded.animations[0]).play()
      const body = root.getObjectByName('Wolf3D_Body') as SkinnedMesh
      const top = root.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
      expect(top.userData.scanPins.length).toBeGreaterThan(0)
      const positions = body.geometry.attributes.position
      let hand = -1
      for (let i = 0; i < positions.count; i++) if (positions.getX(i) > 0.41 && positions.getY(i) < 0.89) hand = i
      expect(hand).toBeGreaterThanOrEqual(0)
      const palm = (name: string) => root.getObjectByName(name)!.getWorldPosition(new Vector3())
      let raised = 0
      for (let i = 11; i < 30; i++) {
        mixer.setTime(i / motion.fps)
        root.updateMatrixWorld(true)
        const finger = palm('LeftHandMiddle1').sub(palm('LeftHand')).normalize()
        const skin = body.getVertexPosition(hand, new Vector3())
        if (finger.y > 0.57 && skin.y > palm('LeftForeArm').y + 0.18) raised++
      }
      expect(raised).toBeGreaterThan(12)
    } finally {
      vi.unstubAllGlobals()
    }
  }, 30000)

  it('handles unreliable fingertips and toes while rejecting incomplete or degenerate source joints', () => {
    const { geometry, material, joints } = fixture()
    joints[17].setScalar(0)
    joints[31].setScalar(0)
    const scene = rigScan(geometry, material, joints)
    expect(scene.getObjectByName('LeftToeBase')!.position.length()).toBeGreaterThan(0.09)
    expect(() => rigScan(geometry, material, joints.slice(0, 32))).toThrow(/incomplete/)
    joints[15].copy(joints[13])
    expect(() => rigScan(geometry, material, joints)).toThrow(/joints/)
  })
})

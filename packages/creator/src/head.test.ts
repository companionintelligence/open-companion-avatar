import { Scene, SkinnedMesh, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { bodyRig } from './bodyRig'
import { buildHead } from './head'
import { bipeds as families, hairstyles, starter, type Recipe } from './recipes'

function portrait(r: Recipe) {
  const scene = new Scene()
  const { skeleton } = bodyRig(scene, r)
  buildHead(scene, r, skeleton)
  scene.updateMatrixWorld(true)
  return {
    scene,
    skeleton,
    eyes: scene.getObjectByName('Eyes') as SkinnedMesh,
    mouth: scene.getObjectByName('Expression') as SkinnedMesh
  }
}
function span(m: SkinnedMesh, axis: 'x' | 'y', filter: (i: number) => boolean = () => true) {
  const v = new Vector3()
  let min = Infinity,
    max = -Infinity
  for (let i = 0; i < m.geometry.attributes.position.count; i++)
    if (filter(i)) {
      m.getVertexPosition(i, v)
      min = Math.min(min, v[axis])
      max = Math.max(max, v[axis])
    }
  return max - min
}
function move(m: SkinnedMesh, key: string) {
  const index = m.morphTargetDictionary![key]
  expect(index).toBeDefined()
  m.morphTargetInfluences!.fill(0)
  m.morphTargetInfluences![index] = 1
}

it('closes each eye independently and keeps the iris bound to its own gaze joint', () => {
  for (const family of families)
    for (const value of [-100, 100]) {
      const { eyes, skeleton } = portrait({ ...starter(family), eyeSize: value, headSize: -value })
      const { skinIndex, position } = eyes.geometry.attributes
      for (const side of ['Left', 'Right']) {
        const blink = 'eyeBlink' + side
        const morph = eyes.geometry.morphAttributes.position![eyes.morphTargetDictionary![blink]]
        const lid = (i: number) => Math.abs(morph.getY(i)) + Math.abs(morph.getZ(i)) > 0
        const visible = span(eyes, 'y', lid)
        expect(visible).toBeGreaterThan(0.04)
        move(eyes, blink)
        expect(span(eyes, 'y', lid)).toBeLessThan(visible * 0.23)
        const look = eyes.geometry.morphAttributes.position![eyes.morphTargetDictionary!['eyeLookOut' + side]]
        const s = side === 'Left' ? 1 : -1
        let visiblePixels = 0
        for (let i = 0; i < position.count; i++) {
          if (lid(i)) expect(s * position.getX(i)).toBeGreaterThan(0)
          if (look.getX(i) !== 0) {
            if (s * look.getX(i) <= 0 || skeleton.bones[skinIndex.getX(i)].name !== side + 'Eye')
              throw new Error('Crossed eye controls')
            visiblePixels++
          }
        }
        expect(visiblePixels).toBeGreaterThan(10)
        eyes.morphTargetInfluences!.fill(0)
      }
    }
})
it('provides distinct motion for 52 face controls and 14 speech shapes', () => {
  for (const family of families) {
    const { scene } = portrait(starter(family))
    const controls = new Set<string>()
    scene.traverse((part) => {
      if (!(part instanceof SkinnedMesh) || !part.morphTargetDictionary) return
      for (const [name, i] of Object.entries(part.morphTargetDictionary)) {
        controls.add(name)
        const values = part.geometry.morphAttributes.position![i].array
        expect(values.some((x: number) => Math.abs(x) > 0.0001)).toBe(true)
      }
    })
    expect(controls.size).toBe(66)
  }
})
it('opens the jaw, closes the lips and rounds a vowel on every family', () => {
  for (const family of families) {
    const { mouth } = portrait(starter(family))
    const rest = span(mouth, 'y')
    const width = span(mouth, 'x')
    expect(Object.keys(mouth.morphTargetDictionary!).filter((n) => n.startsWith('viseme_'))).toHaveLength(14)
    move(mouth, 'jawOpen')
    expect(span(mouth, 'y')).toBeGreaterThan(rest * 3)
    move(mouth, 'viseme_PP')
    expect(span(mouth, 'y')).toBeLessThan(rest)
    move(mouth, 'viseme_U')
    expect(span(mouth, 'x')).toBeLessThan(width * 0.6)
  }
})
it('keeps wrapped fabric and plaits clear of the eyes with an accent on each side', () => {
  for (const family of families)
    for (const hair of ['wrap', 'braids'] as const) {
      const r = { ...starter(family), hair, eyeSize: 100, glasses: true, accent: '#ff00ff' }
      const { scene } = portrait(r)
      const style = scene.getObjectByName('Hairstyle') as SkinnedMesh
      const { position, color } = style.geometry.attributes
      const cuff = [false, false],
        plait = [false, false]
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i),
          y = position.getY(i) - 1.59,
          z = position.getZ(i)
        const side = Number(x > 0)
        if (z > 0.141 && Math.abs(x) < 0.128 && Math.abs(y - 0.02) < 0.064)
          throw new Error('Covering eyes on ' + family + ' ' + hair)
        if (color.getX(i) > 0.93 && color.getZ(i) > 0.93 && color.getY(i) < 0.04) cuff[side] = true
        if (y < -0.267 && Math.abs(x) > 0.18) plait[side] = true
      }
      expect(cuff).toEqual([true, true])
      if (hair === 'braids') expect(plait).toEqual([true, true])
    }
})
it.each(families)(
  'builds finite, fully weighted %s geometry for every haircut, including enlarged ears and glasses',
  (family) => {
    const a = new Vector3(),
      b = new Vector3(),
      c = new Vector3()
    for (const hair of hairstyles) {
      const { scene, skeleton } = portrait({ ...starter(family), hair, earSize: 100, glasses: true })
      const skin = skeleton.bones.findIndex((b) => b.name === 'Head')
      scene.traverse((o) => {
        if (!(o instanceof SkinnedMesh)) return
        const { position, normal, color, skinWeight, skinIndex } = o.geometry.attributes
        for (const attr of [
          position,
          normal,
          color,
          skinWeight,
          skinIndex,
          ...(o.geometry.morphAttributes.position ?? [])
        ]) {
          expect(attr.count).toBe(position.count)
          expect(attr.array.every(Number.isFinite)).toBe(true)
        }
        expect(skinIndex.array.some((n: number) => n === skin)).toBe(true)
        for (let i = 0; i < skinWeight.count; i++) {
          let sum = 0
          for (let k = 0; k < 4; k++) {
            const w = skinWeight.getComponent(i, k)
            if (w < 0 || skinIndex.getComponent(i, k) >= skeleton.bones.length)
              throw new Error('Invalid bone or weight')
            sum += w
          }
          if (Math.abs(sum - 1) > 1e-6) throw new Error('Unbound vertex')
          if (o.name !== 'Hairstyle' && skinWeight.getX(i) !== 1) throw new Error('Unexpected deformation')
        }
        const index = o.geometry.index!
        for (let i = 0; i < index.count; i += 3) {
          a.fromBufferAttribute(position, index.getX(i))
          b.fromBufferAttribute(position, index.getX(i + 1))
          c.fromBufferAttribute(position, index.getX(i + 2))
          if (!(b.sub(a).cross(c.sub(a)).lengthSq() > 0))
            throw new Error(family + ' ' + hair + ' degenerate ' + o.name + ' triangle ' + i)
        }
      })
    }
  }
)

it('fits changing eye pivots, skin detail and speech across face widths and ages', () => {
  for (const family of ['person', 'elf'] as const) {
    const narrow = portrait({ ...starter(family), faceWidth: -100, age: -100, freckles: false })
    const wide = portrait({ ...starter(family), faceWidth: 100, age: 100, facialHair: 'beard', freckles: true })
    const facial = wide.scene.getObjectByName('FacialHair') as SkinnedMesh
    const face = (p: ReturnType<typeof portrait>) => p.scene.getObjectByName('Face') as SkinnedMesh
    expect(span(face(wide), 'x')).toBeGreaterThan(span(face(narrow), 'x') * 1.24)
    expect(face(wide).geometry.attributes.position.count).toBeGreaterThan(
      face(narrow).geometry.attributes.position.count
    )
    expect(narrow.scene.getObjectByName('FacialHair')).toBeUndefined()
    const h = span(facial, 'y')
    move(facial, 'jawOpen')
    expect(span(facial, 'y')).toBeGreaterThan(h + 0.008)
    for (const avatar of [narrow, wide]) {
      const eye = avatar.skeleton.getBoneByName('LeftEye')!.getWorldPosition(new Vector3())
      const pos = avatar.eyes.geometry.attributes.position
      let sum = 0,
        n = 0
      for (let i = 0; i < pos.count; i++)
        if (pos.getX(i) > 0) {
          sum += pos.getX(i)
          n++
        }
      expect(Math.abs(sum / n - eye.x)).toBeLessThan(0.005)
    }
  }
})

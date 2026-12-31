import { MathUtils, SkinnedMesh, type Object3D } from 'three'
import { portraitMaterial } from './realClothShell'

// Portable v1 consumers identify a garment by its node name. Keep the
// editable model unchanged and prepare only the disposable export scene.
export function prepareFittedExport(root: Object3D, wind: number) {
  const mesh = root.getObjectByName('Wardrobe')
  if (!(mesh instanceof SkinnedMesh) || mesh.userData.workshopFabric?.cut !== 'portrait') return
  const { look, pins } = mesh.userData.workshopFabric
  const fit = portraitMaterial(look)!
  const { position } = mesh.geometry.attributes
  const index = mesh.geometry.index!
  const eye = mesh.skeleton.getBoneByName('LeftEye')
  const eyeHeight = eye
    ? mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(eye)].clone().invert().elements[13]
    : 1.6
  const hip = mesh.skeleton.getBoneByName('Hips')!.position.y
  // Start with welded UV seams. Only reduce dense garments, never crossing
  // the particle budget shared by the engine adapters.
  const vertices: number[] = []
  const particleByVertex: number[] = []
  const cells = new Map<string, number>()
  for (let cell = 0.00001; ; cell = Math.max(0.012, cell * 1.35)) {
    cells.clear()
    vertices.length = 0
    for (let i = 0; i < position.count; i++) {
      const key = [0, 1, 2].map((k) => Math.round(position.getComponent(i, k) / cell)).join('/')
      if (!cells.has(key)) {
        cells.set(key, vertices.length)
        vertices.push(i)
      }
      particleByVertex[i] = cells.get(key)!
    }
    if (vertices.length <= 8192) break
    if (cell > 0.1) throw Error('The garment exceeds the portable cloth budget.')
  }
  // Attach shoulders, collar and waistband. Leave more travel at hems
  // and cuffs. Each duplicate in a welded seam shares one binding.
  const inverseMass = vertices.map((i) => {
    const y = position.getY(i)
    const sleeve = MathUtils.smoothstep(Math.abs(position.getX(i)), 0.16, 0.44)
    const body = MathUtils.smoothstep(eyeHeight - y, 0.18, 0.48)
    const waist = MathUtils.smoothstep(Math.abs(y - hip - 0.035), 0.012, 0.12)
    return Math.max(0.66 * sleeve, body * waist)
  })
  for (const i of pins) inverseMass[particleByVertex[i]] = 0
  // A hinge connects two triangles across one shared edge. Its opposite
  // corners form the bending spring, independent of UV cuts.
  const edges = new Map<number, number>()
  const bends = new Set<number>()
  const pair = (a: number, b: number) => Math.min(a, b) * vertices.length + Math.max(a, b)
  function hinge(a: number, b: number, c: number) {
    const key = pair(a, b)
    const opposite = edges.get(key)
    if (opposite === undefined) edges.set(key, c)
    else if (opposite !== c) bends.add(pair(opposite, c))
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = particleByVertex[index.getX(i)],
      b = particleByVertex[index.getX(i + 1)],
      c = particleByVertex[index.getX(i + 2)]
    if (a === b || b === c || c === a) continue
    hinge(a, b, c)
    hinge(b, c, a)
    hinge(c, a, b)
  }
  const unpack = (codes: Iterable<number>) =>
    Array.from(codes).flatMap((code) => [
      Math.floor(code / vertices.length),
      code % vertices.length,
    ])
  for (const k of edges.keys()) bends.delete(k)
  const capsules = [
    { start: 'Hips', end: 'Spine2', radius: 0.138 },
    { start: 'Spine2', end: 'Neck', radius: 0.116 },
    ...['Left', 'Right'].flatMap((side) => [
      { start: side + 'UpLeg', end: side + 'Leg', radius: 0.092 },
      { start: side + 'Leg', end: side + 'Foot', radius: 0.059 },
      { start: side + 'Arm', end: side + 'ForeArm', radius: 0.058 },
      { start: side + 'ForeArm', end: side + 'Hand', radius: 0.042 },
    ]),
  ]
  mesh.name = 'Wolf3D_Outfit_Top'
  root.userData.companionCloth = {
    version: 1,
    face: eyeHeight > 1.68 ? 'Greg' : 'Cara',
    fabric: 'Cotton',
    breeze: wind * 5,
  }
  root.userData.companionClothSolver = {
    version: 1,
    solver: 'position-based',
    stepHz: 60,
    gravityY: -9.81,
    capsules,
    fabrics: {
      Cotton: { stretch: 0.87, bend: 0.22, drag: 0.978, pressure: 7, tether: fit.tether },
      Denim: { stretch: 0.94, bend: 0.39, drag: 0.965, pressure: 4, tether: fit.tether * 1.65 },
      Silk: { stretch: 0.71, bend: 0.06, drag: 0.982, pressure: 10, tether: fit.tether * 0.67 },
    },
    panels: [
      {
        node: mesh.name,
        columns: 0,
        iterations: 4,
        travel: fit.travel,
        selfCollisionDistance: fit.thickness * 2,
        vertices,
        particleByVertex,
        inverseMass,
        stretchPairs: unpack(edges.keys()),
        bendPairs: unpack(bends),
      },
    ],
  }
}

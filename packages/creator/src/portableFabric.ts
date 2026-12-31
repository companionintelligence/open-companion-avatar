import { SkinnedMesh, type Object3D } from 'three'
import { garmentParticles, portraitMaterial } from './realClothShell'

// Portable v1 consumers identify a garment by its node name. Keep the
// editable model unchanged and prepare only the disposable export scene.
export function prepareFittedExport(root: Object3D, wind: number) {
  const mesh = root.getObjectByName('Wardrobe')
  if (!(mesh instanceof SkinnedMesh) || mesh.userData.workshopFabric?.cut !== 'portrait') return
  const { look } = mesh.userData.workshopFabric
  const fit = portraitMaterial(look)!
  const index = mesh.geometry.index!
  const eye = mesh.skeleton.getBoneByName('LeftEye')
  const eyeHeight = eye
    ? mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(eye)].clone().invert().elements[13]
    : 1.6
  const { vertices, particleByVertex, inverseMass } = garmentParticles(mesh)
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

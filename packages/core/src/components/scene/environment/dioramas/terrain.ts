import * as T from 'three'
import type { DioramaId } from '../environmentTypes'
import { fade, Kit, tau, type V } from './kit'
import type { Scan } from './worldAssets'

import { elevation, trackDistance } from './ground'
export { elevation } from './ground'

type Instance = [x: number, y: number, z: number, size: number, yaw: number]

// Collections of scanned vegetation include multiple specimens laid out in
// rows. Pick one, normalise its bounds, then batch copies by primitive.
export function scatter(k: Kit, name: Scan, instances: Instance[], tint = '#ffffff') {
  const source = k.assets?.scans.get(name)
  if (!source || !instances.length) return
  const specimen = name === 'grass_medium_01' || name === 'fern_02' ? source.children[0] : source
  source.updateMatrixWorld()
  const bounds = new T.Box3().setFromObject(specimen)
  const centre = bounds.getCenter(new T.Vector3())
  const size = bounds.getSize(new T.Vector3())
  const span = Math.max(size.x, size.y, size.z)
  specimen.traverse(part => {
    if (!(part instanceof T.Mesh)) return
    const surface: T.MeshStandardMaterial = part.material.clone()
    surface.color.multiply(new T.Color(tint))
    const batch = new T.InstancedMesh(part.geometry, surface, instances.length)
    k.borrowed.add(part.geometry)
    batch.name = name
    batch.receiveShadow = true
    batch.castShadow = name !== 'grass_medium_01'
    const base = new T.Matrix4().makeTranslation(-centre.x, -bounds.min.y, -centre.z).multiply(part.matrixWorld)
    const pose = new T.Object3D()
    instances.forEach(([x, y, z, width, yaw], i) => {
      pose.position.set(x, y, z)
      pose.scale.setScalar(width / span)
      pose.rotation.y = yaw
      pose.updateMatrix()
      batch.setMatrixAt(i, pose.matrix.multiply(base))
      batch.setColorAt(i, new T.Color().setScalar(.77 + k.random() * .32))
    })
    k.root.add(batch)
  })
}

// Use the same displacement function for the floor and the roots of plants.
export function terrain(k: Kit, id: DioramaId) {
  if (id === 'star-ferry') {
    // The hangar extends behind the observer. The observation rail marks the
    // pressure glass at the edge of the deck and leaves the limb unobstructed.
    const deck = new T.MeshStandardMaterial({color: '#536178', roughness: .47, metalness: .37,
      normalMap: k.assets?.normalMap ?? null, normalScale: new T.Vector2(.17,.17) })
    const geo = new T.PlaneGeometry(144,72)
    const uv = geo.attributes.uv
    for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*31,uv.getY(i)*16)
    const floor = k.add(new T.Mesh(geo, deck), [0,-.007,32.85])
    floor.name = 'Terrain'
    floor.rotation.x = -Math.PI/2
    floor.receiveShadow = true
    return
  }
  const ground = new T.PlaneGeometry(144, 144, 288, 288).rotateX(-Math.PI / 2)
  const { position, uv } = ground.attributes
  const colors = []
  const snow = id === 'aurora-post'
  const storm = id === 'storm-orchard'
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i)
    position.setY(i, elevation(x, z, id) - .003)
    uv.setXY(i, x * .31 + .075 * Math.cos(z * .8), -z * .31 + .09 * Math.sin(x * .67))
    const shade = .77 + .15 * Math.cos(x * 1.1 + .79 * z) + .11 * Math.sin(.74 * x - z * .64)
    const moss = storm ? fade(Math.hypot(x,z),2.3,4.8)*(.69+.28*Math.cos(x*.93+z)) : 0
    const trail = 1 - fade(trackDistance(id,x,z), .65, 1.1)
    colors.push(shade*(1-.11*moss+.28*trail),shade*(1+.12*moss+.1*trail),shade*(1-.47*moss-.08*trail))
  }
  ground.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  ground.computeVertexNormals()
  const mat = new T.MeshStandardMaterial({
    map: k.assets?.map ?? null, normalMap: k.assets?.normalMap ?? null,
    roughness: storm ? .56 : snow ? .58 : .87, vertexColors: true,
    color: snow ? '#839fbc' : storm ? '#6d7164' : '#b9af9c'
  })
  const floor = k.add(new T.Mesh(ground, mat), [0, 0, 0])
  floor.name = 'Terrain'
  floor.receiveShadow = true
  const clusters = (count: number, from: number, to: number, scale: number, bury = 0): Instance[] =>
    Array.from({ length: count }, (): Instance => {
      const a = k.random() * tau
      const radius = from + (to - from) * k.random() ** 1.5
      const x = radius * Math.sin(a), z = radius * Math.cos(a)
      const width = (.43 + .78 * k.random()) * scale
      const doorway = id === 'cinder-gate' && z < -1.4 && z > -5 && Math.abs(x-.48) < 1.82
      return [x, elevation(x, z, id) - bury * width - .026, z, doorway ? width * .14 : width, k.random() * tau]
    }).filter(([x,,z,size]) => trackDistance(id,x,z) > 1.18 + size*.6)
  if (snow) {
    scatter(k, 'boulder_01', clusters(7, 10, 21, 2.1, .34), '#98acbe')
    pines(k, true)
  } else {
    scatter(k, 'grass_medium_01', clusters(242, 2.7, 11, 1.24), '#d0cbad')
    scatter(k, 'shrub_01', clusters(41, 3.4, 16, 1.18), '#b9c4ac')
    if (storm) {
      scatter(k, 'namaqualand_cliff_01', clusters(17, 15, 32, 8, .35), '#8e94a5')
      scatter(k, 'namaqualand_cliff_01', clusters(37, 10, 18, 2.44, .24), '#575655')
      scatter(k, 'grass_medium_01', clusters(377, 5, 19, 1.07), '#c1a45e')
    }
    else {
      scatter(k, 'fern_02', clusters(72, 2.5, 11, .86), '#749265')
      pines(k, false)
    }
  }
}

// Layered, drooping sprays grow out from a central trunk. The snow collects
// on the upper faces. One geometry and one draw for the entire tree line.
function pines(k: Kit, snow: boolean) {
  const vertices: number[] = [], colors: number[] = []
  const needle = (a: V, b: V, c: V, v: number) => {
    vertices.push(...a, ...b, ...c)
    for (const s of [.19, 1, .59]) colors.push(.49 * v * s, .71 * v * s, v * s)
  }
  for (let i = 0; i < 137; i++) {
    const a = i * 2.4
    const r = snow ? 18 + 27 * k.random() : 10 + 24 * k.random()
    const x = Math.cos(a) * r, z = Math.sin(a) * r
    if (trackDistance(snow ? 'aurora-post' : 'cinder-gate',x,z) < 3.4) continue
    const y = elevation(x, z) - .33, height = (snow ? 3 : 4.2) + 5.2 * k.random()
    k.beam([x, y, z], [x, y + height, z], .13, '#403834', k.root, .1)
    const layers = r < 26 ? 34 : 19
    for (let j = 0; j < layers; j++) {
      const f = j / layers
      const h = y + height * (.13 + .87 * f)
      for (let b = 0; b < 12; b++) {
        const angle = 2.4 * j + b * .524 + .12 * k.random()
        const length = (.06 + .095 * k.random()) * height * (1 - f) ** .7
        const point = (offset: number, radius: number, dy: number): V => [
          x + length * radius * Math.sin(angle + offset), h + length * dy,
          z + length * radius * Math.cos(angle + offset)]
        const shade = (snow ? .065 : .019) + (snow ? .27 : .052) * k.random() ** 3
        const root: V = [x, h + height * .046, z]
        const tip = point(0, 1, -.25)
        needle(root, tip, point(-.19, .67, -.37), shade)
        needle(root, tip, point(.25, .70, -.34), shade * .62)
        for (const side of [-1,1]) {
          const j = k.random()*.37
          needle(point(0,.21+j, .04),point(.23*side,.67+j,-.44),point(.08*side,.52+j,-.15),shade*.75)
        }
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  k.add(new T.Mesh(geometry, new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true })), [0, 0, 0])
}

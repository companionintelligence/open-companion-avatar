import book from '../dioramas/dialogue.json'
import type { Point, Thing, Vec3 } from '@ci-avatar/engine/walk'
import { elevation, entrance, stations } from '../dioramas/ground'
import { DIORAMAS, type DioramaId } from '../environmentTypes'
import type { SceneSpec } from './sceneSpec'

type XZ = [number, number]
type Landmark = [label: string, at: Vec3, stand: XZ, size: Vec3, line: string]
interface World {
  about: string
  object: string
  source: string
  destination: string
  hint: string
  result: string
  off: string
  pickup: XZ
  install: XZ
  // While the visitor directs the action, both residents step clear of the working area.
  residents: [XZ, XZ]
  bench: XZ
  survey: XZ
  vista: string
  landmarks: Landmark[]
  boundary: XZ[]
  obstacles: [x: number, z: number, radius: number, tapHeight?: number][]
}

export const worldPlans: Record<DioramaId, World> = {
  'cinder-gate': {
    about: 'Carry a letter through the ruins with Tal and Bea. The postmark is nine years old.',
    object: 'Sealed letter', source: 'Plinth', destination: 'Dial', off: 'Close the gate',
    hint: book['cinder-gate'].field.hint[1] as string,
    result: book['cinder-gate'].field.result[1] as string,
    pickup: [-1.49, -.24], install: [.59, 1.36], residents: [[-2.43, .38], [2.05, -.49]],
    bench: [-6.68,-10.1], survey: [-4.7, 3.65], vista: book['cinder-gate'].field.vista[1] as string,
    landmarks: [
      ['Aqueduct', [-5.73,4.03,-19], [-6.47,-17.51], [4.76,6,1.32], book['cinder-gate'].field.point0[1] as string],
      ['Arch', [.48, 1.9, -3.48], [1.28, -1.03], [2.8, 3.3, .48], book['cinder-gate'].field.point1[1] as string],
      ['Lantern', [-2.18, .6, -1.94], [-2.86, -.99], [.52, .96, .5], book['cinder-gate'].field.point2[1] as string]
    ],
    boundary: [[-7.56,-18.12],[-3.72,-18.12],[-3.72,-1.41],[4.2,-1.41],[5,3.3],[2,5.6],[-7.56,5.6]],
    obstacles: [[-1.87,-.91,.36],[2.51,.79,.4],[-2.18,-1.94,.3],[2.99,-1.98,.3]]
  },
  tidewatch: {
    about: 'Walk the storm pier with Iona and Kit. Relight the signal for the last crossing.',
    object: 'Lamp', source: 'Bollard', destination: 'Signal post', off: 'Stop the signal',
    hint: book['tidewatch'].field.hint[1] as string,
    result: book['tidewatch'].field.result[1] as string,
    pickup: [-.81,-.77], install: [.27,1.89], residents: [[-1.81,.18],[-.32,.4]],
    bench: [.55, 14.8], survey: [-1.42, 10.8], vista: book['tidewatch'].field.vista[1] as string,
    landmarks: [
      ['Boathouse', [-.54,1.48,18.86], [.44,17.34], [2.9,3,2.5], book['tidewatch'].field.point0[1] as string],
      ['Windsock', [-1.93,1.91,-1.66], [-1.41,-.61], [.51,1.56,.44], book['tidewatch'].field.point1[1] as string],
      ['Life ring', [-2.15,.2,1.44], [-1.24,1.55], [.25,.55,.51], book['tidewatch'].field.point2[1] as string]
    ],
    boundary: [[-2.13,-1.78],[-.02,-1.78],[-.02,1.36],[1.06,1.36],[1.06,17.84],[-2.13,17.84]],
    // Ring, rope coil, crate and mooring peg. Keep their full walking clearance.
    obstacles: [[-1.74,-1.35,.26,.15],[-1.82,2.85,.36,.31],[-.37,-1.34,.34],[-.98,2.35,.09,.15]]
  },
  'aurora-post': {
    about: 'Join Suri and Bram on the ice. Align a hand-cut prism under the northern lights.',
    object: 'Prism', source: 'Sample stand', destination: 'Tripod', off: 'Melt the ice',
    hint: book['aurora-post'].field.hint[1] as string,
    result: book['aurora-post'].field.result[1] as string,
    pickup: [-.21,.29], install: [.73,1.59], residents: [[-1.94,-.34],[2.07,.24]],
    bench: [-7.68,-10.1], survey: [4.42,4.9], vista: book['aurora-post'].field.vista[1] as string,
    landmarks: [
      ['Lodge', [-6.9,3.03,-17.42], [-5.94,-15.16], [3.89,4.15,2.83], book['aurora-post'].field.point0[1] as string],
      ['Ice basin', [.56,.32,-3.65], [-.46,-1.67], [3,.7,2], book['aurora-post'].field.point1[1] as string],
      ['Field case', [2.65,.38,-1.66], [1.57,-1.1], [1.24,.8,1], book['aurora-post'].field.point2[1] as string]
    ],
    boundary: [[-8.34,-15.73],[-4.94,-15.73],[-4.94,-2.24],[5.8,-2.24],[6.2,6.4],[-8.34,6.4]],
    obstacles: [[-2.67,-1.58,.81],[2.65,-1.66,.81]]
  },
  'storm-orchard': {
    about: 'Race the rain with Jun and Oren. Get the mill running before Gran arrives.',
    object: 'Spindle', source: 'Workbench', destination: 'Generator', off: 'Stop the mill',
    hint: book['storm-orchard'].field.hint[1] as string,
    result: book['storm-orchard'].field.result[1] as string,
    pickup: [.92,.01], install: [-.06,1.52], residents: [[-2.18,.03],[1.44,1.64]],
    bench: [5.98,-10.1], survey: [4.51,4.06], vista: book['storm-orchard'].field.vista[1] as string,
    landmarks: [
      ['Windmill', [6.8,4.52,-19], [5.62,-16.4], [4.9,7.1,3.4], book['storm-orchard'].field.point0[1] as string],
      ['Coil', [-1.38,1.25,-.86], [-.68,-.41], [.4,1.62,.45], book['storm-orchard'].field.point1[1] as string],
      ['Pear tree', [5.6,1.38,-2.5], [4.23,-1.66], [2.2,3,2], book['storm-orchard'].field.point2[1] as string]
    ],
    boundary: [[-4,-3.75],[1.42,-3.75],[4.75,-17],[8.28,-17],[5.14,-3.75],[6.7,-3.75],[6.7,6.2],[-4,5]],
    obstacles: [[-1.87,-.91,.35],[2.51,.79,.4],[-1.38,-.86,.24],[.64,-1.5,.13],[-2.39,1.17,.1],[2.39,1.17,.1],[5.6,-2.5,.55]]
  },
  'star-ferry': {
    about: 'Search the orbital dock with Rafi and Ada. A missing ferry needs a way home.',
    object: 'Beacon', source: 'Charger', destination: 'Console', off: 'Cancel the call',
    hint: book['star-ferry'].field.hint[1] as string,
    result: book['star-ferry'].field.result[1] as string,
    pickup: [-.45,-.28], install: [.95,1.13], residents: [[-3.89,.76],[2.39,.4]],
    bench: [-2.25,14.8], survey: [4.96,8.6], vista: book['star-ferry'].field.vista[1] as string,
    landmarks: [
      ['Airlock', [0,1.86,18.18], [-1.1,16.27], [5.8,3.75,2.7], book['star-ferry'].field.point0[1] as string],
      ['Dish', [-2.72,1.19,-.83], [-1.83,-.32], [1.4,1.68,1.39], book['star-ferry'].field.point1[1] as string],
      ['Landing pad', [1.89,.49,-.99], [.91,-.53], [1.48,1,1.33], book['star-ferry'].field.point2[1] as string]
    ],
    boundary: [[-6.6,-3],[6.6,-3],[6.6,16.91],[-6.6,16.91]],
    obstacles: [[-2.72,-.83,.45],[1.89,-.99,.75],[-.36,-1.83,.79],[-2.67,-1.58,.76],[2.65,-1.66,.77]]
  }
}

const point = ([x, z]: XZ): Point => ({ x, z })
const name = (label: string) => ({ label, words: [label.toLowerCase()] })

function world(id: DioramaId): SceneSpec {
  const w = worldPlans[id]
  const { title, action } = DIORAMAS[id]
  const { start, socket } = stations[id]
  const floorHeight = (x: number, z: number) => elevation(x, z, id)
  function support(key: string, label: string, at: Vec3, spot: XZ): Thing {
    const stand = point(spot)
    const target = key === 'receiver'
    return {
      id: key, ...name(label), stand, at: [at[0], .41, at[2]], size: [.44,.74,.44],
      line: target ? book[id].field.support[1] as string : w.hint,
      slot: { ...name(label), stand, at },
      use: target ? { on: action, off: w.off, line: w.result, hand: [at[0],.74,at[2]] } : undefined
    }
  }
  const [x,z] = w.survey
  const [seatX,seatZ] = w.bench
  const [, centre, , extent] = w.landmarks[0]
  return {
    id, label: title, about: w.about, room: true, softShadow: true, floorHeight,
    look: { landmark: { x: centre[0], y: centre[1], z: centre[2], height: extent[1] },
      cameraDistance: 4.03, portraitCameraDistance: 8.9, cameraTargetDrop: .06,
      portraitCameraTargetDrop: .15, shift: 1.3, figureScale: .82, iblIntensity: .1, rigScale: .19 },
    stage: {
      start: entrance,
      floor: {
        bounds: [w.boundary.map(point)],
        // The legs support a wider, overhanging slat. Leave toe room when rising.
        objects: [[
          { x: seatX-.145, z: seatZ-.43 }, { x: seatX+.145, z: seatZ-.43 },
          { x: seatX+.145, z: seatZ+.43 }, { x: seatX-.145, z: seatZ+.43 }
        ]],
        circles: [
          ...w.obstacles.map(([x,z,radius,tapHeight]) => ({ x,z,radius,tapHeight })),
          ...w.residents.map(spot => ({ ...point(spot), radius: .26 })),
          ...[start,socket].map(([x,,z]) => ({ x,z, radius: .21 })),
          { x,z,radius:.37 }
        ]
      },
      things: [
        { id: 'parcel', ...name(w.object), at: start, size: [.34,.32,.33], stand: point(w.pickup),
          portable: { home: 'source' }, line: w.hint },
        support('source', w.source, start, w.pickup),
        support('receiver', w.destination, socket, w.install),
        ...w.landmarks.map(([label,at,stand,size,line]) => ({
          id: label.toLowerCase().replaceAll(' ', '-'), ...name(label), at, stand: point(stand), size, line, lineOnArrival: true
        })),
        { id: 'searchlight', ...name('Searchlight'), at: [x,floorHeight(x,z)+1.06,z], size: [.75,1.52,.76],
          stand: { x: x + (x < 0 ? .36 : -.36), z: z + (z < 5.35 ? -.78 : .78) }, line: w.vista,
          use: { on: 'Start the searchlight', off: 'Stop the searchlight', line: w.vista } }
      ],
      seats: [{
        id: 'bench', ...name('Bench'), ...point(w.bench), height: .41,
        yaw: w.bench[0] < 0 ? Math.PI / 2 : -Math.PI / 2
      }]
    }
  }
}

export const worlds = (Object.keys(worldPlans) as DioramaId[]).map(world)

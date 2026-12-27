import * as T from 'three'
import { tau, type V, type Kit } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { surveys } from './places'

type Outline = 'pointed' | 'fan' | 'round' | 'kite' | 'tern' | 'owl' | 'magpie'
function flight(
  name: string,
  outline: Outline,
  span: number,
  count: number,
  beats: number,
  mantle: string,
  belly: string,
  tips: string,
  bill = '#3a3028'
) {
  return { name, outline, span, count, beats, mantle, belly, tips, bill }
}
type Flight = ReturnType<typeof flight>

// Span in metres, beats per second during powered flight. The orbital dock
// only has life in its enclosed growing stations.
const flights: Record<JourneyId, Flight | undefined> = {
  'old-gate': flight('western jackdaw', 'fan', 0.68, 4, 5.5, '#25232a', '#535961', '#18171d'),
  'northern-lights': flight('snowy owl', 'owl', 1.44, 1, 2.8, '#e1ded4', '#fcfcf8', '#71757e'),
  'star-deck': undefined,
  'concert-stage': flight('black-headed gull', 'pointed', 0.98, 3, 4.3, '#adb0b9', '#eeefe5', '#28252c', '#a43b24'),
  kitchen: flight('rock dove', 'round', 0.69, 5, 6.4, '#555970', '#a9a7a3', '#302f38'),
  workshop: flight('red kite', 'kite', 1.73, 1, 2.8, '#894f32', '#b97d51', '#302522', '#e3b05a'),
  observatory: flight('barn owl', 'owl', 1.04, 1, 3.1, '#ad7742', '#fff8e6', '#856348'),
  'record-shop': flight('herring gull', 'pointed', 1.43, 3, 3.1, '#899aab', '#f8f6ea', '#292935', '#f8af36'),
  retrofutura: flight('common kestrel', 'fan', 0.78, 2, 4.2, '#a05c34', '#e6c49a', '#382f2b'),
  'datacenter-1970s': flight('northern goshawk', 'fan', 1.17, 1, 3.7, '#596474', '#ded9d4', '#3f424d'),
  'museum-1960s': flight('common tern', 'tern', 0.79, 4, 4.6, '#a0adb8', '#fafafa', '#353644', '#e5582f'),
  'museum-1970s': flight('wood pigeon', 'round', 0.8, 4, 5.8, '#738096', '#b29394', '#3c4054'),
  'museum-1980s': flight('short-eared owl', 'owl', 1.09, 1, 3.2, '#79604d', '#f3ddb0', '#584938'),
  'museum-1990s': flight('osprey', 'fan', 1.64, 1, 2.7, '#605443', '#faf4de', '#383536'),
  'gaussian-workshop': flight('Eurasian magpie', 'magpie', 0.61, 3, 5.1, '#23394a', '#e9e9df', '#13222c'),
  none: flight('tawny owl', 'owl', 0.98, 1, 3.4, '#79543d', '#d0a379', '#483429'),
  'cinder-gate': flight('raven', 'fan', 1.4, 2, 3.4, '#202737', '#303444', '#171923'),
  tidewatch: flight('great black-backed gull', 'pointed', 1.65, 3, 2.9, '#383d43', '#f6f2e7', '#181c21', '#e9ab36'),
  'aurora-post': flight('snow petrel', 'pointed', 0.94, 3, 4.1, '#f6fcff', '#e4edf6', '#bdccdb', '#191d25'),
  'storm-orchard': flight('common buzzard', 'fan', 1.31, 1, 3.3, '#6f4e39', '#caaf95', '#382a24'),
  'star-ferry': undefined
}

export function birdSpecies(id: JourneyId) {
  return flights[id]?.name
}

// Build one vertex-coloured surface per rigid part. The scale is half a
// wingspan, the beak points down +Z and the wing joints lie on the X axis.
class Surface {
  private positions: number[] = []
  private colours: number[] = []
  private indices: number[] = []
  point(at: V, tint: string, shade = 1) {
    const colour = new T.Color(tint).multiplyScalar(shade)
    this.positions.push(...at)
    this.colours.push(colour.r, colour.g, colour.b)
    return this.positions.length / 3 - 1
  }
  face(a: number, b: number, c: number, d?: number) {
    this.indices.push(a, b, c)
    if (d !== undefined) this.indices.push(a, c, d)
  }
  // A curved quill with a central ridge and tapering vanes.
  feather([x, y, z]: V, [tx, ty, tz]: V, width: number, colour: string, tip: string) {
    const scale = width / Math.hypot(tz - z, tx - x)
    const sx = (tz - z) * scale,
      sz = (x - tx) * scale
    for (let j = 0; j <= 4; j++) {
      const t = j * 0.25
      const w = [0.58, 1, 0.97, 0.86, 0.41][j]
      for (let v = -1; v <= 1; v++) {
        const i = this.point(
          [
            x + (tx - x) * t + sx * w * v,
            y + (ty - y) * t + 0.012 * Math.sin(t * Math.PI) - 0.006 * Math.abs(v),
            z + (tz - z) * t + sz * w * v
          ],
          j < 3 ? colour : tip,
          v === 0 ? 1 : 0.8
        )
        if (j && v > -1) this.face(i - 4, i - 3, i, i - 1)
      }
    }
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colours, 3))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    return g
  }
}

function body(f: Flight) {
  const s = new Surface()
  const owl = f.outline === 'owl'
  const pale = f.outline === 'pointed'
  const head = owl ? 0.072 : 0.047
  const hooked = f.outline === 'kite' || f.outline === 'fan'
  // Tail coverts, barrel, breast, nape, crown and two sections of the bill.
  // Sections give lengthwise position, height, and horizontal/vertical radii.
  const rings: [number, number, number, number][] = [
    [-0.257, 0.009, 0.013, 0.018],
    [-0.163, 0.004, 0.048, 0.052],
    [-0.045, -0.006, 0.085, 0.089],
    [0.063, -0.01, 0.088, 0.092],
    [0.143, -0.001, 0.067, 0.067],
    [0.183, 0.019, head, 0.055],
    [0.221, 0.026, head, 0.057],
    [0.262, 0.023, 0.78 * head, 0.039],
    [0.273, 0.016, 0.021, 0.016],
    [owl ? 0.292 : hooked ? 0.317 : 0.335, 0.014, 0.009, 0.008],
    [owl ? 0.296 : hooked ? 0.326 : 0.353, hooked ? -0.008 : 0.004, 0.002, 0.001]
  ]
  rings.forEach(([z, y, w, h], row) => {
    for (let j = 0; j < 12; j++) {
      const a = (j * tau) / 12
      const colour =
        row >= 8 ? f.bill : Math.cos(a) < -0.05 || (row > 4 && pale) || (owl && row > 6) ? f.belly : f.mantle
      const i = s.point([Math.sin(a) * w, y + Math.cos(a) * h, z], colour)
      if (row) {
        const next = j === 0 ? i + 11 : i - 1
        s.face(i - 12, next - 12, next, i)
      }
    }
  })
  for (const side of [-1, 1]) {
    // The owl's eyes face forward on the facial disc.
    const eye = s.point(owl ? [side * 0.032, 0.037, 0.273] : [side * head * 1.04, 0.034, 0.222], '#191411')
    for (let j = 0; j < 9; j++) {
      const a = (j * tau) / 8
      const i = s.point(
        owl
          ? [side * 0.032 + 0.014 * Math.sin(a), 0.037 + 0.014 * Math.cos(a), 0.269]
          : [side * head * 1.01, 0.034 + 0.009 * Math.cos(a), 0.222 + 0.009 * Math.sin(a)],
        '#2d2418'
      )
      if (j) s.face(eye, i - 1, i)
    }
  }
  for (let j = -5; j <= 5; j++) {
    const a = j * 0.2
    const fork = f.outline === 'kite' || f.outline === 'tern'
    const len = f.outline === 'magpie' ? 0.68 : fork ? 0.365 + 0.16 * a * a : 0.435 - 0.036 * a * a
    s.feather([a * 0.024, 0.017, -0.171], [0.112 * a, 0.003 + 0.017 * a * a, -len], 0.018, f.mantle, f.tips)
  }
  return s.geometry()
}

function wing(f: Flight, side: number, outer: boolean) {
  const s = new Surface()
  const pointed = f.outline === 'pointed' || f.outline === 'tern'
  const fan = f.outline === 'fan' || f.outline === 'kite'
  const chord = pointed ? 0.77 : 1
  // The inner spar and the hand share exactly the same wrist cross-section.
  // Coverts are cambered front to back, with a swept leading edge.
  for (let j = 0; j <= 6; j++) {
    const t = j / 6
    const x = outer ? 0.375 * t - 0.02 : 0.46 * t
    const lead = outer ? 0.111 - 0.107 * t * t : 0.077 + 0.034 * t - 0.036 * Math.sin(Math.PI * t)
    const width = chord * (outer ? 0.224 * (1 - 0.56 * t) : 0.224 + 0.034 * Math.sin(Math.PI * t))
    for (let v = 0; v <= 4; v++) {
      const a = v / 4
      const stripe = f.outline === 'round' && (j === 2 || j === 4) && outer
      const patch = (f.outline === 'magpie' || f.outline === 'kite') && outer && t < 0.62
      const i = s.point(
        [x * side, 0.033 * Math.sin(a * Math.PI), lead - width * a],
        stripe ? f.tips : patch ? '#f8eadb' : f.mantle,
        1.03 - 0.23 * a
      )
      if (j && v) s.face(i - 6, i - 5, i, i - 1)
    }
  }
  for (let j = 0; j < 10; j++) {
    const t = j / 9
    if (outer) {
      // Long individual fingers for soaring birds and a narrow swept
      // silhouette for gulls. Stagger roots to keep overlapping vanes apart.
      const reach = pointed ? 0.5 - 0.48 * t : 0.5 - 0.48 * (0.45 * t + 0.55 * t * t)
      const backsweep = pointed ? 0.143 + 0.095 * t : -0.019 + 0.258 * Math.sin(t * 2.12)
      s.feather(
        [side * (0.313 - 0.284 * t), 0.009 - 0.002 * j, -0.018],
        [side * reach, -0.025 - 0.021 * (1 - t), -backsweep * chord],
        fan && j < 5 ? 0.034 : 0.056,
        j < 5 ? f.tips : f.mantle,
        f.tips
      )
    } else {
      s.feather(
        [side * (0.018 + 0.044 * j), -0.004 - 0.001 * j, -0.036],
        [side * (0.042 + 0.046 * j), -0.018, -chord * (0.225 + 0.028 * Math.sin(t * Math.PI))],
        0.036,
        f.mantle,
        f.outline === 'pointed' ? f.belly : f.mantle
      )
    }
  }
  // Pivot at the leading edge. The trailing edge then slides under the
  // forearm on recovery rather than pulling the two panels apart.
  const geometry = s.geometry()
  if (outer) geometry.translate(0, 0, -0.111)
  return geometry
}

export function birds(k: Kit, id: JourneyId, clock: 'live' | 'story' = 'live') {
  const f = flights[id]
  if (!f) return
  const { count, span, beats } = f
  const material = new T.MeshLambertMaterial({
    vertexColors: true,
    side: T.DoubleSide
  })
  const flock = k.add(new T.Group(), [0, 0, 0])
  flock.name = 'birds-' + id
  flock.userData.species = f.name
  function part(name: string, geometry: T.BufferGeometry) {
    const mesh = new T.InstancedMesh(geometry, material, count)
    mesh.name = name
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    flock.add(mesh)
    return mesh
  }
  const torsos = part('Body', body(f))
  const wings = [-1, 1].map((side) => ({
    side,
    arm: part('Arm ' + side, wing(f, side, false)),
    hand: part('Hand ' + side, wing(f, side, true))
  }))
  const { crest, bend, side: direction } = surveys[id]
  const pace = 0.55 + 0.046 * beats + 0.018 * bend
  const formation = Array.from({ length: count }, (_, i) => ({
    scale: span * 0.5 * (1 - 0.036 * (i % 3)),
    lag: (i - (count - 1) * 0.5) * (0.25 + 0.2 * span),
    rx: 3.4 + 0.3 * Math.sin(i * 4.9),
    rz: 7.46 + 0.43 * Math.cos(i * 2.1),
    cadence: tau * (beats + 0.08 * Math.sin(i * 2.7))
  }))
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const torso = new T.Object3D(),
    arm = new T.Object3D(),
    hand = new T.Object3D()
  const posed = new T.Matrix4(),
    distal = new T.Matrix4()
  // Follow an oval inside the two lines of trees. Stay above the awnings
  // and turn before the beacon. Bank into the bend, pitch with the climb.
  function pose(t: number, lift: number) {
    for (let i = 0; i < torsos.count; i++) {
      const { scale, lag, rx, rz, cadence } = formation[i]
      const phase = t * pace + 0.07 * bend - lag
      const a = phase + 0.095 * Math.sin(2 * phase) + 0.044 * Math.sin(t * 1.5 + i)
      const sine = Math.sin(a),
        cosine = Math.cos(a)
      const rise = 0.44 * Math.sin(a * 2 + 0.44 * i)
      const beat = t * cadence + i * 3.2
      const effort = T.MathUtils.smoothstep(
        Math.sin(2.6 * a + i * 0.93) + 0.092 * beats + 3 * lift * (1 - lift),
        -0.65,
        0.48
      )
      const vx = direction * rx * cosine,
        vz = rz * sine
      const tangent = Math.hypot(vx, vz)
      torso.position.set(
        direction * rx * sine,
        crest + 2.99 + rise + lift + 0.17 * i - 0.035 * scale * effort * Math.sin(beat),
        -2.77 - rz * cosine
      )
      torso.rotation.set(
        -Math.atan2(0.88 * Math.cos(2 * a + 0.44 * i), tangent),
        Math.atan2(vx, vz),
        direction * (0.13 + 0.52 * cosine * cosine),
        'YXZ'
      )
      torso.scale.setScalar(scale)
      torso.updateMatrix()
      torsos.setMatrixAt(i, torso.matrix)
      for (const { side, arm: inner, hand: outer } of wings) {
        arm.position.set(side * 0.04, 0.013, 0)
        arm.rotation.z = side * (0.13 + 0.84 * effort * Math.sin(beat) + 0.035 * Math.sin(i + t * 1.7))
        arm.updateMatrix()
        posed.multiplyMatrices(torso.matrix, arm.matrix)
        inner.setMatrixAt(i, posed)
        hand.position.set(side * 0.46, 0, 0.111)
        hand.rotation.set(
          0.069 * effort * Math.cos(beat),
          side * 0.18 * effort * (1 + Math.cos(beat)),
          side * (-0.2 - 0.53 * effort * Math.cos(beat))
        )
        hand.updateMatrix()
        outer.setMatrixAt(i, distal.multiplyMatrices(posed, hand.matrix))
      }
    }
    torsos.instanceMatrix.needsUpdate = true
    for (const { arm, hand } of wings) {
      arm.instanceMatrix.needsUpdate = true
      hand.instanceMatrix.needsUpdate = true
    }
  }
  pose(0, 0)
  // Opening scenes can be scrubbed to any point in the story, including
  // rewinding to the first frame. Only a live destination has a beacon.
  if (clock === 'story') {
    k.ticks.push((t) => pose(motion?.matches ? 0 : t, 0))
    return
  }
  let time = 0,
    lift = 0,
    last: number | undefined
  k.ticks.push((now, phase) => {
    const delta = last === undefined ? 0 : Math.min(0.12, Math.max(0, now - last))
    last = now
    if (motion?.matches || !delta) return
    time += delta
    // The flock climbs away from the flash of the summit beacon.
    lift = T.MathUtils.damp(lift, phase === 5 ? 1 : 0, phase === 5 ? 1.8 : 0.7, delta)
    pose(time, lift)
  })
}

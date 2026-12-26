import * as T from 'three'
import { Kit, type V } from '../dioramas/kit'
import { landscape } from '../dioramas/landscape'
import { scatter } from '../dioramas/terrain'
import { sea } from '../dioramas/tidewatch'
import type { WorldAssets } from '../dioramas/worldAssets'
import type { JourneyId } from '../environmentTypes'
import { episodes, type JourneyScene } from './episodes'
import { grade, stalls, surveys } from './places'
import { instrument, weather } from './weather'
import { landmark } from './landmarks'

const brass = '#b98849',
  iron = '#354550'
function paving(k: Kit, marine: boolean, orbit: boolean, id: JourneyId) {
  const fieldHeight = (x: number, z: number) => grade(id, x, z)
  const site = surveys[id]
  const surface = new T.PlaneGeometry(31, 32, 40, 96)
  surface.rotateX(-Math.PI / 2)
  const { position: p, uv } = surface.attributes
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i) - 3.5
    p.setXYZ(i, x, fieldHeight(x, z), z)
    uv.setXY(i, (x + site.bend * z * 0.28) / (3 + site.bend * 0.4), (z - site.bend * x * 0.28) / (3 + site.bend * 0.4))
  }
  surface.computeVertexNormals()
  const ground = k.add(
    new T.Mesh(
      surface,
      new T.MeshStandardMaterial({
        map: k.assets?.map,
        normalMap: k.assets?.normalMap,
        roughness: marine ? 0.74 : 0.84,
        metalness: orbit ? 0.55 : 0.02,
        color: site.surface
      })
    ),
    [0, 0, 0]
  )
  ground.receiveShadow = true
  ground.name = 'Terraces'
  // A narrow timber, stone or metal route crosses the worn ground and
  // bends into the equipment landing. Use the same analytic surface for
  // each edge so the boards still follow the grade on a cross slope.
  const deck = marine || id === 'none' || id === 'storm-orchard'
  const width = orbit ? 2.35 : deck ? 1.38 : 1.19
  const centre = (z: number) => {
    const u = T.MathUtils.smoothstep(-z, -4, 12)
    return site.summit * u + site.bend * Math.sin(u * Math.PI) * 0.54
  }
  const way = new T.PlaneGeometry(2, 2, 10, 106)
  const a = way.attributes.position
  for (let i = 0; i < a.count; i++) {
    const z = -a.getY(i) * 14.5 - 3.5,
      x = centre(z) + a.getX(i) * width
    way.attributes.uv.setXY(i, a.getX(i) * 0.55, z * 0.36)
    a.setXYZ(i, x, fieldHeight(x, z) + 0.011, z)
  }
  way.computeVertexNormals()
  const path = k.add(
    new T.Mesh(
      way,
      new T.MeshStandardMaterial({
        color: orbit ? '#617488' : deck ? '#c5af99' : '#aeada3',
        map: deck ? k.assets?.timber : k.assets?.stone,
        normalMap: deck ? k.assets?.grain : k.assets?.relief,
        metalness: orbit ? 0.66 : 0.08,
        roughness: orbit ? 0.47 : 0.8,
        side: T.DoubleSide
      })
    ),
    [0, 0, 0]
  )
  path.receiveShadow = true
  for (const side of [-1, 1]) {
    const edge = (z: number): V => {
      const x = centre(z) + side * width
      return [x, fieldHeight(x, z) + 0.023, z]
    }
    for (let i = 0; i < 58; i++) {
      const z = 11 - i * 0.5
      const q = edge(z)
      k.beam(q, edge(z - 0.5), 0.033, orbit ? iron : brass)
      if (i % 5 === 0) {
        k.drum(q, 0.099, 0.121, 0.029, iron, 12)
        q[1] += 0.019
        k.drum(q, 0.061, 0.061, 0.018, site.accent, 12, undefined, true)
        k.halo(q, 0.51, site.accent, 0.39)
      }
      if (orbit && side === 1 && i % 3 === 0) k.beam(q, edge(z - 0.4), 0.05, site.accent, undefined, 1, true)
    }
  }
  // Safety rails climb the same grade as the path. Long connections bridge
  // the expansion joints and the local lights sit just below the handrail.
  function fence(a: V, b: V, count: number) {
    let before: V | undefined
    for (let i = 0; i <= count; i++) {
      const x = T.MathUtils.lerp(a[0], b[0], i / count),
        z = T.MathUtils.lerp(a[2], b[2], i / count)
      const h = fieldHeight(x, z)
      k.drum([x, h + 0.47, z], 0.05, 0.072, 1.05, iron, 10)
      if (before)
        for (const y of [0.28, 0.57, 0.98])
          k.beam(
            [before[0], before[1] + y, before[2]],
            [x, h + y, z],
            y === 0.98 ? 0.04 : 0.013,
            y === 0.98 ? brass : iron
          )
      if (i % 3 === 0) {
        k.drum([x, h + 1, z], 0.055, 0.06, 0.075, '#ffcb8a', 12, undefined, true)
        k.halo([x, h + 1, z], 0.73, '#ffb96b', 0.67)
      }
      before = [x, h, z]
    }
  }
  for (const s of [-1, 1]) {
    fence([s * 14.9, 0, -19], [s * 14.9, 0, 12], 16)
    const z = s < 0 ? -19 : 12
    fence([-14.9, 0, z], [14.9, 0, z], 16)
    k.box([0, fieldHeight(0, z) - 2.65, z], [31, 5.25, 0.6], iron)
  }
}

function signal(k: Kit, x: number, z: number, tint: string, id: JourneyId) {
  const fieldHeight = (x: number, z: number) => grade(id, x, z)
  const tower = k.add(new T.Group(), [x, fieldHeight(x, z), z])
  tower.name = 'Signal tower'
  k.drum([0, 0.12, 0], 0.53, 0.64, 0.24, iron, 24, tower)
  k.drum([0, 0.72, 0], 0.226, 0.39, 1.08, iron, 24, tower)
  k.box([0, 1, 0.26], [0.55, 0.34, 0.33], iron, undefined, tower)
  k.box([0, 1, 0.43], [0.44, 0.25, 0.023], brass, undefined, tower)
  for (let i = -2; i <= 2; i++)
    k.drum([i * 0.081, 1, 0.47], 0.028, 0.03, 0.055, i === 0 ? tint : iron, 12, tower, i === 0, [Math.PI / 2, 0, 0])
  instrument(k, tower, id)
  const lamp = k.add(new T.PointLight(tint, 0, 6), [0, 1.8, 0.37], tower)
  const glow = k.halo([0, 1.68, 0.36], 2.5, tint, 0.86, tower)
  return (t: number, active: boolean) => {
    glow.visible = active
    lamp.intensity = active ? 7 + Math.sin(t * 3) : 0
  }
}

function booth(k: Kit, at: V, theme: string, goods: string, working: boolean, open: boolean) {
  const group = k.add(new T.Group(), at)
  group.name = working ? 'Work counter' : 'Arcade booth'
  const base = '#695440'
  if (!open)
    for (const x of [-1.38, 1.38]) {
      for (const z of [-0.5, 0.5]) k.box([x, 1.24, z], [0.085, 3.12, 0.085], base, undefined, group)
      k.beam([x, 2.74, -0.58], [x, 2.34, 0.95], 0.044, brass, group)
      k.beam([x, 0.19, -0.53], [x, 1.51, 0.56], 0.047, base, group)
    }
  k.box([0, 0.32, 0], [2.68, 1.05, 0.94], base, undefined, group)
  for (let i = 0; i < 17; i++)
    k.box(
      [i * 0.156 - 1.25, 0.39, 0.479],
      [0.146, 0.89, 0.038],
      k.pick(['#7c573e', '#936948', '#8d6143']),
      undefined,
      group
    )
  k.box([0, 0.87, 0], [2.9, 0.102, 1.17], '#bc9864', undefined, group)
  if (!open)
    for (let i = 0; i < 13; i++) {
      const color = i % 2 ? '#d4c49a' : theme
      k.box([i * 0.245 - 1.47, 2.61, 0.12], [0.25, 0.059, 1.89], color, [0.251, 0, 0], group)
      k.box([i * 0.245 - 1.47, 2.265, 1.021], [0.243, 0.23, 0.034], color, undefined, group)
    }
  if (open) {
    k.beam([-1.18, 0.67, -0.34], [-1.18, 2.39, -0.34], 0.052, iron, group)
    k.beam([-1.18, 2.39, -0.34], [0, 2.39, 0.46], 0.052, iron, group)
  }
  const glow = k.halo([0, 2.24, 0.46], 1.87, '#ffb45d', 0.91, group)
  k.drum([0, 2.26, 0.46], 0.086, 0.25, 0.147, iron, 16, group)
  k.drum([0, 2.18, 0.46], 0.18, 0.16, 0.03, '#ffca72', 16, group, true)
  const lamp = k.add(new T.PointLight('#ffac57', 3.1, 4.8), [0, 2.07, 0.46], group)
  if (working) {
    k.box([0, 1.12, 0.17], [0.74, 0.39, 0.59], iron, undefined, group)
    k.box([0, 1.15, 0.475], [0.58, 0.17, 0.016], '#223a39', undefined, group)
    for (let j = -2; j <= 2; j++)
      k.drum([j * 0.11, 0.996, 0.48], 0.025, 0.027, 0.04, brass, 10, group, false, [Math.PI / 2, 0, 0])
    const dial = k.add(new T.Group(), [0, 1.15, 0.5], group)
    for (let j = -5; j <= 5; j++)
      k.box([0.041 * j, 0, 0], [0.025, 0.058 + (j % 3) * 0.02, 0.02], '#7affc5', undefined, dial, true)
    k.ticks.push((_t, phase) => {
      dial.visible = phase > 0
    })
  }
  for (const side of [-1, 1]) {
    const x = side * 0.887
    if (goods === 'harvest') {
      k.box([x, 0.98, 0], [0.88, 0.14, 0.85], '#937053', undefined, group)
      for (let j = 0; j < 32; j++) {
        const fruit = side > 0 ? k.pick(['#cb6936', '#ab4222', '#d69435']) : k.pick(['#c8b858', '#76a151'])
        k.drum(
          [
            x + ((j % 6) - 2.5) * 0.128 + 0.029 * k.random(),
            1.095 + 0.04 * k.random(),
            (Math.floor(j / 6) - 2.5) * 0.129
          ],
          0.062,
          0.057,
          0.112,
          fruit,
          9,
          group
        )
      }
    } else if (goods === 'reels') {
      for (let i = 0; i < 4; i++)
        k.drum([x, 0.953 + i * 0.075, 0.03], 0.295, 0.299, 0.069, i % 2 ? iron : brass, 32, group)
      k.ring([x, 1.218, 0.03], 0.23, 0.016, iron, undefined, group)
    } else if (goods === 'lines') {
      for (let i = 0; i < 7; i++) k.ring([x, 0.951 + i * 0.044, 0.09], 0.273, 0.027, '#c8a263', undefined, group)
      k.ring([x, 1.69, -0.38], 0.328, 0.074, '#d76432', [0, 0, 0], group)
    } else {
      for (let j = 0; j < 10; j++) {
        const height = 0.32 + 0.23 * k.random()
        k.box(
          [x + (j - 4.5) * 0.082, 0.927 + height / 2, -0.1],
          [0.078, height, 0.45],
          k.pick(['#2d4955', '#924d39', '#c3ad81']),
          undefined,
          group
        )
      }
    }
  }
  return (on: boolean) => {
    glow.material.opacity = on ? 0.87 : 0.16
    lamp.intensity = on ? 6.4 : 1.05
  }
}

export function buildField(scene: JourneyScene, assets?: WorldAssets) {
  const e = episodes[scene.id],
    id = e.terrain
  const k = new Kit(assets)
  const info = surveys[scene.id]
  const booths = stalls(scene.id)
  const fieldHeight = (x: number, z: number) => grade(scene.id, x, z)
  const market = ['kitchen', 'storm-orchard', 'record-shop'].includes(scene.id)
  k.root.name = 'field-' + scene.id
  const orbit = id === 'star-ferry',
    ice = id === 'aurora-post',
    marine = id === 'tidewatch'
  landscape(k, id, false)
  const key = k.root.children.find((n) => n instanceof T.DirectionalLight) as T.DirectionalLight
  key.position.set(...info.sun)
  key.color.set(info.warmth)
  key.intensity = orbit ? 3.4 : 1.36 + info.crest * 0.31
  const hemisphere = k.root.children.find((n) => n instanceof T.HemisphereLight) as T.HemisphereLight
  hemisphere.color.set(info.haze).lerp(new T.Color('#e3e9ff'), 0.52)
  hemisphere.groundColor.set(info.surface).multiplyScalar(0.43)
  const sky = k.root.getObjectByName('Horizon') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  sky.material.uniforms.yaw.value += info.bend * 0.21
  sky.material.uniforms.exposure.value.multiplyScalar(1 + info.ridge * 0.038)
  Object.assign(key.shadow.camera, { near: 1, far: 75, left: -24, right: 24, top: 22, bottom: -22 })
  key.shadow.camera.updateProjectionMatrix()
  paving(k, marine, orbit, scene.id)
  landmark(k, scene.id)
  weather(k, scene.id)
  if (marine) sea(k).position.y = -1.1
  const tint = info.accent
  const offset = info.bend * 2.9
  if (!orbit) {
    if (!marine) {
      // The drop beyond the gallery falls to a ring of folded foothills.
      const g = new T.PlaneGeometry(160, 160, 108, 108)
      g.rotateX(-Math.PI / 2)
      const { position: p, uv } = g.attributes
      const slope = (x: number, z: number) =>
        -3.1 +
        T.MathUtils.smoothstep(Math.hypot(x, z), 24, 50) *
          (info.ridge * (0.61 + 0.48 * Math.cos(0.128 * x + 0.157 * z + offset) + 0.39 * Math.sin(z * 0.24 + offset)) +
            1.6 * Math.sin(z * 0.77 + x * 0.54) +
            0.44 * Math.cos(x * 2.11 - z))
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          z = p.getZ(i)
        p.setY(i, slope(x, z))
        uv.setXY(i, x / 5, z / 5)
      }
      g.computeVertexNormals()
      k.add(
        new T.Mesh(
          g,
          new T.MeshStandardMaterial({ map: assets?.map, normalMap: assets?.normalMap, color: info.surface })
        ),
        [0, 0, 0]
      )
      const group: Parameters<typeof scatter>[2] = []
      for (let i = 0; i < 172; i++) {
        const a = i * 2.4,
          r = 27 + k.random() * 26,
          x = r * Math.cos(a),
          z = r * Math.sin(a)
        group.push([x, slope(x, z) - 0.38, z, ice ? 3 + k.random() * 6 : 3 + k.random() * 4, a])
      }
      scatter(k, ice ? 'boulder_01' : 'shrub_01', group)
    } else {
      for (const side of [-1, 1]) {
        const rocks: Parameters<typeof scatter>[2] = []
        for (let j = 0; j < 12; j++) {
          const x = side * (21 + 6 * k.random()),
            z = 19 - j * 4
          rocks.push([x, -2.25, z, (7 + info.ridge * 0.82) * (1 + 0.24 * Math.sin(j + offset)), j * 0.65 + offset])
        }
        scatter(k, 'coast_rocks_01', rocks)
      }
    }
  }
  const [[cx, , cz], [rx, , rz], [tx, , tz]] = scene.stage.things.map((o) => o.at)
  k.box([cx, 0.42, cz], [1.3, 0.84, 1.06], '#ab7943')
  for (const d of [-0.46, 0.46]) {
    k.box([cx + d, 0.42, cz], [0.074, 0.89, 1.09], iron)
    k.box([cx, 0.42, cz + d * 1.17], [1.33, 0.084, 0.038], brass)
  }
  scatter(k, ice || orbit ? 'old_military_crate' : 'wooden_crate_01', [[cx, 0.87, cz, 0.75, 0.18]])
  k.shadow([cx, 0.009, cz], 3.9, 3.7)
  // Cargo spill and packing straps carry the material of the trade.
  if (scene.id === 'storm-orchard' || scene.id === 'kitchen') {
    for (let i = 0; i < 28; i++)
      k.drum(
        [cx + ((i % 7) - 3) * 0.123, 1.01 + Math.sin(i) * 0.045, cz + 0.126 * (Math.floor(i / 7) - 1.5)],
        0.061,
        0.075,
        0.114,
        k.pick(['#b8592f', '#d79a46', '#b3a23e']),
        10
      )
  } else if (marine) {
    for (let i = 0; i < 7; i++) k.ring([cx, 0.92 + i * 0.055, cz], 0.457, 0.036, i % 2 ? '#a27a46' : '#ba975b')
  }
  const radio = k.add(new T.Group(), [rx, 0, rz])
  radio.name = 'Relay radio'
  k.box([0, 0.54, 0], [0.86, 1.08, 0.69], iron, undefined, radio)
  k.box([0, 1.3, 0], [0.8, 0.45, 0.54], '#a08054', undefined, radio)
  for (let i = 0; i < 11; i++) k.box([-0.29 + i * 0.056, 1.32, 0.28], [0.021, 0.29, 0.02], iron, undefined, radio)
  for (let i = 0; i < 5; i++)
    k.drum([-0.3 + i * 0.15, 0.94, 0.37], 0.047, 0.047, 0.065, brass, 16, radio, false, [Math.PI / 2, 0, 0])
  k.beam([0.29, 1.46, -0.18], [0.29, 2.74, -0.18], 0.019, iron, radio)
  const led = k.halo([0.29, 2.75, -0.18], 1.4, tint, 0.7, radio)
  k.shadow([rx, 0.009, rz], 3, 2.5)
  const tower = signal(k, tx, tz, tint, scene.id)
  const desk = scene.stage.things.find((o) => o.id === 'desk')!.at[0]
  const goods = ['kitchen', 'storm-orchard'].includes(scene.id)
    ? 'harvest'
    : ['none', 'record-shop', 'museum-1980s', 'retrofutura'].includes(scene.id)
      ? 'reels'
      : marine
        ? 'lines'
        : 'files'
  const counters = booths.map(([x, z], i) =>
    booth(
      k,
      [x, fieldHeight(x, z), z],
      ['#813924', '#1d4e51', '#835529', '#465066'][Math.abs(Math.floor(i + offset)) % 4],
      goods,
      x === desk && z === -4,
      !market
    )
  )
  const roof = ice ? '#856955' : iron
  // The lookout has an unobstructed view past the retaining wall.
  const h = info.crest
  for (const s of [-1, 1]) {
    k.beam([-14.87, h, -15 + s * 1.4], [-14.87, h + 3.4, -15 + s * 1.4], 0.109, iron)
    k.beam([-14.87, h + 3.13, -15 + s * 1.4], [-13.47, h + 3.36, -15 + s * 1.4], 0.069, brass)
  }
  k.box([-14.29, h + 3.46, -15], [2.04, 0.13, 3.4], roof, [0, 0, 0.1])
  // Catenary festoons lead uphill to the lens. The bulbs come on in sequence
  // once a reply is received, following the character up the grade.
  const points: T.Sprite[] = []
  for (const s of [-1, 1]) {
    if (!market && s * info.side > 0) continue
    const x = s * (market ? 11.9 : 14.22)
    for (let i = 0; i < 4; i++) {
      const z = 8 - i * 8
      k.beam([s * 14.83, fieldHeight(x, z), z], [s * 14.83, fieldHeight(x, z) + 5, z], 0.06, iron)
      k.beam([s * 14.83, fieldHeight(x, z) + 5, z], [x, fieldHeight(x, z) + 5, z], 0.041, iron)
      if (i === 3) break
      let prior: V = [x, fieldHeight(x, z) + 5, z]
      for (let j = 1; j <= 10; j++) {
        const f = j / 10
        const y = 5 + T.MathUtils.lerp(fieldHeight(x, z), fieldHeight(x, z - 8), f) - 2.1 * f * (1 - f)
        const point: V = [x, y, z - f * 8]
        k.beam(prior, point, 0.012, iron)
        k.drum([x, y - 0.08, z - f * 8], 0.034, 0.059, 0.135, '#dbad73', 8, undefined, true)
        points.push(k.halo([x, y - 0.09, z - f * 8], 1, tint, 0.48))
        prior = point
      }
    }
  }
  if (!orbit) {
    const group: Parameters<typeof scatter>[2] = []
    for (const side of [-1, 1])
      for (let j = 0; j < 49; j++) {
        const x = side * (15.67 + 1.6 * k.random()),
          z = 10.6 - j * 0.599
        group.push([x, fieldHeight(x, z) - 0.73, z, 1.43 + 1.9 * k.random(), j])
      }
    scatter(k, ice ? 'boulder_01' : marine ? 'coast_rocks_01' : 'shrub_01', group)
  }
  k.finish()
  tower(0, false)
  let powered: number | undefined
  return {
    root: k.root,
    dispose: () => k.dispose(),
    tick(t: number, using: readonly string[]) {
      const enabled = using.includes('desk')
      counters.forEach((switchOn, i) => switchOn(i > 1 || enabled))
      const active = using.includes('beacon'),
        connected = using.includes('radio-post')
      powered = connected || enabled ? (powered ?? t) : undefined
      led.visible = connected
      led.material.opacity = 0.72 + 0.24 * Math.sin(6 * t)
      points.forEach((glow, i) => {
        glow.material.opacity = powered !== undefined && t - powered > (i % 30) * 0.095 ? 0.83 : 0.07
      })
      tower(t, active)
      for (const tick of k.ticks) tick(t, active ? 5 : connected || enabled ? 1 : 0)
    }
  }
}

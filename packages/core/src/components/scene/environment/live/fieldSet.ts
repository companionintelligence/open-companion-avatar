import * as T from 'three'
import { Kit, type V } from '../dioramas/kit'
import { landscape } from '../dioramas/landscape'
import { scatter } from '../dioramas/terrain'
import { sea } from '../dioramas/tidewatch'
import type { WorldAssets } from '../dioramas/worldAssets'
import type { JourneyId } from '../environmentTypes'
import { artifact } from './artifacts'
import { paving } from './surfaces'
import { counter, station } from './stations'
import { daylight } from './daylight'
import { episodes, type JourneyScene } from './episodes'
import { grade, stalls, surveys } from './places'
import { instrument, weather } from './weather'
import { guestProp } from './guestProps'
import { birds } from './birds'
import { banks } from './banks'
import { pollinators } from './pollinators'
import { garden } from './garden'
import { landmark } from './landmarks'

const brass = '#b98849',
  iron = '#354550'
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

export function buildField(scene: JourneyScene, assets?: WorldAssets, model?: T.Group) {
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
  Object.assign(key.shadow.camera, {
    near: 1,
    far: 75,
    left: -24,
    right: 24,
    top: 22,
    bottom: -22
  })
  key.shadow.camera.updateProjectionMatrix()
  daylight(k, scene.id, key, hemisphere, sky.material)
  paving(k, scene.id)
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
          new T.MeshStandardMaterial({
            map: assets?.map,
            normalMap: assets?.normalMap,
            color: info.surface
          })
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
  const examine = artifact(k, scene.id, cx, cz, model)
  const respond = station(k, scene.id, rx, rz)
  const tower = signal(k, tx, tz, tint, scene.id)
  const desk = scene.stage.things.find((o) => o.id === 'desk')!.at[0]
  const counters = booths.map(([x, z]) => counter(k, scene.id, [x, fieldHeight(x, z), z], x === desk && z === -4))
  // Catenary festoons lead uphill to the lens. The bulbs come on in sequence
  // once a reply is received, following the character up the grade.
  const points: T.Sprite[] = []
  for (const s of [-1, 1]) {
    if (!market && scene.id !== 'none') break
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
  const [gx, , gz] = scene.stage.things.find((o) => o.id === 'guest')!.at
  const guest = guestProp(k, scene.id, [gx, 0, gz])
  banks(k, scene.id)
  const perches = garden(k, scene.id)
  birds(k, scene.id)
  pollinators(k, scene.id, perches)
  k.finish()
  tower(0, false)
  let powered: number | undefined
  return {
    root: k.root,
    dispose: () => k.dispose(),
    tick(t: number, using: readonly string[], inspecting = false) {
      const enabled = using.includes('desk')
      counters.forEach((switchOn, i) => switchOn(i === 0 && enabled))
      const active = using.includes('beacon'),
        connected = using.includes('radio-post')
      powered = connected || enabled ? (powered ?? t) : undefined
      examine(active || enabled || connected || inspecting, t)
      respond(connected, t)
      points.forEach((glow, i) => {
        glow.material.opacity = powered !== undefined && t - powered > (i % 30) * 0.095 ? 0.83 : 0.07
      })
      guest(t, using.includes('guest'))
      tower(t, active)
      for (const tick of k.ticks) tick(t, active ? 5 : connected || enabled ? 1 : 0)
    }
  }
}

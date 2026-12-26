import * as T from 'three'
import { Kit, type V } from '../dioramas/kit'
import { landscape, noise } from '../dioramas/landscape'
import { scatter } from '../dioramas/terrain'
import { sea } from '../dioramas/tidewatch'
import type { WorldAssets } from '../dioramas/worldAssets'
import type { SceneSpec } from '../scenes/sceneSpec'
import { booths, episodes, fieldHeight } from './episodes'

const brass = '#b98849',
  iron = '#354550'
function paving(k: Kit, marine: boolean, orbit: boolean) {
  const surface = new T.PlaneGeometry(31, 32, 40, 96)
  surface.rotateX(-Math.PI / 2)
  const { position: p, uv } = surface.attributes
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i) - 3.5
    p.setXYZ(i, x, fieldHeight(x, z), z)
    uv.setXY(i, x / 3.2, z / 3.2)
  }
  surface.computeVertexNormals()
  const ground = k.add(
    new T.Mesh(
      surface,
      new T.MeshStandardMaterial({
        map: k.assets?.map,
        normalMap: k.assets?.normalMap,
        roughness: marine ? 0.45 : 0.84,
        metalness: orbit ? 0.55 : 0.02,
        color: orbit ? '#8399b4' : '#d1d1cf'
      })
    ),
    [0, 0, 0]
  )
  ground.receiveShadow = true
  ground.name = 'Terraces'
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

// A run of workshops with recessed, individually glazed windows, eaves,
// purlins and working lamps. All the solid details share instance batches.
function arcade(k: Kit, x: number, z: number, heading: number, roof: string, floors: number) {
  const wing = k.add(new T.Group(), [x, fieldHeight(x, z), z])
  wing.rotation.y = heading
  const h = floors * 3.15
  k.box([0, h / 2 - 1, 0], [8.8, h + 2, 5.5], '#745747', undefined, wing)
  for (let i = 0; i < 5; i++) {
    const a = i * 2.15 - 4.3
    k.box([a, h / 2, 2.86], [0.17, h, 0.23], iron, undefined, wing)
    k.beam([a, h - 1.1, 2.96], [a, h - 0.21, 3.6], 0.063, iron, wing)
    for (let j = 0; j < floors && i < 4; j++) {
      const u = a + 1.075,
        y = 3.15 * j + 1.66
      const lit = k.random() > 0.38
      k.box([u, y, 2.81], [1.65, 1.97, 0.13], '#222731', undefined, wing)
      k.box(
        [u, y, 2.89],
        [1.46, 1.78, 0.045],
        lit ? k.pick(['#cc8f59', '#b27e52', '#906242']) : '#425668',
        undefined,
        wing,
        lit
      )
      for (const d of [-0.76, 0, 0.76]) k.box([u + d, y, 2.94], [0.051, 1.87, 0.05], iron, undefined, wing)
      for (const d of [-0.89, 0.31, 0.89]) k.box([u, y + d, 2.94], [1.55, 0.055, 0.06], iron, undefined, wing)
      k.box([u, y - 1, 2.97], [1.84, 0.11, 0.35], '#b29f85', undefined, wing)
    }
  }
  for (const s of [-1, 1]) {
    k.box([0, h + 0.46, s * 1.81], [9.54, 0.17, 3.88], roof, [s * 0.32, 0, 0], wing)
    for (let i = 0; i < 23; i++)
      k.box([i * 0.42 - 4.62, h + 0.56, s * 1.81], [0.036, 0.064, 3.86], iron, [s * 0.32, 0, 0], wing)
  }
  k.box([0, h - 0.13, 3.55], [9.6, 0.18, 0.15], iron, undefined, wing)
  k.box([-2.83, h + 0.92, -1.13], [0.69, 2.74, 0.85], iron, undefined, wing)
  k.box([-2.83, h + 2.3, -1.13], [0.81, 0.12, 0.98], brass, undefined, wing)
}

function signal(k: Kit, x: number, z: number, tint: string) {
  const tower = k.add(new T.Group(), [x, fieldHeight(x, z), z])
  tower.name = 'Signal tower'
  k.drum([0, 0.12, 0], 0.53, 0.64, 0.24, iron, 24, tower)
  k.drum([0, 1.46, 0], 0.22, 0.34, 2.55, iron, 18, tower)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4
    k.beam(
      [0.51 * Math.sin(a), 0.16, 0.51 * Math.cos(a)],
      [0.24 * Math.sin(a), 2.65, 0.24 * Math.cos(a)],
      0.037,
      brass,
      tower
    )
  }
  k.box([0, 1, 0.33], [0.44, 0.34, 0.23], iron, undefined, tower)
  k.box([0, 1, 0.455], [0.21, 0.13, 0.04], tint, undefined, tower, true)
  for (const y of [0.37, 1.37, 2.59, 3.28])
    k.drum([0, y, 0], y > 2 ? 0.55 : 0.355, y > 2 ? 0.55 : 0.355, 0.085, brass, 32, tower)
  k.drum([0, 3.5, 0], 0.078, 0.64, 0.36, iron, 32, tower)
  for (let i = 0; i < 10; i++)
    k.beam(
      [0.44 * Math.cos(i * 0.628), 2.62, 0.44 * Math.sin(i * 0.628)],
      [0.44 * Math.cos(i * 0.628), 3.26, 0.44 * Math.sin(i * 0.628)],
      0.019,
      iron,
      tower
    )
  const optical = k.add(new T.Group(), [0, 2.93, 0], tower)
  const lamp = k.add(new T.PointLight(tint, 14, 7), [0, 0, 0.47], optical)
  k.halo([0, 0, 0], 4, tint, 1, optical)
  k.drum([0, 0, 0], 0.27, 0.27, 0.49, tint, 36, optical, true)
  // Shade a noisy light shaft across the cone. Fade both ends and soften
  // its silhouette so the air catches the light without a hard polygon edge.
  const material = new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(tint) }, time: { value: 0 } },
    vertexShader: `varying float dist; varying vec3 v; varying vec3 n;
   void main(){dist=11.-position.y; vec4 p=modelViewMatrix*vec4(position,1.); v=p.xyz; n=normalMatrix*normal; gl_Position=projectionMatrix*p;}`,
    fragmentShader: `varying float dist; varying vec3 v; varying vec3 n; uniform float time; uniform vec3 tint;
   ${noise}
   void main(){float facing=abs(dot(normalize(v),normalize(n)));
     float veil=mist(vec2(dist*.48-time*.22,v.y*.98+time*.13));
     float glow=smoothstep(0.,.22,facing)*(1.-smoothstep(1.,22.,dist))*(.36+.72*veil);
     gl_FragColor=vec4(tint,.31*glow);
     #include <colorspace_fragment>
   }`,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending
  })
  const cone = k.add(
    new T.Mesh(new T.CylinderGeometry(0.17, 2.65, 22, 42, 1, true), material),
    [0, 1.32, 10.92],
    optical
  )
  cone.rotation.x = -Math.PI / 2 - 0.12
  cone.raycast = () => {}
  return (t: number, active: boolean) => {
    optical.visible = active
    lamp.intensity = active ? 15 : 0
    optical.rotation.y = t * 0.64
    material.uniforms.time.value = t
  }
}

function booth(k: Kit, at: V, theme: string, goods: string, working: boolean) {
  const group = k.add(new T.Group(), at)
  group.name = working ? 'Work counter' : 'Arcade booth'
  const base = '#695440'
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
  for (let i = 0; i < 13; i++) {
    const color = i % 2 ? '#d4c49a' : theme
    k.box([i * 0.245 - 1.47, 2.61, 0.12], [0.25, 0.059, 1.89], color, [0.251, 0, 0], group)
    k.box([i * 0.245 - 1.47, 2.265, 1.021], [0.243, 0.23, 0.034], color, undefined, group)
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

export function buildField(scene: SceneSpec, assets?: WorldAssets) {
  const e = episodes[scene.id],
    id = e.terrain
  const k = new Kit(assets)
  k.root.name = 'field-' + scene.id
  const orbit = id === 'star-ferry',
    ice = id === 'aurora-post',
    marine = id === 'tidewatch'
  landscape(k, id, false)
  const key = k.root.children.find((n) => n instanceof T.DirectionalLight) as T.DirectionalLight
  key.position.set(-17, 24, -14)
  Object.assign(key.shadow.camera, { near: 1, far: 75, left: -24, right: 24, top: 22, bottom: -22 })
  key.shadow.camera.updateProjectionMatrix()
  paving(k, marine, orbit)
  if (marine) sea(k).position.y = -1.1
  const tint = orbit ? '#5ee9ff' : ice ? '#75ffda' : marine ? '#ffc779' : id === 'cinder-gate' ? '#ff9751' : '#ffdc8a'
  const roof = k.pick(ice ? ['#734333', '#5f4035'] : ['#434d53', '#4a5d63'])
  const offset = e.place.length
  if (!orbit) {
    for (let i = 0; i < 3; i++) arcade(k, 18.6, 7 - 11 * i, -Math.PI / 2, roof, 1 + ((i + offset) % 2))
    for (let i = 0; i < (marine ? 1 : 3); i++) arcade(k, -18.7, 6 - i * 10, Math.PI / 2, roof, 1 + ((offset + i) % 3))
    if (!marine) {
      // The drop beyond the gallery falls to a ring of folded foothills.
      const g = new T.PlaneGeometry(160, 160, 108, 108)
      g.rotateX(-Math.PI / 2)
      const { position: p, uv } = g.attributes
      const slope = (x: number, z: number) =>
        -3.1 +
        T.MathUtils.smoothstep(Math.hypot(x, z), 24, 50) *
          (6 + 3 * Math.cos(0.19 * x + 0.11 * z) + 3 * Math.sin(0.23 * z + offset) + Math.sin(z * 0.77 + x * 0.54))
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          z = p.getZ(i)
        p.setY(i, slope(x, z))
        uv.setXY(i, x / 5, z / 5)
      }
      g.computeVertexNormals()
      k.add(
        new T.Mesh(g, new T.MeshStandardMaterial({ map: assets?.map, normalMap: assets?.normalMap, color: '#a3a5a5' })),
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
    } else
      scatter(k, 'coast_rocks_01', [
        [-23, -2, -21, 19, 1],
        [22, -3, -26, 21, 2],
        [-33, -3, 4, 18, 3]
      ])
  } else {
    for (let i = 0; i < 11; i++) {
      const a = i * 0.42
      k.ring([0, -8, -33 - i * 4], 24 - i * 0.8, 0.49, '#5d6a7f', [Math.PI * 0.17, 0, a])
      k.ring([0, -8, -33 - i * 4], 23.4 - i * 0.8, 0.046, tint, [Math.PI * 0.17, 0, a], undefined, true)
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
  const tower = signal(k, tx, tz, tint)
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
      ['#813924', '#1d4e51', '#835529', '#465066'][(i + offset) % 4],
      goods,
      x === desk && z === -4
    )
  )
  const hanging = k.add(new T.Group(), [0, 4.2, -4])
  for (let i = 0; i <= 32; i++) {
    const point = (v: number): V => [v * 0.42 - 6.72, 1.22 * ((v - 16) / 16) ** 2 - 1.54, 0]
    if (i) k.beam(point(i - 1), point(i), 0.013, iron, hanging)
    if (i % 2 === 0) {
      k.drum(point(i), 0.051, 0.061, 0.143, '#ffce89', 10, hanging, true)
      k.halo(point(i), 0.85, tint, 0.84, hanging)
    }
  }
  for (const s of [-1, 1]) k.beam([s * 6.72, fieldHeight(s * 6.72, -4), -4], [s * 6.72, 3.93, -4], 0.051, iron)

  // The lookout roof cantilevers over the safety rail.
  arcade(k, -10, -22.2, 0, roof, 2)
  for (const s of [-1, 1]) {
    k.beam([-14.87, 1.67, -15 + s * 1.4], [-14.87, 5.1, -15 + s * 1.4], 0.109, iron)
    k.beam([-14.87, 4.83, -15 + s * 1.4], [-13.47, 5.06, -15 + s * 1.4], 0.069, brass)
  }
  k.box([-14.29, 5.16, -15], [2.04, 0.13, 3.4], roof, [0, 0, 0.1])
  // Catenary festoons lead uphill to the lens. The bulbs come on in sequence
  // once a reply is received, following the character up the grade.
  const points: T.Sprite[] = []
  for (const s of [-1, 1]) {
    const x = s * 11.9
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
  k.finish()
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
      for (const tick of k.ticks) tick(t, active ? 5 : enabled ? 1 : 0)
    }
  }
}

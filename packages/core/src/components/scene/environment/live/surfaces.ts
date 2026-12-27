import * as T from 'three'
import { Kit, type V } from '../dioramas/kit'
import { scatter } from '../dioramas/terrain'
import type { JourneyId } from '../environmentTypes'
import { grade, stalls, surveys } from './places'
import { paintPlan } from './pavingPlans'

type Site = JourneyId
type Finish = {
  name: string
  scan: 'stone' | 'timber' | 'ground'
  tile: number
  normal: number
  roughness: number
}

function finish(name: string, scan: Finish['scan'], tile: number, normal: number, roughness: number): Finish {
  return { name, scan, tile, normal, roughness }
}

// Detail scales in metres. The scan supplies small-scale relief and grain,
// leaving joints, markings, tire wear and material colours to the site plan.
const surfaces: Record<Site, Finish> = {
  'old-gate': finish('Honey limestone and survey marks', 'stone', 2.21, 0.47, 0.69),
  'northern-lights': finish('Packed snow and sled runners', 'ground', 3.61, 0.87, 0.57),
  'star-deck': finish('Anodised growth bays', 'stone', 1.76, 0.097, 0.33),
  'concert-stage': finish('Weathered oak sound deck', 'timber', 2.99, 0.23, 0.52),
  kitchen: finish('Glazed terracotta and stall drains', 'ground', 1.8, 0.23, 0.55),
  workshop: finish('Varnished cycle banking', 'timber', 3.38, 0.23, 0.49),
  observatory: finish('Slate azimuth court', 'stone', 2.7, 0.29, 0.52),
  'record-shop': finish('Broadcast pier floorboards', 'timber', 3.77, 0.74, 0.63),
  retrofutura: finish('Dispatch apron seven', 'ground', 2.18, 0.49, 0.59),
  'datacenter-1970s': finish('Concrete loading bays', 'stone', 2.2, 0.28, 0.74),
  'museum-1960s': finish('River-marble compass mosaic', 'stone', 2.84, 0.12, 0.42),
  'museum-1970s': finish('Chalk seating chart', 'ground', 1.33, 0.17, 0.77),
  'museum-1980s': finish('Cinema parking terraces', 'stone', 1.27, 0.35, 0.64),
  'museum-1990s': finish('Dish footings and buried cable trench', 'stone', 2.5, 0.24, 0.61),
  'gaussian-workshop': finish('Calibrated cork turntable', 'timber', 1.26, 0.17, 0.63),
  none: finish('Outdoor thrust stage', 'timber', 3.51, 0.62, 0.72),
  'cinder-gate': finish('Postal tramway', 'stone', 2.46, 0.72, 0.66),
  tidewatch: finish('Storm-washed caissons', 'stone', 3.07, 0.37, 0.28),
  'aurora-post': finish('Glacier traverse', 'ground', 3.23, 1.17, 0.52),
  'storm-orchard': finish('Orchard cart ruts', 'ground', 3.85, 1.08, 0.78),
  'star-ferry': finish('Transfer ring assembly', 'ground', 1.74, 0.12, 0.44)
}

function material(k: Kit, id: Site) {
  const f = surfaces[id]
  const ground = new T.MeshStandardMaterial({
    roughness: f.roughness,
    envMapIntensity:id==='tidewatch'?.3:.12,
    metalness: id === 'star-ferry' || id === 'star-deck' ? 0.42 : 0.025,
    normalScale: new T.Vector2(f.normal, f.normal)
  })
  const assets = k.assets
  if (!assets || typeof document === 'undefined') {
    ground.color.set(surveys[id].surface)
    return ground
  }
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = window.matchMedia('(max-width: 720px)').matches ? 1024 : 2048
  const ctx = sheet.getContext('2d', { alpha: false })
  if (!ctx) {
    ground.map = assets.map
    return ground
  }
  paintPlan(ctx, id)
  const plan = new T.CanvasTexture(sheet)
  plan.channel = 1
  plan.colorSpace = T.SRGBColorSpace
  plan.anisotropy = 4
  ground.map = plan
  k.cleanup.push(() => {
    plan.dispose()
    sheet.width = sheet.height = 0
  })

  const [grain, relief] =
    f.scan === 'stone'
      ? [assets.stone, assets.relief]
      : f.scan === 'timber'
        ? [assets.timber, assets.grain]
        : [assets.map, assets.normalMap]
  ground.normalMap = relief
  // The existing standard lighting path retains the sunlight, reflection
  // probe, shadow and fog response used on characters and props. The two
  // sets of UVs share no sampler state with the cached model textures.
  ground.customProgramCacheKey = () => 'survey-finish'
  ground.onBeforeCompile = (shader) => {
    shader.uniforms.surfaceGrain = { value: grain }
    shader.fragmentShader =
      'uniform sampler2D surfaceGrain;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        #include <map_fragment>
        vec3 dryGrain = texture2D(surfaceGrain, vNormalMapUv).rgb;
        float scatterLight = dot(dryGrain,vec3(.299,.587,.114));
        // Preserve the scan's fine features without imposing the hue of
        // the source rock on the entire court.
        float wear = (scatterLight-.12)/(.19+scatterLight);
        diffuseColor.rgb *= clamp(1.12 + .73*wear, .65, 1.44);
      `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + .24*wear + .086, .36, .97);
      `
        )
  }
  return ground
}

// Where the traversable surface ends, give the site a profile in silhouette.
// All raised edging and hardware remain outside the actor bounds.
function perimeter(k: Kit, id: Site) {
  const point = (x: number, z: number, y = 0): V => [x, grade(id, x, z) + y, z]
  const steel = '#424953'
  const orbit = id === 'star-deck' || id === 'star-ferry'
  if (id === 'aurora-post' || id === 'northern-lights' || id === 'observatory') {
    for (const s of [-1, 1]) {
      for (let j = 0; j < 9; j++) {
        const x = s * 14.95,
          z = 10 - j * 3.38
        if (id === 'northern-lights') {
          const lamp = point(x, z, 0.69)
          k.drum(point(x, z, 0.27), 0.071, 0.094, 0.62, steel, 12)
          k.drum(lamp, 0.138, 0.12, 0.28, '#ffbe64', 12, undefined, true)
          k.drum(point(x, z, 0.87), 0.07, 0.187, 0.118, '#475e6a', 12)
          k.halo(lamp, 1.78, '#ff9b36', 0.61)
        } else if (id === 'aurora-post') {
          const h = 0.7 + k.random() * 0.73
          k.beam(point(x, z, -0.08), point(x, z, h), 0.025, '#aa5030')
          k.beam(point(x, z, h - 0.14), point(x, z, h), 0.031, '#ffbd6f', undefined, 1, true)
          k.box(point(x + s * 0.16, z, h - 0.23), [0.31, 0.21, 0.019], '#b9371e', [0.14, 0, -0.23])
        } else {
          k.drum(point(x, z, 0.28), 0.086, 0.09, 0.61, steel, 12)
          k.drum(point(x, z, 0.52), 0.092, 0.092, 0.066, '#ef5038', 12, undefined, true)
        }
      }
    }
    scatter(
      k,
      'boulder_01',
      Array.from({ length: 35 }, (_, i) => {
        const x = (i % 2 ? -1 : 1) * (15.4 + 0.56 * k.random()),
          z = 11 - 0.88 * i
        return [x, grade(id, x, z) - 0.33, z, 0.84 + k.random() * 1.55, i * 0.57]
      }),
      '#cddce8'
    )
  } else if (id === 'tidewatch' || id === 'record-shop' || id === 'museum-1990s') {
    for (const s of [-1, 1]) {
      let prior: V | undefined
      for (let i = 0; i <= 10; i++) {
        const x = s * 14.65,
          z = 11.46 - i * 3.02
        const h = id === 'record-shop' ? 0.9 : 0.54
        const top = point(x, z, h)
        k.drum(point(x, z, 0.04), 0.25, 0.28, 0.2, steel, 16)
        k.drum(point(x, z, h * 0.45), 0.13, 0.185, h, steel, 16)
        k.drum(top, 0.212, 0.205, 0.099, id === 'tidewatch' ? '#e5ac41' : '#6a5445', 16)
        if (prior && id === 'record-shop') {
          const mid = point(x, z + 1.51, h - 0.32)
          k.beam(prior, mid, 0.031, '#a49576')
          k.beam(mid, top, 0.031, '#a49576')
        }
        prior = top
      }
    }
  } else if (orbit || id === 'retrofutura') {
    for (const s of [-1, 1])
      for (let i = 0; i < 21; i++) {
        const z = 11 - i * 1.39,
          x = s * 14.79
        if (orbit) {
          for (const off of [0, 0.31]) k.beam(point(x + off, z, 0.21), point(x + off, z - 1.39, 0.21), 0.127, steel)
          k.box(point(x, z, 0.21), [0.91, 0.47, 0.21], i % 4 === 0 ? '#bd763c' : steel)
        }
        const p = point(x, z, orbit ? 0.46 : 0.12)
        k.drum(point(x, z, orbit ? 0.43 : 0.065), 0.14, 0.18, 0.108, '#202635', 12)
        k.drum(p, 0.064, 0.084, 0.083, surveys[id].accent, 10, undefined, true)
        if (i % 2 === 0) k.halo(p, 1.18, surveys[id].accent, 0.65)
      }
  } else if (id === 'workshop') {
    // Trackside barrier boards. Keep the slope of each board tangent to
    // the bank rather than placing a staircase along a smooth surface.
    for (const s of [-1, 1])
      for (let i = 0; i < 20; i++) {
        const x = s * 14.67,
          z = 11 - i * 1.52
        const a = point(x, z),
          b = point(x, z - 1.52)
        const pitch = Math.atan2(b[1] - a[1], 1.52)
        k.box(
          [x, (a[1] + b[1]) / 2 + 0.34, z - 0.76],
          [0.087, 1.03, 1.53 / Math.cos(pitch)],
          i % 6 < 4 ? '#f3e8c5' : '#9a3828',
          [pitch, 0, 0]
        )
      }
  } else if (id === 'datacenter-1970s' || id === 'museum-1980s') {
    for (let j = 0; j < 9; j++) {
      const x = -13.5 + j * 3.34
      if (id === 'museum-1980s') {
        k.drum(point(x, 11.84, 0.59), 0.043, 0.045, 1.2, steel, 10)
        for (const s of [-1, 1]) {
          k.box(point(x + s * 0.14, 11.84, 1.04), [0.212, 0.29, 0.16], steel)
          for (let i = 0; i < 4; i++)
            k.box(point(x + s * 0.14, 11.756, 0.982 + i * 0.033), [0.14, 0.014, 0.011], '#1b1a22')
        }
      } else {
        k.drum(point(x, -18.86, 0.47), 0.113, 0.128, 1, '#d59427', 12)
        for (const off of [0.16, 0.28]) k.drum(point(x, -18.86, 0.93 - off), 0.126, 0.126, 0.063, steel, 12)
      }
    }
  } else if (id === 'gaussian-workshop' || id === 'museum-1960s' || id === 'old-gate') {
    for (const s of [-1, 1])
      for (let i = 0; i < 18; i++) {
        const x = s * 14.79,
          z = 10.77 - i * 1.65
        if (id === 'gaussian-workshop') {
          k.box(point(x, z, 0.036), [0.61, 0.116, 1.65], i % 2 ? '#3e3734' : '#d6d2c8')
        } else {
          k.drum(point(x, z, 0.4), 0.125, 0.21, 1.08, '#978d70', 12)
          k.beam(point(x, z, 0.96), point(x, z - 1.65, 0.96), 0.098, '#847753')
        }
      }
  } else {
    const grass: Parameters<typeof scatter>[2] = []
    for (const s of [-1, 1])
      for (let i = 0; i < 43; i++) {
        const x = s * (14.8 + k.random() * 0.43),
          z = 11.34 - i * 0.71
        grass.push([x, grade(id, x, z) - 0.11, z, 0.87 + k.random() * 0.93, k.random() * 6.28])
      }
    scatter(k, 'grass_medium_01', grass)
  }
}

export function paving(k: Kit, id: Site) {
  const { name, tile } = surfaces[id]
  const geo = new T.PlaneGeometry(31, 32, 70, 108)
  geo.rotateX(-Math.PI / 2)
  const { position: p, uv } = geo.attributes
  geo.setAttribute('uv1', uv.clone())
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i) - 3.5
    // Fold the last row down behind the beach, banks or deck. Keep the
    // whole navigation mesh on grade, including the vertical seams of
    // the two level landings where the cast can stop and use a prop.
    const drop = Math.abs(x) > 15.49 || Math.abs(z + 3.5) > 15.99
    const skirt = id === 'star-ferry' || id === 'star-deck' ? 1.52 : 6.4
    p.setXYZ(i, x, grade(id, x, z) - (drop ? skirt : 0), z)
    // The scan contains thirteen boards with a seam halfway through
    // the first. Align it with the cuts in the decks and the velodrome.
    const joint = 0.5 / 13
    if (id === 'none') uv.setXY(i, z / tile, -(x + 16) / tile + joint)
    else if (id === 'record-shop' || id === 'concert-stage') uv.setXY(i, x / tile, -(z + 20) / tile + joint)
    else if (id === 'workshop') {
      const radius = Math.hypot(23 - x, z + 8)
      const angle = Math.atan2(z + 8, 23 - x)
      uv.setXY(i, (22 * angle) / tile, -(radius - 4) / tile)
    } else uv.setXY(i, x / tile, -z / tile)
  }
  geo.computeVertexNormals()
  const floor = k.add(new T.Mesh(geo, material(k, id)), [0, 0, 0])
  floor.name = name
  floor.receiveShadow = true
  perimeter(k, id)
  if (id === 'storm-orchard' || id === 'kitchen') {
    // Dropped fruit gives scale at the foot of the pressing and market tables.
    for (const [x, z] of stalls(id)) {
      for (let i = 0; i < 11; i++) {
        const px = x + k.random() * 2.74 - 1.37,
          pz = z + 0.49 + k.random() * 0.57
        const r = 0.023 + k.random() * 0.032
        k.rock([px, grade(id, px, pz) + r * 0.77, pz], [r, r * 0.93, r], k.pick(['#d2ac43', '#a74728', '#758047']))
      }
    }
  }
}

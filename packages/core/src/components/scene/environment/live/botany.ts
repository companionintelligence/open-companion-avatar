import * as T from 'three'
import { tau, type Kit, type V } from '../dioramas/kit'

export type Plant = 'basil' | 'lavender' | 'fern' | 'ivy' | 'poppy' | 'daisy' | 'lupine' | 'grass' | 'reed' | 'lettuce'

// Colour in the heart of the plant, young growth, spacing relative to
// mature height, and the cap on individual crowns in one planting pocket.
const habit: Record<Plant, [number, number, number, number]> = {
  basil: [0x236137, 0x90bd3a, 0.58, 13],
  lavender: [0x456053, 0xa3b79b, 0.28, 26],
  fern: [0x21432b, 0x8fb943, 0.64, 5],
  ivy: [0x163529, 0x71a258, 0.61, 16],
  poppy: [0x2c572c, 0xaebb54, 0.32, 22],
  daisy: [0x40571e, 0x87ae38, 0.39, 19],
  lupine: [0x234a36, 0x8bb678, 0.47, 12],
  grass: [0x4e602f, 0xcac468, 0.28, 34],
  reed: [0x4c5628, 0xa6ad58, 0.26, 32],
  lettuce: [0x496e28, 0xd6e265, 0.84, 12]
}

// Each Kit is a separate clock. Shared uniforms keep the shadows and
// highlights moving with the same gust. No vertex uploads while walking.
const finishes = new WeakMap<Kit, { surface: T.MeshStandardMaterial; shadow: T.MeshDepthMaterial }>()
function foliage(k: Kit) {
  const cached = finishes.get(k)
  if (cached) return cached
  const surface = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.81,
    shadowSide: T.DoubleSide
  })
  const shadow = new T.MeshDepthMaterial({ side: T.DoubleSide, depthPacking: T.RGBADepthPacking })
  const time = { value: 0 }
  for (const m of [surface, shadow]) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.breeze = time
      // Use a leaf's own coordinates for tapering veins. They fade away
      // before their spacing falls below a few pixels in the distance.
      if (m === surface) {
        const varying = 'varying vec2 lamina;\n'
        shader.vertexShader =
          varying + shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n lamina=uv;')
        shader.fragmentShader =
          varying +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            `
          #include <color_fragment>
          float wing=abs(lamina.x);
          float branch=lamina.y*8.-wing*(1.25-.47*wing);
          float ribs=1.-smoothstep(.025,.073,abs(fract(branch)-.5));
          float midrib=1.-smoothstep(.014,.045,wing+.013*lamina.y);
          float detail=1.-smoothstep(.04,.54,fwidth(branch)+fwidth(wing));
          if(lamina.y>=0.)diffuseColor.rgb+=detail*(.2*ribs+.55*midrib)*vec3(.16,.20,.039);
        `
          )
      }
      shader.vertexShader =
        'uniform float breeze; attribute float flex;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        vec2 site = (modelMatrix * vec4(position,1.)).xz;
        float swell = sin(1.02 * breeze + dot(site,vec2(.76, .32)));
        float ripple = sin(breeze*2.8+site.y*3.6+site.x);
        transformed.xz += flex * vec2(.83*swell+.2*ripple,.39*swell-.13*ripple);
      `
        )
    }
  }
  k.ticks.push((t) => {
    time.value = t
  })
  k.cleanup.push(() => {
    shadow.dispose()
    finishes.delete(k)
  })
  const pair = { surface, shadow }
  finishes.set(k, pair)
  return pair
}

/** One indexed draw per bed. Curves are grown in plant-height units before
 * scaling into metres. Each bed gets its own seed so moving a planter doesn't
 * reshuffle the landscape, even when it sits between two scatter calls. */
export function plantBed(
  k: Kit,
  plant: Plant,
  at: V,
  width: number,
  depth: number,
  height: number,
  seed: number
): void {
  const [dark, light, spacing, limit] = habit[plant]
  const shade = new T.Color(dark),
    sun = new T.Color(light)
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const green = (age: number) =>
    shade
      .clone()
      .lerp(sun, age)
      .multiplyScalar(0.76 + 0.42 * random())
  const points: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    flex: number[] = [],
    indices: number[] = []
  const sway = height * (plant === 'grass' || plant === 'reed' ? 0.067 : plant === 'lettuce' ? 0.008 : 0.034)
  const node = (p: V, c: T.Color, light: number, edge = 0, u = -1) => {
    uv.push(edge, u)
    points.push(p[0] * height, p[1] * height, p[2] * height)
    const ambient = light * (0.57 + 0.53 * Math.min(1, p[1] * 1.8))
    colors.push(c.r * ambient, c.g * ambient, c.b * ambient)
    flex.push(sway * Math.max(0, p[1]) ** 1.7)
    return flex.length - 1
  }
  const offset = ([x, y, z]: V, a: number, d: number, h: number): V => [x + Math.cos(a) * d, y + h, z + Math.sin(a) * d]
  const arc = (start: V, a: number, d: number, h: number, rise: number, t: number) =>
    offset(start, a, t * d, t * h + rise * 4 * t * (1 - t))
  // Tapered three-sided shafts double as the central ribs of pinnate fronds.
  const stalk = (from: V, to: V, r: number, c: T.Color) => {
    const first = flex.length
    for (let i = 0; i < 3; i++) {
      node(offset(from, (i * tau) / 3, r, 0), c, 0.78)
      node(offset(to, (i * tau) / 3, r * 0.72, 0), c, 1)
      const l = first + i * 2,
        n = first + ((i + 1) % 3) * 2
      indices.push(l, l + 1, n, n, l + 1, n + 1)
    }
  }
  // Closed spindle for seed heads, pollen discs and flower buds.
  const bud = (p: V, r: number, h: number, c: T.Color, facets = 5) => {
    const base = node(offset(p, 0, 0, -h), c, 0.5)
    const peak = node(offset(p, 0, 0, h), c, 1.36)
    for (let i = 0; i < facets; i++) {
      const edge = node(offset(p, (i * tau) / facets, r, 0), c, 0.8 + 0.33 * random())
      const next = base + 2 + ((i + 1) % facets)
      indices.push(base, edge, next, peak, next, edge)
    }
  }
  // Side veins, an offset keel and rolled margins give each blade two
  // different angles to the sun. The two outside edges age independently.
  type Shape = 'blade' | 'petal' | 'leaf' | 'curly' | 'lobed'
  const leaf = (
    p: V,
    a: number,
    run: number,
    rise: number,
    bow: number,
    breadth: number,
    c: T.Color,
    shape: Shape = 'blade'
  ) => {
    const steps = shape === 'curly' || shape === 'leaf' || shape === 'lobed' ? 7 : shape === 'blade' ? 3 : 4
    const flat = shape === 'blade' || (shape === 'petal' && breadth < 0.07)
    const stride = flat ? 2 : 3
    const tilt = random() - 0.5
    for (let i = 0; i <= steps; i++) {
      const u = i / steps
      const size =
        shape === 'blade'
          ? 1 - 0.975 * u * u
          : shape === 'lobed'
            ? [0.11, 0.78, 1, 0.5, 0.73, 0.42, 0.26, 0.009][i]
            : shape === 'petal'
              ? [0.08, 0.47, 0.9, 1, 0.52][i]
              : 0.025 + Math.sin(Math.PI * u) ** 0.68
      const line = arc(p, a, run, rise, bow, u)
      const l = flex.length
      for (let j = 0; j < stride; j++) {
        const side = (j * 2) / (stride - 1) - 1
        const rib = side === 0
        const ripple = shape === 'curly' && !rib ? 0.32 * Math.sin(i * 2.7 + side) : 0
        const w = breadth * size
        const point = offset(
          line,
          a + Math.PI / 2,
          w * side * (1 + ripple),
          w * (side * tilt + ripple + (rib ? (shape === 'petal' ? -0.17 : 0.23) : 0))
        )
        node(
          point,
          c,
          (0.64 + u * 0.48) * (rib ? 1.3 : j ? 0.86 : 1),
          side,
          shape === 'blade' || shape === 'petal' ? -1 : u
        )
        if (i && j) {
          const v = l + j
          indices.push(v - stride - 1, v - 1, v, v - stride - 1, v, v - stride)
        }
      }
    }
  }
  const rows = Math.max(1, Math.round(Math.sqrt((limit * depth) / width)))
  const pitch = height * spacing
  const nz = Math.min(limit, rows, Math.max(1, Math.round(depth / pitch)))
  const nx = Math.min(Math.floor(limit / nz), Math.max(1, Math.round(width / pitch)))
  const randomAngle = random() * tau
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = (i + 0.5 + (random() - 0.5) * 0.51) / nx - 0.5,
        z = (j + 0.5 + (random() - 0.5) * 0.51) / nz - 0.5
      const foot: V = [(x * width) / height, -0.007, (z * depth) / height]
      const h = 0.68 + random() * 0.31
      const a = randomAngle + random() * tau
      const lean = 0.04 + random() * 0.215
      const axis = (t: number) => offset(foot, a, t * lean, t * h)
      if (plant === 'grass' || plant === 'reed') {
        const tall = plant === 'reed'
        for (let b = 0; b < (tall ? 7 : 13); b++) {
          const f = random()
          leaf(
            foot,
            a + 2.4 * b,
            0.09 + f * 0.29,
            h * (0.89 - 0.54 * f),
            0.075 + 0.15 * random(),
            tall ? 0.022 : 0.014,
            green(0.3 + random() * 0.64)
          )
        }
        if (random() < 0.64) {
          stalk(foot, axis(1), 0.006, green(0.67))
          if (tall) {
            const husk = new T.Color(0x774425)
            stalk(axis(0.78), axis(0.975), 0.027, husk)
            bud(axis(0.975), 0.019, 0.026, husk)
          } else {
            const wheat = new T.Color(0xd8ba72)
            for (let n = 0; n < 8; n++) leaf(axis(0.73 + 0.032 * n), a + 2.4 * n, 0.044, 0.048, 0.022, 0.012, wheat)
          }
        }
      } else if (plant === 'fern') {
        for (let frond = 0; frond < 7; frond++) {
          const angle = a + 2.4 * frond
          const reach = 0.33 + 0.38 * random()
          const spine = (u: number) => arc(foot, angle, reach, h * (1.19 - reach), reach * 0.55, u)
          const leaflets = 9
          let from = foot
          for (let n = 0; n < leaflets; n++) {
            const t = 0.15 + (0.85 * n) / (leaflets - 1),
              to = spine(t)
            stalk(from, to, 0.012 - 0.008 * t, green(0.65))
            for (const side of [-1, 1]) {
              const len = 0.025 + 0.156 * Math.sin(t * Math.PI) ** 0.83
              leaf(
                to,
                angle + side * (1.14 - t * 0.5),
                len,
                0.088 * (1 - t),
                0.025,
                0.034 * (1.29 - t),
                green(0.14 + 0.6 * t)
              )
            }
            from = to
          }
        }
      } else if (plant === 'lettuce') {
        for (let b = 0; b < 18; b++) {
          const t = b / 18
          leaf(
            foot,
            a + b * 2.4,
            0.65 - 0.54 * t,
            h * (0.23 + 0.67 * t),
            0.18,
            0.23 - 0.13 * t,
            green(0.24 + 0.65 * t),
            'curly'
          )
        }
      } else if (plant === 'basil' || plant === 'ivy') {
        const ivy = plant === 'ivy'
        const base = ivy ? 0.2 : 0.16
        stalk(foot, axis(base + 4 * 0.18), 0.014, green(0.44))
        for (let n = 0; n < 5; n++) {
          const t = base + 0.18 * n
          const angle = a + n * (ivy ? 2.4 : Math.PI * 0.5)
          const run = (ivy ? 0.42 : 0.32) * (1.29 - 0.7 * t)
          for (const side of [0, Math.PI]) {
            leaf(
              axis(t),
              angle + side,
              run,
              0.12 * t - 0.064,
              0.075,
              run * (ivy ? 0.68 : 0.48),
              green(0.11 + 0.62 * t),
              ivy ? 'lobed' : 'leaf'
            )
          }
        }
      } else {
        const spike = plant === 'lavender' || plant === 'lupine'
        const lupine = plant === 'lupine'
        stalk(foot, axis(1), 0.009, green(0.52))
        for (let b = 0; b < (spike ? 11 : 7); b++) {
          const t = 0.06 + b * (spike ? 0.037 : 0.072)
          const angle = a + 2.4 * b
          if (lupine && b % 3 === 0) {
            const joint = offset(axis(t), angle, 0.14, 0.06)
            stalk(axis(t), joint, 0.005, green(0.41))
            for (let p = 0; p < 7; p++) leaf(joint, angle + (p * tau) / 7, 0.111, 0.037, 0.016, 0.018, green(0.22 + t))
          } else
            leaf(
              axis(t),
              angle,
              0.11 + 0.085 * random(),
              0.05 + 0.06 * random(),
              0.067,
              spike ? 0.018 : 0.034,
              green(0.28 + t)
            )
        }
        if (spike) {
          const violet = new T.Color(lupine ? (random() < 0.5 ? 0x6247b4 : 0x385aaf) : 0x8f60c4)
          const tip = new T.Color(lupine ? 0xffcbe4 : 0xdebffa)
          for (let n = 0; n < 16; n++) {
            const t = n / 16
            const r = (lupine ? 0.041 : 0.023) * (1 - 0.55 * t)
            bud(
              offset(axis(1 - (1 - t) * (lupine ? 0.47 : 0.29)), a + n * 2.4, r * 0.87, 0),
              r,
              0.036,
              violet.clone().lerp(tip, t * t * 0.77),
              4
            )
          }
        } else {
          const red = plant === 'poppy',
            petals = red ? 5 : 13
          const bloom = axis(1)
          const pigment = new T.Color(red ? (random() < 0.5 ? 0xf34027 : 0xcf2024) : 0xfff7de)
          for (let n = 0; n < petals; n++) {
            const angle = a + (n * tau) / petals
            const tip = red
              ? 0.043 + 0.037 * random() + Math.sin(angle) * 0.035
              : 0.014 * Math.sin(n) + 0.035 * Math.cos(angle + a)
            leaf(bloom, angle, red ? 0.119 : 0.105, tip, red ? -0.018 : 0.018, red ? 0.087 : 0.019, pigment, 'petal')
          }
          bud(bloom, red ? 0.041 : 0.031, 0.028, new T.Color(red ? 0x32162a : 0xffb622), 9)
        }
      }
    }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('flex', new T.Float32BufferAttribute(flex, 1))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  geometry.boundingSphere!.radius += sway * 1.5
  const { surface, shadow } = foliage(k)
  const mesh = k.add(new T.Mesh(geometry, surface), at)
  mesh.name = 'Planting · ' + plant
  mesh.raycast = () => {}
  mesh.customDepthMaterial = shadow
  mesh.castShadow = mesh.receiveShadow = true
}

// Irregular low growth under the main stems, all batched into one draw.
// The caller samples the terrain at each tuft instead of using flat patches.
export function undergrowth(k: Kit, tufts: V[], seed: number) {
  if (!tufts.length) return
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const points: number[] = [],
    indices: number[] = [],
    colors: number[] = [],
    flex: number[] = [],
    uv: number[] = []
  for (const [x, y, z] of tufts) {
    const color = new T.Color('#466322').lerp(new T.Color('#c5bc57'), random() ** 2)
    const size = 0.057 + 0.2 * random()
    for (let j = 0; j < 5; j++) {
      const a = j * 2.4 + random(),
        dx = Math.cos(a),
        dz = Math.sin(a)
      const reach = size * (0.27 + random() * 0.67),
        height = (1.21 - 0.6 * random()) * size
      const first = flex.length
      for (const t of [0, 0.6, 1]) {
        const d = 0.025 + reach * t * t
        const shade = 0.32 + 0.86 * t
        for (const w of t === 1 ? [0] : [-0.011, 0.011]) {
          points.push(x + dx * d - dz * w, y + height * t - 0.012, z + dz * d + dx * w)
          colors.push(color.r * shade, color.g * shade, color.b * shade)
          flex.push(height * 0.13 * t * t)
          uv.push(0, -1)
        }
      }
      for (const i of [0, 1, 2, 1, 3, 2, 2, 3, 4]) indices.push(first + i)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('flex', new T.Float32BufferAttribute(flex, 1))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mesh = k.add(new T.Mesh(geometry, foliage(k).surface), [0, 0, 0])
  mesh.receiveShadow = true
  mesh.raycast = () => {}
  mesh.name = 'Understory'
}

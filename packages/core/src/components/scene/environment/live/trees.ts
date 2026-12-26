import * as T from 'three'
import { type Kit, type V, tau, up } from '../dioramas/kit'

export type TreeSite = {
  at: V
  height: number
  kind: 'birch' | 'willow' | 'apple' | 'pine' | 'oak'
  color: string
  seed: number
}

type Spray = 'broadleaf' | 'catkin' | 'needle'
type Batch = { matrix: T.Matrix4; color: T.Color }[]

function sequence(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Cutouts of small twigs, never whole crowns. Their root is bottom centre.
// Draw directly into a mask so the same geometry also works offscreen and in tests.
function sprig(style: Spray) {
  const side = 256
  const data = new Uint8Array(side * side * 4)
  const random = sequence(281)
  const willow = style === 'catkin'
  const pine = style === 'needle'
  // The transparent margin retains leaf colour across the smaller mip levels.
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 155
  function mark(x: number, y: number, a: number, length: number, r: number, tone: number) {
    const dx = Math.sin(a),
      dy = Math.cos(a)
    const w = Math.abs(dx) * length + r,
      h = Math.abs(dy) * length + r
    for (let j = Math.max(0, Math.floor(y - h)); j <= Math.min(255, y + h); j++) {
      for (let i = Math.max(0, Math.floor(x - w)); i <= Math.min(255, x + w); i++) {
        const u = ((i - x) * dx + (j - y) * dy) / length
        const v = ((i - x) * dy - (j - y) * dx) / r
        if (u * u + v * v > 1) continue
        const c = tone * (v > 0 ? 0.9 : 1)
        const offset = (j * side + i) * 4
        data[offset] = c
        data[offset + 1] = c
        data[offset + 2] = c * 0.88
        data[offset + 3] = 255
      }
    }
  }
  for (let limb = 0; limb < 20; limb++) {
    const sideward = limb % 2 ? -1 : 1
    const base = limb * 8
    let x = 128,
      y = base
    const tilt = sideward * (0.38 + random() * 0.82)
    const length = Math.min((228 - base) / Math.cos(tilt), 106 / Math.abs(Math.sin(tilt))) * (0.55 + 0.48 * random())
    mark(128, base / 2, 0, base / 2 + 1, 2.4 - limb * 0.081, 62)
    for (let i = 0; i < 19; i++) {
      const a = tilt * (willow ? 1.4 - i * 0.069 : 1 - i * 0.017) + 0.13 * (random() - 0.5)
      const step = length / 19
      mark(x + 0.5 * step * Math.sin(a), y + 0.5 * step * Math.cos(a), a, 0.65 * step, 1.4 - i * 0.044, 72)
      x += Math.sin(a) * step
      y += Math.cos(a) * step
      for (const sign of [-1, 1]) {
        const direction = a + sign * (0.39 + random() * 0.98)
        const span = (pine ? 11 : willow ? 14 : 9) * (0.5 + 0.7 * random())
        mark(
          x + Math.sin(direction) * span * 0.72,
          y + Math.cos(direction) * span * 0.72,
          direction,
          span,
          pine ? 1.5 : willow ? 2.1 : 4.4,
          86 + random() * 93 + i * 3.8
        )
      }
    }
  }
  const texture = new T.DataTexture(data, side, side)
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

const radial = (a: number, r: number, y: number) => new T.Vector3(Math.sin(a) * r, y, Math.cos(a) * r)

// Use one batch per leaf habit and one for all the woody growth. Each tree has
// an independent random stream, so editing the planting plan never regrows its neighbours.
export function trees(k: Kit, sites: TreeSite[]) {
  if (!sites.length) return
  const wood: Batch = [],
    fruit: Batch = []
  const crowns: Record<Spray, Batch> = { broadleaf: [], needle: [], catkin: [] }
  const pose = new T.Object3D()
  const write = (batch: Batch, color: T.Color) => {
    pose.updateMatrix()
    batch.push({ matrix: pose.matrix.clone(), color })
  }
  for (const { at, height, kind, color, seed } of sites) {
    const pivot = new T.Vector3(...at)
    const pine = kind === 'pine',
      birch = kind === 'birch',
      willow = kind === 'willow',
      apple = kind === 'apple'
    const random = sequence(seed)
    const green = new T.Color(color)
    const bark = new T.Color(birch ? '#c9beaa' : pine ? '#643b2c' : apple ? '#563a32' : '#564537')
    const spread = (pine ? 0.23 : birch ? 0.22 : apple ? 0.42 : 0.35) * (0.9 + 0.2 * random())
    const radius = pine ? 0.012 : birch ? 0.013 : apple ? 0.036 : 0.028
    // Work in units of tree height until writing each instance.
    function limb(a: T.Vector3, b: T.Vector3, r: number) {
      pose.position.lerpVectors(a, b, 0.5).multiplyScalar(height).add(pivot)
      const line = b.clone().sub(a)
      pose.scale.set(r, line.length() + r * 0.76, r).multiplyScalar(height)
      pose.quaternion.setFromUnitVectors(up, line.normalize())
      write(wood, bark.clone().multiplyScalar(0.67 + 0.5 * random()))
    }
    function spray(style: Spray, base: T.Vector3, dir: T.Vector3, width: number, twist: number) {
      pose.position.copy(base).multiplyScalar(height).add(pivot)
      pose.scale.set(width, dir.length(), width).multiplyScalar(height)
      pose.quaternion.setFromUnitVectors(up, dir.normalize())
      pose.rotateY(twist)
      const light = 0.55 + base.y * 0.65 + 0.36 * random()
      write(
        crowns[style],
        green
          .clone()
          .offsetHSL((random() - 0.5) * 0.048, 0, 0)
          .multiplyScalar(light)
      )
    }
    // Slightly curved central leaders and spreading buttress roots.
    const bearing = random() * tau
    const lean = (random() - 0.5) * (pine ? 0.035 : 0.16)
    const trunk = [new T.Vector3(0, -0.04, 0)]
    const top = pine ? 0.99 : willow ? 0.77 : apple ? 0.79 : 0.89
    for (let j = 1; j <= 9; j++) {
      const h = (top * j) / 9
      const b = radial(bearing, h * lean, h).add(radial(random() * tau, random() * radius * (apple ? 1.2 : 0.69), 0))
      limb(trunk[j - 1], b, radius * (1.05 - j * 0.092) * (j === 1 ? 1.45 : 1))
      trunk.push(b)
    }
    for (let j = 0; j < 6; j++)
      limb(
        trunk[1].clone().multiplyScalar(0.73),
        radial(j * 1.047, radius * (1.6 + random() * 1.3), -0.013),
        radius * 0.68
      )
    const count = pine ? 45 : birch ? 20 : 23
    for (let i = 0; i < count; i++) {
      const u = i / count
      const layer = 1.75 + u * 6.96 + (random() - 0.5) * 0.56
      const base = trunk[Math.floor(layer)].clone().lerp(trunk[Math.ceil(layer)], layer % 1)
      const reach = spread * (pine ? 1 - u * 0.93 : Math.sqrt(1 - u * u)) * (0.58 + 0.45 * random())
      const a = bearing + i * 2.4 + random() * 0.53
      const lift = pine ? -0.041 * random() : (0.32 - 0.23 * u) * (0.5 + 0.58 * random())
      const knee = base.clone().add(radial(a + (random() - 0.5) * 0.94, reach * 0.47, lift * (0.22 + 0.44 * random())))
      const tip = base.clone().add(radial(a, reach, lift))
      limb(base, knee, radius * (pine ? 0.22 : 0.48) * (1 - 0.59 * u))
      limb(knee, tip, radius * (pine ? 0.15 : 0.28) * (1 - 0.55 * u))
      if (pine) {
        for (const side of [-1, 1]) {
          spray(
            'needle',
            knee,
            radial(a + side * 0.41, reach * 0.72, 0.028 + random() * 0.041),
            reach * 0.96,
            side * 0.41
          )
          spray('needle', base, radial(a, reach * 0.8, 0.065), reach * 0.98, side * 1.2)
        }
        continue
      }
      const size = (birch ? 0.16 : apple ? 0.25 : 0.21) * (0.76 + 0.4 * random())
      for (const side of [-1, 1]) {
        const fork = knee.clone().add(radial(a + side * 0.74, reach * 0.43, lift * 0.59))
        limb(knee, fork, radius * 0.14)
        for (const start of [fork, tip]) {
          const ri = a + side * random() * 1.25
          const length = Math.max(0.06, Math.min(1.04 - start.y, size * (0.54 + random() * 0.54)))
          spray('broadleaf', start, radial(ri, size * 0.43, length), size * 1.18, random() * tau)
          if (willow || birch) {
            spray(
              'catkin',
              start,
              radial(
                ri,
                size * (willow ? 0.58 : 0.36),
                willow ? -Math.min(start.y - 0.04, 0.19 + 0.32 * random()) : -0.095
              ),
              size * (willow ? 0.43 : 0.7),
              random() * tau
            )
          } else {
            spray('broadleaf', start, radial(ri, size * 0.7, (random() - 0.6) * size * 0.82), size, random() * tau)
          }
        }
        if (apple) {
          pose.position.copy(fork).multiplyScalar(height).add(pivot)
          pose.position.y -= 0.047
          pose.scale.set(0.048, 0.044, 0.047)
          write(fruit, new T.Color(random() < 0.5 ? '#d74822' : '#f2b32e'))
        }
      }
    }
  }

  function draw(name: string, geometry: T.BufferGeometry, batch: Batch, material: T.Material) {
    const mesh = new T.InstancedMesh(geometry, material, batch.length)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    batch.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color)
    })
    // Trunks are inside reserved beds or off the walking surface. Keep the camera clear of leaf card hits.
    mesh.raycast = () => {}
    k.add(mesh, [0, 0, 0])
  }
  draw('Tree limbs', new T.CylinderGeometry(0.63, 1, 1, 7, 1, true), wood, new T.MeshLambertMaterial())
  if (fruit.length)
    draw('Orchard apples', new T.IcosahedronGeometry(1), fruit, new T.MeshStandardMaterial({ roughness: 0.52 }))
  const clock = { value: 0 }
  k.ticks.push((t) => {
    clock.value = t
  })
  for (const habit of Object.keys(crowns) as Spray[]) {
    if (!crowns[habit].length) continue
    const map = sprig(habit)
    k.cleanup.push(() => map.dispose())
    const mat = new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: 0.32 })
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.windClock = clock
      shader.vertexShader =
        'uniform float windClock;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        float phase = dot(instanceMatrix[3].xz,vec2(.63,.29));
        transformed.x += position.y*position.y*(.037*sin(phase+windClock*1.6)+.019*sin(phase*2.6+windClock*3.1));
      `
        )
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=.095*diffuseColor.rgb;
      `
      )
    }
    const plane = new T.PlaneGeometry(1, 1, 2, 2).translate(0, 0.5, 0)
    const p = plane.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.14 * p.getY(i) ** 2 - 0.37 * p.getX(i) ** 2)
    plane.computeVertexNormals()
    draw('Foliage ' + habit, plane, crowns[habit], mat)
  }
}

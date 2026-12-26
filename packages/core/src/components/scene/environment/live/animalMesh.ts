import * as T from 'three'
import { tau, type V } from '../dioramas/kit'

// Small animals face +Z. Rings describe the cross-section along the spine,
// with independent widths and depths and a lighter ventral surface.
export class AnimalMesh {
  private xyz: number[] = []
  private rgb: number[] = []
  private faces: number[] = []

  private point([x, y, z]: V, color: number, light = 1) {
    this.xyz.push(x, y, z)
    const c = new T.Color(color).multiplyScalar(light)
    this.rgb.push(c.r, c.g, c.b)
    return this.xyz.length / 3 - 1
  }

  profile(origin: V, rings: [z: number, width: number, height: number, color: number][], sides = 10) {
    const [x, y, z] = origin
    for (let j = 0; j < rings.length; j++) {
      const [d, w, h, pigment] = rings[j]
      const start = this.xyz.length / 3
      for (let i = 0; i < sides; i++) {
        const a = (i * tau) / sides
        const ix = this.point([x + w * Math.cos(a), y + h * Math.sin(a), z + d], pigment, 1 - 0.33 * Math.sin(a))
        const next = start + ((i + 1) % sides)
        if (j > 0) this.faces.push(ix - sides, next - sides, ix, ix, next - sides, next)
      }
    }
  }

  spot(p: V, r: number, c: number) {
    const center = this.point(p, c)
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8
      const j = this.point([p[0] + Math.cos(a) * r, p[1], p[2] + Math.sin(a) * r], c)
      this.faces.push(center, j, center + 1 + ((i + 1) % 8))
    }
  }

  // A folded or curved membrane. Each radial segment receives a thin
  // contrasting vein, a field of pigment and a differently coloured edge.
  fan(root: V, rim: V[], ink: number, field: number, border: number) {
    const mix = (a: V, b: V, t: number): V => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ]
    const center = this.point(root, ink)
    for (let i = 0; i < rim.length - 1; i++) {
      const a = rim[i],
        b = rim[i + 1]
      const start = this.xyz.length / 3
      for (const q of [a, mix(a, b, 0.09), mix(a, b, 0.94), b]) {
        const edge = q === a || q === b
        this.point(mix(root, q, 0.29), edge ? ink : field, 0.61)
        this.point(mix(root, q, 0.82), edge ? ink : field, 1.13)
        this.point(mix(root, q, 0.91), border)
        this.point(q, border, 0.66)
      }
      for (let j = start; j < start + 12; j += 4) {
        this.faces.push(center, j, j + 4)
        for (let p = j; p < j + 3; p++) this.faces.push(p, p + 1, p + 4, p + 4, p + 1, p + 5)
      }
    }
  }
  instances(group: T.Group, name: string, n: number, shine = 0) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    geo.setIndex(this.faces)
    geo.computeVertexNormals()
    const material = new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.69 - shine,
      emissive: 0xffffff,
      emissiveIntensity: 0.075 + shine
    })
    // Tint the low ambient contribution using the same pigments as the lit surface.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance *= vColor.rgb;'
      )
    }
    const mesh = new T.InstancedMesh(geo, material, n)
    mesh.name = name
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.raycast = () => {}
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  }
}

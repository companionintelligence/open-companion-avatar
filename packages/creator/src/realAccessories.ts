import {
  type Bone,
  type BufferGeometry,
  CatmullRomCurve3,
  Color,
  ExtrudeGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Recipe } from './types'

// Each item is built around the morphed hm08 landmarks in world space. The final
// rigid attachment preserves the local shape when the head is posed or exported.
export function realAccessories(head: Bone, points: Float32Array, r: Recipe): void {
  const earrings = r.earrings && r.earrings !== 'none'
  if (!earrings && !r.noseRing && !r.glasses) return
  const at = (index: number) => new Vector3().fromArray(points, 3 * index)
  const mm = at(6784).distanceTo(at(0)) / 65
  const metal: BufferGeometry[] = []
  const gems: BufferGeometry[] = []
  const acetate: BufferGeometry[] = []
  const lenses: BufferGeometry[] = []
  function wire(path: Vector3[], radius: number) {
    return new TubeGeometry(new CatmullRomCurve3(path), path.length * 4, mm * radius, 8)
  }
  function bead(p: Vector3, radius: number, height = radius, depth = radius) {
    return new SphereGeometry(1, 16, 12)
      .scale(radius * mm, height * mm, depth * mm)
      .translate(p.x, p.y, p.z)
  }
  if (r.noseRing) {
    const septum = at(312)
    const radius = 4.65 * mm
    metal.push(
      new TorusGeometry(radius, mm * 0.66, 10, 40).translate(
        septum.x,
        septum.y - radius * 0.48,
        septum.z,
      ),
    )
  }

  for (const sign of [-1, 1]) {
    if (earrings) {
      // The lobe stud anchors the drop, or the hoop passes directly through it.
      const lobe = at(sign === 1 ? 12041 : 5442)
      const pin = (dx: number, dy: number, dz: number) =>
        lobe.clone().add(new Vector3(sign * dx, dy, dz).multiplyScalar(mm))
      if (r.earrings === 'hoops') {
        const pivot = pin(1.7, -13, 1.2)
        metal.push(bead(pin(0.6, 0, 0.8), 1.75))
        metal.push(
          new TorusGeometry(13 * mm, 1.12 * mm, 9, 48)
            .rotateY(sign * 1.01)
            .rotateZ(sign * 0.12)
            .translate(pivot.x, pivot.y, pivot.z),
        )
      } else {
        const stud = pin(1, 0, 1.7)
        const center = pin(2.8, -15, 3)
        metal.push(bead(stud, 2.45), wire([stud, pin(2, -4, 2.8), pin(2.8, -11, 3)], 0.58))
        if (r.earrings === 'stars') {
          const star = new Shape()
          for (let i = 0; i < 10; i++) {
            const a = (i * Math.PI) / 5
            const radius = mm * (i % 2 ? 3.2 : 7.4)
            const x = radius * Math.sin(a),
              y = radius * Math.cos(a)
            if (i === 0) star.moveTo(x, y)
            else star.lineTo(x, y)
          }
          star.closePath()
          gems.push(
            new ExtrudeGeometry(star, {
              depth: mm,
              bevelThickness: mm * 0.42,
              bevelSize: mm * 0.35,
              bevelSegments: 2,
            })
              .rotateY(sign * 0.42)
              .translate(center.x, center.y, center.z),
          )
        } else {
          metal.push(bead(pin(2.8, -10, 3), 2.6, 1.8, 2.6))
          gems.push(bead(center, 4.2, 6.8, 4.2))
        }
      }
    }
    if (r.glasses) {
      const eye = at(sign === 1 ? 6784 : 0)
      const bridge = at(132)
      const ear = at(sign === 1 ? 12353 : 5756)
      const center = new Vector3(eye.x, eye.y - 7 * mm, bridge.z + 3.7 * mm)
      const frame = (dx: number, dy: number, dz = 0) =>
        center.clone().add(new Vector3(sign * dx, dy, dz - 0.125 * dx).multiplyScalar(mm))
      const rim = new TorusGeometry(mm, 0.048 * mm, 8, 60).scale(24.6, 21.1, 24.6)
      acetate.push(rim.rotateY(sign * 0.125).translate(center.x, center.y, center.z))
      lenses.push(
        new SphereGeometry(mm, 40, 20)
          .scale(24.6, 21.1, 0.85)
          .rotateY(sign * 0.125)
          .translate(center.x, center.y, center.z),
      )
      const hinge = frame(31, 6, -3)
      metal.push(wire([frame(23.6, 6), frame(28, 6), hinge], 1.44), bead(frame(27, 6, 1), 1.35))
      const temple = ear.clone().add(new Vector3(sign * 4, 3, 0).multiplyScalar(mm))
      acetate.push(
        wire(
          [
            hinge,
            frame(36, 6, -12),
            temple.clone().add(new Vector3(0, 0, 0.022)),
            temple,
            temple.clone().add(new Vector3(-sign * 0.003, -0.014, -0.022)),
          ],
          1.5,
        ),
      )
      const nose = at(sign === 1 ? 6900 : 116).add(new Vector3(sign * mm, 0, mm))
      metal.push(wire([frame(-24, 0), nose], 0.69))
      lenses.push(bead(nose, 1.7, 4.6, 2.7))
      if (sign === 1) {
        const left = frame(-24.5, 2)
        const right = left.clone().setX(-left.x)
        metal.push(wire([left, new Vector3(0, left.y + 3.6 * mm, left.z + 0.9 * mm), right], 1.26))
      }
    }
  }
  function attach(
    name: string,
    pieces: BufferGeometry[],
    options: ConstructorParameters<typeof MeshStandardMaterial>[0],
  ) {
    if (!pieces.length) return
    const geometry = mergeGeometries(pieces)!
    const material = new MeshStandardMaterial(options)
    material.name = name
    const item = new Mesh(geometry, material)
    item.name = name
    item.castShadow = !material.transparent
    head.attach(item)
  }
  attach('Jewelry', metal, {
    color: r.jewelry ?? '#e8b764',
    roughness: 0.24,
    metalness: 0.62,
  })
  attach('Charms', gems, { color: r.accent, roughness: 0.21, metalness: 0.28 })
  attach('Frames', acetate, {
    color: new Color('#241a1b').lerp(new Color(r.hairColor), 0.12),
    roughness: 0.29,
  })
  attach('Glass', lenses, {
    color: '#c6e7f6',
    roughness: 0.09,
    transparent: true,
    opacity: 0.071,
    depthWrite: false,
  })
}

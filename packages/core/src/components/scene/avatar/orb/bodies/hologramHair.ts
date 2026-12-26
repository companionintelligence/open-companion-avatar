import * as THREE from 'three'

/**
 * Inertial follow-through from head turns. The two ends of the cut have
 * different lengths, so they lag and settle at different rates. Integrate in
 * small steps even when a headset misses a frame, then clamp to neck clearance.
 */
export class HologramHair {
  private previous: number | null = null
  private previousPitch = 0
  private nodVelocity = 0
  nod = 0
  private readonly velocity = new THREE.Vector2()
  readonly lag = new THREE.Vector2()

  step(yaw: number, roll: number, dt: number, pitch = 0): THREE.Vector2 {
    const turn = yaw - 1.4 * roll
    if (this.previous === null || dt > 0.2) {
      this.previous = turn
      this.previousPitch = pitch
      this.nod = this.nodVelocity = 0
      this.velocity.set(0, 0)
      this.lag.set(0, 0)
      return this.lag
    }
    if (dt <= 0) return this.lag

    const steps = Math.ceil(dt * 120)
    const h = dt / steps
    const lead = (this.previous - turn) * 0.11 / steps
    const nodLead = (this.previousPitch - pitch) * 0.12 / steps
    this.previousPitch = pitch
    this.previous = turn
    for (let i = 0; i < steps; i++) {
      // Moving the chin transfers momentum front-to-back independently of yaw.
      this.nod += nodLead
      this.nodVelocity -= h * (104 * this.nod + 14 * this.nodVelocity)
      this.nod = THREE.MathUtils.clamp(this.nod + h * this.nodVelocity, -0.013, 0.013)
      this.lag.x += lead
      this.lag.y += lead
      this.velocity.x += h * (-152 * this.lag.x - 15 * this.velocity.x)
      this.velocity.y += h * (-79 * this.lag.y - 10 * this.velocity.y)
      this.lag.addScaledVector(this.velocity, h).clampScalar(-0.022, 0.022)
    }
    return this.lag
  }
}

/** Two vertices per station. Both edges and the glints are driven by the same guide texture. */
export function hairRibbons(strands: number, nodes: number, subdivisions: number): THREE.BufferGeometry {
  const stations = (nodes - 1) * subdivisions + 1
  const vertices = strands * stations * 2
  const coords = new Float32Array(vertices * 3)
  const Index = vertices > 65535 ? Uint32Array : Uint16Array
  const indices = new Index(strands * (stations - 1) * 6)
  let at = 0
  for (let s = 0; s < strands; s++) {
    for (let j = 0; j < stations; j++) {
      const v = 2 * (s * stations + j)
      const t = j / (stations - 1)
      coords.set([s, t, -1, s, t, 1], 3 * v)
      if (j === 0) continue
      indices.set([v - 2, v - 1, v, v, v - 1, v + 1], at)
      at += 6
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(coords, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  return geometry
}

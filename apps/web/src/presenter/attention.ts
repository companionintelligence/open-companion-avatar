import type { Phase } from './session'
import type { ActorName } from './turn'

const profiles = {
  john: { rate: 1.31, tilt: -0.024, nod: 0.052, delay: 0.56 },
  jane: { rate: 1.44, tilt: 0.035, nod: 0.068, delay: 0.46 },
  jack: { rate: 1.25, tilt: 0.017, nod: 0.044, delay: 0.68 },
  sasha: { rate: 1.36, tilt: -0.031, nod: 0.06, delay: 0.52 },
}
const damp = (a: number, b: number, dt: number, hz: number) => a + (b - a) * (1 - Math.exp(-dt * hz))
const bell = (s: number, width: number) => Math.exp(-(s * s) / (2 * width * width))

// Track the visitor near the camera. The eyes make a brief diversion while
// considering the question. The head follows later and through a smaller arc.
export class Attention {
  private phase: Phase = 'Connecting'
  private age = 0
  private clock = 0
  private look = 0
  private lean = 0
  private pitch = 0
  private readonly profile
  private pause = 0
  private pulse = -1
  private voiced = 0
  private cooldown = 0
  constructor(actor: ActorName) {
    this.profile = profiles[actor]
  }
  step(phase: Phase, delta: number, level: number, reduced: boolean) {
    const dt = Math.min(0.08, Math.max(0, delta))
    const p = this.profile
    if (phase !== this.phase) {
      this.phase = phase
      this.voiced = this.age = this.pause = 0
      this.pulse = -1
    }
    this.clock += dt
    this.age += dt
    this.cooldown -= dt
    const listening = phase === 'Listening'
    const speaking = phase === 'Speaking'
    const thinking = phase === 'Thinking'
    const direction = Math.sign(p.tilt)
    if (listening) {
      if (level > 0.025) {
        this.pause = 0
        this.voiced += dt
      } else {
        this.pause += dt
        if (this.age > 1.5 && this.cooldown <= 0 && this.pause > 0.15 && this.voiced > 0.48) {
          this.pulse = this.age + 0.11
          this.voiced = 0
          this.cooldown = 2.75
        }
      }
    }
    const lookAway = thinking ? direction * bell(this.age - 0.37, 0.19) : 0
    this.look = damp(this.look, lookAway, dt, 19)
    this.lean = damp(this.lean, listening ? 1 : thinking ? 0.43 : 0, dt, 4)
    const nod = listening
      ? p.nod * (bell(this.age - p.delay, 0.112) + 0.73 * bell(this.age - this.pulse, 0.12))
      : 0
    this.pitch = damp(this.pitch, nod + (thinking ? 0.029 : 0), dt, 15)
    const t = this.clock
    const wave = Math.sin(p.rate * t + 0.23 * Math.sin(t * 0.44))
    const weight = reduced ? 0 : 1
    return {
      focusX: weight * this.look * 0.29,
      focusY: weight * Math.abs(this.look) * 0.12,
      pitch: 0.018 + weight * (this.pitch + 0.006 * wave + (speaking ? 0.017 * Math.sin(t * 4.5) : 0)),
      yaw: weight * (lookAway * 0.051 + 0.012 * Math.sin(t * 0.73)),
      roll: weight * (this.lean * p.tilt + 0.006 * Math.sin(0.63 * t)),
      lean: weight * (this.lean * 0.035 + 0.003 * wave),
      rise: weight * (0.0023 * wave - 0.003 * this.lean),
    }
  }
}

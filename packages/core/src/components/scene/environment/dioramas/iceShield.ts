import * as T from 'three'
import { fade, fract, Kit, pulse, tau } from './kit'
import { pathThrough, trail } from './trail'
import { impactTime, stories } from './stories'

// Project a hexagonal lattice from the pole to avoid a seam down the front.
// The impact wave is measured on the actual curved surface, from the strike.
const shieldVertex = `
  varying vec3 local, viewNormal;
  void main(){
    local = position;
    viewNormal = normalMatrix * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }`

const shield = `
  varying vec3 local, viewNormal;
  uniform float energy, age;
  uniform vec3 hit;
  float hex(vec2 p) {
    vec2 cell = vec2(1., 1.73205);
    vec2 a = mod(p, cell) - .5*cell;
    vec2 b = mod(p + .5*cell, cell) - .5*cell;
    vec2 d = abs(dot(a,a) < dot(b,b) ? a : b);
    return max(d.x, dot(d, vec2(.5, .866025)));
  }
  void main() {
    vec3 n = normalize(local);
    float d = length(n - hit);
    float theta = acos(clamp(n.y,0.,1.));
    vec2 uv = 7.6 * theta * n.xz / max(.001, length(n.xz));
    float r = hex(uv);
    float edge = smoothstep(.457 - fwidth(r)*.4, .5, r);
    float crest = exp(-19.*abs(d - age * .97)) * step(0.,age);
    float heat = exp(-4.5*d) * (1. - smoothstep(.05,.88,abs(age)));
    float rim = pow(1.-abs(dot(normalize(viewNormal),vec3(0.,0.,1.))), 2.1);
    float reach = smoothstep(.0,.14,energy - .8 * (1.-n.y));
    float power = reach * smoothstep(.018,.27,n.y);
    float a = power * (.004 + .124*rim + .027*edge + .014*n.y*edge + .45*crest + heat);
    vec3 color = mix(vec3(.21,.23,.93), vec3(.02,.94,.88), n.y + rim*.48);
    color += vec3(.55,.63,.65) * crest + vec3(1.,.52,.15) * heat;
    gl_FragColor = vec4(color, a);
    #include <colorspace_fragment>
  }`

export function iceShield(k: Kit) {
  const ignition = pathThrough(stories['aurora-post'].socket, [1.91, 1.31, 1.35], [.56, .09, -3.68])
  const charge = trail(k, ignition, '#6bfeff', 0.047, 0.63)
  const chargeLight = k.halo([0, 0, 0], 1.66, '#4fffff')
  const radius = 3.38
  const strike = new T.Vector3(1.94, 2.89, 0.21).normalize()
  const hit = strike.clone().multiplyScalar(radius)
  const uniforms = { energy: { value: 0 }, age: { value: 0 }, hit: { value: strike } }
  const dome = k.add(new T.Mesh(new T.SphereGeometry(radius, 80, 42, 0, tau, 0, Math.PI / 2),
    new T.ShaderMaterial({ vertexShader: shieldVertex, fragmentShader: shield,
      uniforms, blending: T.AdditiveBlending, transparent: true, depthWrite: false })), [0, 0, 0])
  dome.name = 'Glacier shield'
  const path = pathThrough([7.86, 5.76, -3.74], [4.86, 4.4, -1.49], hit.toArray())
  const comet = k.add(new T.Group(), hit.toArray())
  const core = k.add(new T.Group(), [0, 0, 0], comet)
  k.rock([0, 0, 0], [0.142, 0.154, 0.131], '#ff7130', undefined, core)
  k.halo([0, 0, 0.12], 1.37, '#ff6925', 0.96, core)
  k.halo([0, 0, 0.16], 0.63, '#fff7b4', 1, core)
  const amber = trail(k, path, '#ff4511', 0.115, 0.57)
  const gold = trail(k, path, '#ffe38a', 0.048, 0.41)
  const glow = k.halo(hit.toArray(), 3.2, '#fff5be')
  const light = k.add(new T.PointLight('#ffc472', 0, 5.7), hit.toArray())
  k.ticks.push((_, p) => {
    const uCharge = fade(p, 0.01, 0.76)
    chargeLight.material.opacity = pulse(p, 0, 0.19, 0.79, 1.4)
    ignition.getPointAt(uCharge, chargeLight.position)
    charge(uCharge, chargeLight.material.opacity)
    const age = p - impactTime
    uniforms.age.value = age
    uniforms.energy.value = pulse(p, 2.53, 4.05, 7.14, 8.88)
    dome.visible = uniforms.energy.value > 0
    const u = T.MathUtils.clamp(1 + age / 3.45, 0, 1)
    path.getPointAt(u, comet.position)
    const brightness = pulse(age, -3.5, -2.88, 0, 0.13)
    core.scale.setScalar(brightness)
    core.rotation.set(p * 4, p * 3.7, p)
    amber(u, brightness * 0.94)
    gold(u, brightness)
    glow.material.opacity = pulse(age, -0.06, 0.04, 0.15, 0.79)
    light.intensity = glow.material.opacity * 8.4
  })
  k.particles(119, ['#fff8ae', '#ff883e', '#f98f46', '#afffff'], (m, i, _, p) => {
    const age = Math.max(0, p - impactTime - 0.08 * fract(i * 0.21))
    const angle = 2.4 * i
    const v = 0.5 + 2.32 * fract(i * 0.739)
    m.position.set(hit.x + age * (v * Math.cos(angle) + 0.69),
      hit.y + age * (1.77 + 1.29 * Math.sin(angle) - 2.96 * age),
      hit.z + age * (1.44 * Math.sin(i * 4)))
    m.rotation.set(angle, age * 7, age * 3 + i)
    m.scale.set(0.021, 0.087, 0.022).multiplyScalar(pulse(age, 0, 0.12, 0.31, 1.04 + 0.23 * Math.cos(i)))
  })
  return comet
}

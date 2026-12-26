import * as T from 'three'
import { fade, fract, Kit, pulse, tau, type V } from './kit'
import { noise } from './landscape'
import { stories } from './stories'
import { pathThrough, trail } from './trail'

// A column of advected noise expanding in the prevailing wind. Compute in
// view space to keep a soft silhouette as the visitor walks around a beacon.
const smoke = `
  uniform float time, side, energy;
  uniform vec3 tint;
  varying vec2 vUv;
  ${noise}
  void main(){
    float y = vUv.y;
    vec2 q = vec2(vUv.x - .5, y);
    vec2 p = vec2(q.x * 4., y * 5. - time * 1.55 + side * 10.);
    float billow = mist(p + .8 * mist(p * 1.14 + time * .21));
    float x = q.x - y * (side * .166 + .099 * sin(6.5*y - time*2.));
    x += (.5 - billow) * (.12 + .54*y);
    float w = .035 + y * .34 + .059 * billow;
    float density = (1. - smoothstep(.16, 1., abs(x)/w)) * smoothstep(.03, .69, billow);
    float a = .75 * density * (1.-smoothstep(.39, 1., y)) * (1.-smoothstep(energy, energy+.13, y));
    vec3 color = mix(tint, vec3(1.), .37*billow*billow + .76*(1.-smoothstep(.0,.15,y)));
    gl_FragColor = vec4(color, a * min(1., energy * 5.));
    #include <colorspace_fragment>
  }`

function beacon(k: Kit, at: V, side: number, color: string) {
  const base = k.add(new T.Group(), at)
  k.drum([0, -0.47, 0], 0.091, 0.15, 0.85, '#383c4b', 10, base)
  k.drum([0, -0.04, 0], 0.142, 0.105, 0.19, '#feecbf', 10, base)
  k.drum([0, 0.06, 0], 0.114, 0.143, 0.05, color, 10, base, true)
  const glow = k.halo([0, 0.13, 0], 1.66, color, 0, base)
  const light = k.add(new T.PointLight(color, 0, 1.94), [0, 0.19, 0], base)
  const uniforms = { time: { value: 0 }, side: { value: side }, energy: { value: 0 }, tint: { value: new T.Color(color) } }
  const plume = k.add(new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main(){
        vUv = uv;
        vec4 v = modelViewMatrix * vec4(0.,0.,0.,1.);
        v.xy += vec2(position.x * 1.81, uv.y * 2.31);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: smoke
  })), [0, 0.07, 0], base)
  plume.frustumCulled = false
  plume.name = side < 0 ? 'Port flare' : 'Starboard flare'
  const intensity = (p: number) => pulse(p, 0.78, 1.9, 6.28, 9.3)
  k.ticks.push((t, p) => {
    uniforms.time.value = t
    uniforms.energy.value = intensity(p)
    plume.visible = intensity(p) > 0
    glow.material.opacity = intensity(p) * (0.95 + 0.16 * Math.cos(17 * p + side))
    light.intensity = glow.material.opacity * 2.5
  })
  k.particles(48, [color, '#fff2ba', color], (m, i, t, p) => {
    const age = fract(i * 0.628 + t * 0.66)
    const a = i * 4 + t * 2.1
    m.position.set(age * (0.23 * Math.cos(a) + side * 0.29), 0.12 + age * 1.86, age * 0.22 * Math.sin(a))
    m.rotation.z = 0.3 * Math.sin(a)
    m.scale.set(0.017, 0.084, 0.017).multiplyScalar((1 - age) * intensity(p))
  }, base)
}

export function harbourSignal(k: Kit) {
  beacon(k, [-2.11, 0.41, -0.42], -1, '#fa261f')
  beacon(k, [2.42, 0.42, -0.53], 1, '#007cff')
  const path = pathThrough(stories.tidewatch.socket, [1.52, 2.22, 0.89], [7.2, 7.63, -16.8])
  const beam = trail(k, path, '#4bfcff', 0.045, 0.5)
  const spark = k.halo([0, 0, 0], 1.2, '#65ffff')
  const relay = k.add(new T.Group(), [7.2, 7.63, -16.8])
  k.ring([0, 0, 0], 1, 0.011, '#aaffff', undefined, relay, true)
  k.ticks.push((_, p) => {
    const u = fade(p, 0.05, 0.93)
    path.getPointAt(u, spark.position)
    spark.material.opacity = pulse(p, 0, 0.19, 1.04, 1.43)
    beam(u, spark.material.opacity)
    const r = 1.52 * fade(p, 0.74, 1.65)
    relay.scale.set(r, r, r)
    relay.rotation.z = 0.026 * Math.sin(tau * p)
    relay.visible = p > 0.74 && p < 1.65
  })
}

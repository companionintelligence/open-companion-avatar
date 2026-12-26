import * as T from 'three'
import { Kit, fade, flat, fract, polar, pulse, tau, type V } from './kit'
import { landmark } from './forge'
import { noise } from './landscape'
import { duration } from './stories'

import { scatter } from './terrain'
import { locations } from './worldAssets'

const waterMath = `
uniform float time, phase, surge;
float swell(vec2 p) {
  float ripple = length(p-vec2(.09,5.15))-phase*1.75+3.23;
  return .016*sin(p.x*4. + time*2.)*sin(4.4*p.y+time) + .038*sin(1.6*p.y+time+.35*p.x)
    + .18*surge*exp(-7.*ripple*ripple);
}
`
const waterVertex = `
varying vec2 pool;
varying vec3 ray;
${waterMath}
void main() {
  pool = position.xy;
  vec4 v = vec4(pool,swell(pool),1.);
  ray = v.xyz - (inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * v;
}`
const waterFragment = `
varying vec2 pool;
varying vec3 ray;
uniform sampler2D photo;
uniform float yaw;
${waterMath}
${noise}
float level(vec2 p) {
  return swell(p) + .034*mist(p*vec2(2.,8.)+vec2(.17,.76)*time)
    + .009*noise2(p*vec2(12.,24.)-time*.73);
}
void main() {
  float h = level(pool);
  vec3 n = normalize(vec3(h-level(pool+vec2(.024,0.)),h-level(pool+vec2(0.,.024)),.024));
  vec3 v = normalize(ray);
  vec3 r = reflect(v,n);
  vec3 sky = texture2D(photo,vec2(yaw+atan(r.x,r.y)/6.2831853,.5+asin(abs(r.z))/3.14159265)).rgb;
  float f = .12+.88*pow(1.-clamp(-dot(n,v),0.,1.),4.);
  vec3 c = mix(vec3(.002,.014,.032),sky*vec3(.035,.072,.151),f);
  c += vec3(.63,.77,1.) * pow(max(0.,dot(r,normalize(vec3(-.148,1.,.245)))),154.);
  // Broken reflection of the lantern room, cut into strips by the swell.
  vec3 light = normalize(vec3(7.2,16.8,7.6)-vec3(pool,h));
  c += vec3(1.,.63,.27)*.72*pow(max(0.,dot(r,light)),82.);
  float ring = abs(length(pool-vec2(.09,5.15))-phase*1.75+3.23);
  c += vec3(.42,.59,.77) * (1.-smoothstep(.01,.69,ring))*mist(pool*21.)*surge;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`

// Fine spray between the ballistic drops. Advect the noise upwards, then
// let the crown fragment and the last mist drift off downwind.
function spindrift(k: Kit) {
  const age = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: { age }, depthWrite: false, transparent: true,
    vertexShader: `
      varying vec2 p;
      void main() {
        p = uv;
        vec4 base = modelViewMatrix*vec4(0.,0.,0.,1.);
        base.xy += vec2(position.x*6.8,uv.y*5.41);
        gl_Position = projectionMatrix*base;
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float age;
      ${noise}
      void main(){
        float h = 4.*age*(1.-age);
        vec2 q = vec2(p.x-.5-.11*age*p.y,p.y/max(.01,h));
        float billow = mist(vec2(q.x*8.,q.y*6.-age*9.));
        float fine = mist(vec2(q.x*38.,q.y*15.-age*22.)+billow*3.);
        float width = (.27-.18*q.y) * (.88+age*.38) * (.37+billow);
        float alpha = 1.-smoothstep(.0,max(.002,width),abs(q.x));
        float plume = 0.;
        for(int i=0;i<6;i++){
          float j=float(i);
          float u=q.x-(j-2.6)*(.042+.063*q.y)+.024*(fine-.5);
          float crest = .49+.31*hash(vec2(8.,j))+.19*billow;
          float streak = mist(vec2(u*138.,q.y*4.2-age*17.+j));
          plume += (1.-smoothstep(.0,.061,abs(u)))*(1.-smoothstep(crest-.28,crest,q.y))*streak;
        }
        alpha+=plume*.87;
        alpha *= 1.-smoothstep(.45,.71+fine*.29,q.y);
        vec3 tint = mix(vec3(.09,.2,.32),vec3(.78,.91,1.),fine*billow*2.);
        gl_FragColor = vec4(tint,min(.94,alpha*h*(.47+fine)));
        #include <colorspace_fragment>
      }`
  })
  const veil = k.add(new T.Mesh(new T.PlaneGeometry(),material), [.09,-.24,-5.15])
  veil.frustumCulled = false
  k.ticks.push((_, phase) => {
    age.value = T.MathUtils.clamp((phase-1.07)/3.92,0,1)
    veil.visible = age.value > 0 && age.value < 1
  })
}

function lighthouse(k: Kit) {
  const tower = k.add(new T.Group(), [7.2, .65, -16.8])
  tower.scale.setScalar(2.24)
  const at = (y: number): V => [0, y, 0]
  const iron = '#172e41'
  const red = '#8c463a'
  const ivory = '#d5d1bb'
  k.drum(at(0.15), 0.59, 0.64, 0.36, iron, 24, tower)
  for (let i = 0; i < 5; i++) {
    const r = 0.54 - i * 0.046
    k.drum(at(0.49 + 0.4 * i), r - 0.046, r, 0.4, i % 2 ? red : ivory, 32, tower)
    k.box([0, 0.48 + 0.4 * i, r - 0.018], [0.16, 0.26, 0.062], iron, undefined, tower)
    k.box([0, 0.48 + 0.4 * i, r + 0.016], [0.089, 0.18, 0.02], '#ffd792', undefined, tower, true)
  }
  k.drum(at(2.32), 0.55, 0.35, 0.19, iron, 32, tower)
  k.drum(at(2.44), 0.59, 0.59, 0.07, ivory, 32, tower)
  k.ring(at(2.69), 0.556, 0.017, iron, flat, tower)
  for (let i = 0; i < 16; i++) {
    const a = i * tau / 16
    k.box(polar(a, 0.556, 2.56), [0.022, 0.26, 0.022], iron, undefined, tower)
    if (i % 2 === 0) k.box(polar(a, 0.31, 2.78), [0.036, 0.67, 0.036], iron, undefined, tower)
  }
  k.drum(at(2.76), 0.23, 0.23, 0.6, '#fff0a6', 12, tower, true)
  k.drum(at(3.06), 0.41, 0.41, 0.08, iron, 24, tower)
  k.drum(at(3.24), 0.09, 0.43, 0.33, red, 16, tower)
  k.drum(at(3.49), 0.016, 0.049, 0.23, iron, 8, tower)
  k.halo([0, 2.8, 0.27], 1.92, '#ffdc79', 0.88, tower)
  // The tapered shaft fades along its length as well as across its profile.
  const shaft = k.add(new T.Mesh(new T.CylinderGeometry(0.09, 0.62, 5.6, 32, 1, true), new T.ShaderMaterial({
    vertexShader: `varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v; void main(){
      gl_FragColor=vec4(1.,.66,.16,.58*v.y*v.y*abs(sin(v.x*6.283185)));
      #include <colorspace_fragment>
    }`,
    blending: T.AdditiveBlending, transparent: true, depthWrite: false
  })), at(2.79), tower)
  shaft.geometry.translate(0, -2.8, 0).rotateX(-Math.PI * 0.46)
  k.ticks.push(t => { shaft.rotation.y = t * tau / 10 + 2.83 })
}

function skiff(k: Kit) {
  const hull = k.add(new T.Group(), [0, 0, 0])
  k.rock([0, 0, 0], [0.59, 0.15, 0.22], '#b13320', undefined, hull)
  k.rock([0, 0.05, 0], [0.56, 0.11, 0.2], '#fff0cf', undefined, hull)
  k.box([0, 0.57, 0], [0.025, 1.07, 0.028], '#503829', undefined, hull)
  for (const side of [-1,1]) {
    k.beam([0,1.09,0],[.53*side,.086,0],.007,'#eee1bd',hull)
    k.beam([0,.201,0],[.46*side,.201,0],.013,'#6b4134',hull)
    k.box([0,.11,.116*side],[.73,.031,.033],'#8b4632',undefined,hull)
  }
  k.box([.052,1.066,0],[.119,.067,.011],'#ff3919',undefined,hull)
  const sail = (x: number, height: number, color: string) => {
    const base = 0.22
    const edge = x > 0 ? 0.04 : -0.04
    const g = new T.PlaneGeometry(1,1,14,12)
    const p=g.attributes.position, uv=g.attributes.uv
    for(let i=0;i<p.count;i++){
      const u=uv.getX(i),v=uv.getY(i)
      p.setXYZ(i,edge+(x-edge)*u*(1-v),base+(height-base)*v,
        .109*Math.sin(u*Math.PI)*Math.sin((v*.81+.17)*Math.PI)*(1-v))
    }
    g.computeVertexNormals()
    k.add(new T.Mesh(g, new T.MeshStandardMaterial({ color, side: T.DoubleSide })), [0, 0, 0], hull)
  }
  sail(0.42, 1.04, '#fdf3cc')
  sail(-0.36, 0.87, '#ec692b')
  k.ticks.push((t, phase) => {
    // Sample the same travelling crest as the water shader under the keel.
    // Stay moored during the last exchange. Fold up the model for the scene change.
    const docking = fade(phase, 3.35, 6.93)
    const x = 4.6 + 0.19 * Math.cos(t * tau / 11) * (1 - docking) - docking * 2.28
    const z = -3.72 + docking * 5.38
    const distance = Math.hypot(x - .47, z + 3.7) - phase * 1.75 + 3.23
    const crest = 0.15 * pulse(phase, 1.97, 2.55, 5, 6.8) * Math.exp(-24 * distance ** 2)
    const reset = pulse(t % duration, 0, 0.61, duration - 0.93, duration - 0.05)
    hull.scale.setScalar(reset * 1.78)
    hull.position.set(x, -0.19 + Math.sin(t * 2.1) * 0.043 + crest, z)
    hull.rotation.set(0.055 * Math.cos(t * 2.3), -0.23 + 0.34 * Math.sin(t * tau / 11) * (1 - docking) - 0.86 * docking,
      0.11 * Math.sin(t * 2) - 8 * distance * crest)
  })
  return hull
}

export function sea(k: Kit) {
  const uniforms = {
    time: { value: 0 }, phase: { value: 0 }, surge: { value: 0 },
    photo: { value: k.assets?.sky ?? null }, yaw: { value: locations.tidewatch.yaw }
  }
  // Quadratic spacing preserves fine ripples by the dock without spending
  // the same vertex budget per metre on the open sea.
  const pool = new T.RingGeometry(.0001, 180, 176, 180)
  const p = pool.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), f = Math.hypot(x,y) / 180
    p.setXY(i, x*f, y*f)
  }
  const water = k.add(new T.Mesh(pool, new T.ShaderMaterial({ uniforms, vertexShader: waterVertex, fragmentShader: waterFragment })), [0, -0.205, 0])
  water.name = 'Sea'
  water.rotation.x = flat[0]
  k.ticks.push((t, phase) => {
    uniforms.time.value = t
    uniforms.phase.value = phase
    uniforms.surge.value = pulse(phase, 1.97, 2.55, 5, 6.8)
  })
  return water
}

export function tidewatch(k:Kit){
  const dark='#1d3b4a'
  sea(k)
  scatter(k, 'coast_rocks_01', [[7.2,-1.38,-16.8,21,.24],[-14,-1.64,-14,26,-.85],
    [-8,-1.05,12,18,.13],[17,-1.2,6,19,1.66]], '#8e9ab7')
  scatter(k, 'namaqualand_cliff_01', [[6.97,-2.19,-16.25,9.4,-.18], [8.8,-2.02,-15.52,6.3,.19],[6.6,-1.37,-14.34,5.5,-1.2],
    [-16,-3.5,-13,17,-.52],
    [-13,-2.1,-21,10,.14],[-14,-4.1,16,21,2.33],[23,-4.41,7,21,-1.32]], '#657086')
  k.drum([7.2,.18,-16.8], 1.88,2.51,1.28,'#474c57',36)
  for (let j = 0; j < 82; j++) {
    const z = 2.145 + j*.225
    k.box([-1.62,-.055,z],[1.03,.11,.217],'#bda883')
    if (j >= 2) k.box([-.016,-.055,z],[2.16,.11,.217],'#c2ac8b')
    if (j % 9 === 0) for (const x of [-2.2,1.1]) k.drum([x,-.21,z],.09,.13,1.39,'#604938',12)
  }
  const tender=landmark(k,'forge_water',[-7.68,-.23,-14.47],.79,.21)
  for(const x of [-3.1,-1.78,.42,2.07,4.36]) {
    k.halo([x,1,.39],1.13,'#ffab46',.73,tender)
    k.box([x,.91,.47],[.15,.089,.073],'#ffdda5',undefined,tender,true)
  }
  const cone=new T.CylinderGeometry(.085,.77,8.4,32,1,true)
  const shaft = k.add(new T.Mesh(cone,new T.MeshBasicMaterial({
    transparent:true,opacity:.074,blending:T.AdditiveBlending,depthWrite:false,color:'#c5ebff'
  })),[4.91,1.21,1.19],tender)
  shaft.rotation.z=1.45
  k.ticks.push(t=>{
    tender.position.x=-7.48+.47*Math.sin(.38*t)
    tender.position.y=-.22+.056*Math.sin(1.48*t)
    tender.rotation.z=.019*Math.sin(t*1.32)
    tender.rotation.x=.046*Math.cos(t*1.69)
  })
  lighthouse(k)
  spindrift(k)
  const boat = skiff(k)
  // Leave two clear walking lanes and a cross pier for the signal lamp.
  for (let i = 0; i < 17; i++) {
    k.box([-1.07, -0.055, 1.92 - 0.225 * i], [2.14, 0.11, 0.215], i % 3 ? '#c8b594' : '#b8a485')
    for (const x of [-1.95,-.153]) k.drum([x,.002,1.92-i*.225], .022, .022, .009, '#503834', 8)
    if (i % 4) continue
    for (const x of [-2.08, -0.055]) {
      if (x > -1 && i < 4) continue
      k.drum([x, -0.08, 1.92 - i * 0.225], 0.085, 0.085, 0.61, '#593731', 10)
      k.drum([x, 0.16, 1.92 - i * 0.225], 0.09, 0.09, 0.055, '#f0d999', 10)
    }
  }
  for (let i = 0; i < 5; i++) {
    k.box([0.56, -0.055, 1.47 + i * 0.225], [1.12, 0.11, 0.215], i % 2 ? '#c8b594' : '#b8a485')
  }
  k.box([-0.55, -0.06, 2.25], [1.1, 0.12, 0.431], '#a36540')
  for (const x of [-0.98, 1.06]) k.drum([x, -0.1, 2.35], 0.08, 0.08, 0.5, '#613e2a', 10)
  for (let i = 0; i < 3; i++) {
    const z = 1.44 - i * 0.55
    k.box([-2.15, 0.01, z], [0.25, 0.14, 0.12], dark)
    k.ring([-2.23, 0, z], 0.19, 0.052, '#ef572a', [0, Math.PI / 2, 0])
  }

  // Mooring ropes, trap floats and a windsock on the outer end of the pier.
  for (let i = 0; i < 3; i++) {
    const y = 0.21 + i * 0.055
    k.ring([-1.81, y - 0.18, 1.8], 0.17 - i * 0.008, 0.03, '#ffbd67')
  }
  k.beam([-1.45, 0, -1.66], [-1.93, 0, -1.66], 0.07, '#553426')
  k.beam([-1.93, 0, -1.66], [-1.93, 2.07, -1.66], 0.037, '#553426')
  const flag = k.add(new T.Group(), [-1.93, 1.96, -1.66])
  flag.scale.setScalar(.81)
  for (let i = 0; i < 6; i++) {
    const r = 0.16 - i * 0.018
    k.drum([-0.07 - i * 0.14, 0, 0], r - 0.018, r, 0.146,
      i % 2 ? '#ffe9cd' : '#e54326', 12, flag, false, [0, 0, Math.PI / 2])
  }
  k.ticks.push(t => { flag.rotation.set(0, Math.sin(t * 2.6) * 0.28, 0.14 + 0.1 * Math.sin(t * 3.8)) })
  for (const x of [-0.67, -0.27]) {
    k.box([x, 0.22, -1.34], [0.38, 0.44, 0.37], '#7b4730')
    for (const y of [0.09, 0.35]) k.box([x, y, -1.34], [0.397, 0.053, 0.39], '#d19555')
  }

  // Rope handrail across the outer edge of the dock.
  for (let j = 0; j < 4; j++) {
    const z = 1.92 - j * .9
    for (let i = 0; i < 9; i++) {
      const p = (n: number): V => [-2.08, .218 - .091 * Math.sin(Math.PI*n/9), z - n*.1]
      k.beam(p(i), p(i+1), .016, '#d6a169')
    }
  }
  for (let i = 0; i < 24; i++) {
    const f = i/24
    k.box([-.48 + .057*i% .33, .487 + .04*Math.cos(i), -1.34+ .13*Math.cos(f*tau)], [.069,.098,.048], i%2 ? '#d15e32' : '#7c9272')
  }
  // A fountain rises, falls under gravity and throws two smaller crowns of
  // droplets outward. Delay the foam ring until the first droplets land.
  k.particles(3800, ['#bfcee1', '#6489ae', '#aabbcf', '#71859b'], (p, i, _, s) => {
    const a = i * 2.4
    const inner = i % 3 === 0
    const age = T.MathUtils.clamp((s - 1.1 - (i % 28) * 0.047) / 2.42, 0, 1)
    const r = 0.07 + age * (inner ? 0.37 : 1.34) * (0.65 + 0.34 * Math.cos(i * 23))
    const height = (inner ? 4.42 : 2.66) + 0.59 * Math.sin(i * 7)
    p.position.set(0.09 + Math.sin(a) * r*2.3, -0.22 + 4 * height * age * (1 - age), -5.15 + Math.cos(a) * r*2.23)
    p.scale.set(0.011, 0.024 + 0.13 * Math.abs(1 - 2 * age), 0.011).multiplyScalar(Math.sin(Math.PI * age))
    p.rotation.set(0, a, 0.09 * Math.sin(i))
  })
  const foam = k.halo([.09, .58, -5.15], 4.12, '#bacfe6')
  k.ticks.push((_, s) => { foam.material.opacity = 0.39 * pulse(s, 1, 2.1, 3.7, 5.05) })
  for (let i = 0; i < 7; i++) {
    const bird = k.add(new T.Group(), [0, 0, 0])
    for (const side of [-1, 1]) {
      k.beam([0, 0, 0], [side * 0.117, 0.062, 0], 0.025, '#fffce7', bird)
      k.beam([side * 0.117, 0.062, 0], [side * 0.25, 0.032, 0.042], 0.024, '#fffce7', bird, 0.15)
    }
    k.ticks.push(t => {
      const u = fract(t / 18 + i * 0.037)
      bird.position.set(14 * u - 7, 2.75 + 0.23 * Math.sin(11 * u + i) + i * 0.16, -2.1 - 2.7 * u)
      bird.scale.setScalar(pulse(u, 0, 0.09, 0.91, 1))
      bird.rotation.z = 0.3 * Math.sin(2 * t + i)
    })
  }
  return boat
}

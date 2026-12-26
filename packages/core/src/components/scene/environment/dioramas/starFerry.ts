import * as T from 'three'
import { landmark } from './forge'
import { fade, flat, fract, Kit, polar, pulse, tau, type V } from './kit'
import { localVertex, noise } from './landscape'
import { stories } from './stories'
import { pathThrough, trail } from './trail'

const ivory = '#e1cfb8'
const orange = '#cc5524'
const carbon = '#293148'
const blue = '#79e8ff'

function dish(k: Kit) {
  const x = -2.72
  const z = -0.83
  k.drum([x, 0.42, z], 0.17, 0.39, 0.84, carbon, 8)
  for (let j = 0; j < 5; j++) k.ring([x, 0.33 + 0.08 * j, z], 0.255, 0.025, orange)
  k.drum([x, 0.92, z], 0.205, 0.205, 0.3, ivory, 12)
  const mount = k.add(new T.Group(), [x, 1.1, z])
  const bowl = k.add(new T.Group(), [0, 0, 0], mount)
  bowl.rotation.z = -0.83
  const g = new T.LatheGeometry(Array.from({ length: 17 }, (_, i) => new T.Vector2(i / 20, (i / 20) ** 2 * 0.61)), 40)
  k.add(new T.Mesh(g, new T.MeshStandardMaterial({ color: ivory, metalness: 0.26, side: T.DoubleSide })), [0, 0, 0], bowl)
  k.ring([0, 0.39, 0], 0.8, 0.029, orange, flat, bowl)
  for (let i = 0; i < 16; i++) {
    const a = tau * i / 16
    k.beam([0, -0.09, 0], polar(a, .788, .38), 0.013, carbon, bowl)
    if (!(i % 4)) k.beam(polar(a, .74, .365), [0, .97, 0], 0.014, carbon, bowl)
  }
  k.drum([0, .953, 0], .083, .051, .229, carbon, 10, bowl)
  k.halo([0, 1.09, 0], .74, blue, .79, bowl)
  k.ticks.push((t, s) => {
    mount.rotation.y = 0.17 + Math.sin(0.84 * t) * .79 * (1 - pulse(s, 0, 1.38, 7.1, 9.3))
  })
}

function dock(k: Kit) {
  // Recessed landing strips and guide lights continue beyond the ground crew.
  for (const side of [-1,1]) {
    for (let i = 0; i < 8; i++) {
      const z = 6 - i * 1.3, x = 3.2 * side
      const y = 0
      k.box([x,y+.03,z],[.17,.085,.97],i % 3 ? ivory : orange)
      k.drum([x,y+.15,z],.046,.093,.22,carbon)
      k.drum([x,y+.27,z],.067,.067,.055,blue,8,k.root,true)
    }
  }
  for (let i=-14;i<=14;i++){
    const x=i*1.1
    k.box([x,-.003,5.48],[.018,.012,17.21],carbon)
    k.box([x,.004,-2.83],[.89,.011,.11],i%4? '#d79a46' : ivory)
    k.box([x,.21,-3.11],[1.102,.42,.09],carbon)
    k.box([x,.341,-3.04],[.96,.034,.023],i%5?'#83aece':ivory,undefined,k.root,true)
    if(i%5===0){
      k.box([x,.61,-3.1],[.081,.88,.114],ivory)
      for(const h of [.52,.78,1.04]) k.beam([x,h,-3.08],[x+5.5,h,-3.08],.016,carbon)
    }
    for(let j=0;j<10;j++){
      const z=j*1.68-2.2
      if(i===0)k.box([0,-.002,z],[33,.012,.019],carbon)
      for(const dx of [-.44,.44])k.drum([x+dx,.003,z+.12],.033,.034,.012,carbon,8)
    }
  }
  for(const side of [-1,1]){
    const x=side*7.1
    for(let i=0;i<8;i++){
      const z=1+3*i
      k.box([x,2.2,z],[.39,5,.4],ivory)
      k.beam([x,4.7,z],[x-side*1.87,6.12,z],.22,carbon)
      k.box([x-side*1.88,6.1,z],[.43,.41,3.06],carbon)
      k.box([x-side*1.91,5.86,z],[.16,.04,2.48],blue,undefined,k.root,true)
    }
  }
  const pad = k.add(new T.Group(), [1.89, .047, -.99])
  k.drum([0, .48, 0], .556, .546, .92, ivory, 18, pad)
  for (const y of [.24, .31, .67, .892]) k.ring([0, y, 0], .541, .034, y < .42 ? orange : carbon, flat, pad)
  k.drum([0, .951, 0], .348, .589, .154, carbon, 18, pad)
  for (let i = 0; i < 14; i++) {
    const a = tau * i / 14
    k.box(polar(a, .54, .542), [.184, .149, .045], '#112b49', [0, a, 0], pad)
    k.box(polar(a, .566, .566), [.124, .063, .014], blue, [0, a, 0], pad, true)
  }
  for (const x of [-.38, .18]) {
    const h = x < 0 ? 1.67 : 2.28
    k.beam([x, .97, 0], [x, h, 0], .023, ivory, pad)
    k.rock([x, h, 0], [.054, .054, .054], '#eb4417', undefined, pad)
    k.halo([x, h, 0], .41, '#ff3e1b', .84, pad)
  }
  k.shadow([1.89, .012, -.99], 2.05, 1.93)
  k.shadow([-2.72, .011, -.83], 1.63, 1.6)
  // The station's hinged photovoltaic bank catches the sun above the planet.
  const rack = k.add(new T.Group(), [-.36,.44,-1.83])
  rack.rotation.x = -.47
  for (let n = -1; n <= 1; n++) {
    const x = n*.493
    k.box([x,0,0],[.476,.539,.056],ivory,undefined,rack)
    for (let i = -2; i <= 2; i++) for (let j = 0; j < 4; j++) {
      k.box([x-.163+.109*j,i*.098,.031],[.101,.093,.012],(i+j)%2 ? '#354d86' : '#293263',undefined,rack)
    }
  }
  for (const x of [-.89,.14]) k.beam([x,0,-1.8],[x,.51,-1.86],.034,carbon)
  for (const [x,z] of [[-.42,-.91],[-.04,-1.23],[.05,-.78]]) {
    k.box([x,.165,z],[.412,.33,.381],orange)
    for (const off of [-.131,.131]) {
      k.box([x+off,.166,z],[.047,.35,.399],carbon)
      k.box([x+off,.231,z+.201],[.063,.077,.014],ivory)
    }
  }
  dish(k)
}

const rift = `
  varying vec3 local;
  uniform float time, energy;
  ${noise}
  void main(){
    vec2 p = local.xy;
    float r = length(p);
    float a = atan(p.y,p.x);
    vec2 spiral = vec2(sin(a+r*4.-time*1.6), cos(a+r*4.-time*1.6));
    float gas = mist(spiral*2.+r*3.);
    float d = abs(.72-r+.147*gas);
    float filament = pow(mist(spiral*14.+r*10.),2.2);
    vec3 light = mix(vec3(.22,.03,.97),vec3(.15,.83,1.),gas);
    vec3 color = light * (exp(-8.*d)*1.2 + filament) + .8*exp(-73.*d);
    float streak = .085/(.046+abs(p.y))*max(0.,1.-abs(p.x));
    color += vec3(.31,.66,1.)*streak;
    float a0 = (1.-smoothstep(.84,1.,r))*(.65+.34*gas);
    gl_FragColor = vec4(color, energy*a0);
    #include <colorspace_fragment>
  }`

function exhaust(k: Kit, wing: T.Group, x: number) {
  const time = { value: 0 }
  const jet = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { time },
    vertexShader: `
      varying vec2 p;
      void main(){
        p=uv;
        vec4 b=modelViewMatrix*vec4(0.,0.,0.,1.);
        vec3 z=mat3(modelViewMatrix)*vec3(0.,0.,-3.65);
        vec2 side=normalize(vec2(z.y,-z.x)+vec2(.0001));
        b.xyz+=z*uv.y;
        b.xy+=side*position.x*length(z)*.46;
        gl_Position=projectionMatrix*b;
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float time;
      ${noise}
      void main(){
        float n=mist(p*vec2(12.,6.)-vec2(0.,time*5.3));
        float r=abs(p.x-.5+(n-.5)*p.y*.16);
        float heat=exp(-r*(13.+p.y*9.))*(1.-smoothstep(.04,1.,p.y));
        vec3 c=mix(vec3(.026,.17,.94),vec3(.46,.83,1.),heat);
        gl_FragColor=vec4(c,heat*(1.+n));
        #include <colorspace_fragment>
      }`
  })
  k.add(new T.Mesh(new T.PlaneGeometry(),jet),[x,0,0],wing).frustumCulled=false
  k.ticks.push(t => { time.value = t })
}

function courier(k: Kit) {
  const ship = landmark(k,'forge_warp',[0,0,0],1)
  const rims = [[0,.04,-4.06,1],[-.58,-.3,-3.88,.64],[.58,-.3,-3.88,.64]]
  for(const [x,y,z,r] of rims){
    const engine=k.add(new T.Group(),[x,y,z],ship)
    engine.scale.setScalar(r)
    exhaust(k,engine,0)
    k.halo([0,0,-.14],1.92,'#4ca7ff',.95,engine)
    k.halo([0,0,-.16],.92,'#ffffff',1,engine)
    k.drum([0,0,-.09],.32,.32,.085,'#dbffff',24,engine,true,flat)
  }
  const path=pathThrough([.43,4.5,-14.3],[-1.76,3.67,-8.36],[.8,3.42,-7.43],[4.1,3.62,-10.1],[26,5,-21])
  k.ticks.push((_,p)=>{
    // The engines lead the short braking manoeuvre. Bank and continue
    // downrange after the rift has folded behind the stern.
    const u=.086*fade(p,3.78,5.31)+.133*fade(p,4.7,7.92)+.781*fade(p,7.25,9.98)
    path.getPointAt(u,ship.position)
    ship.rotation.set(-.32+.15*fade(p,6.24,8.61),2.32+.31*Math.sin(u*8.),-.05+.32*Math.sin(u*7.),'YXZ')
    ship.scale.setScalar(1.02*fade(p,3.71,5.66))
    ship.visible=ship.scale.x>.001
  })
  return ship
}

export function starFerry(k: Kit) {
  dock(k)
  const centre: V = [.43, 4.5, -14.4]
  const uniforms = { time: { value: 0 }, energy: { value: 0 } }
  const hole = k.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms, vertexShader: localVertex, fragmentShader: rift,
    transparent: true, depthWrite: false, side: T.DoubleSide
  })), centre)
  hole.name = 'Transit rift'
  const path = pathThrough(stories['star-ferry'].socket, [1.01, 1.63, .87], [-2.02, 1.66, -.83], centre)
  const impulse = trail(k, path, '#88dfff', .046, .41)
  const flare = k.halo(centre, 11.4, blue)
  const glow = k.add(new T.PointLight('#78a5ff', 0, 5.41), [.31, 2.19, -.64])
  k.ticks.push((t, p) => {
    const energy = pulse(p, 1.5, 3.23, 4.71, 6.57)
    hole.scale.set(6.4 * energy, 2.65 * energy, 1)
    hole.visible = energy > 0
    uniforms.energy.value = energy * .72
    uniforms.time.value = t
    glow.intensity = 7.72 * energy
    flare.material.opacity = pulse(p, 1.21, 1.74, 1.86, 2.46) + pulse(p, 3.83, 4.47, 4.61, 5.4)
    impulse(fade(p, 0, 1.59), pulse(p, 0, .11, 1.43, 1.85))
  })
  k.particles(176, [blue, '#fff8f3', '#c9a5ff'], (m, i, t, p) => {
    const a = i * 2.4
    const d = fract(i * .745 + t * .77)
    const r = .31 + d * (1.6 + .42 * Math.cos(i))
    m.position.set(.43 + Math.sin(a)*r*2.6, 4.5 + Math.cos(a)*r*2.6, -14 + d*6.7)
    m.rotation.z = -a
    m.scale.set(.008, .176, .008).multiplyScalar(Math.sin(Math.PI*d) * pulse(p, 1.94, 3, 4.6, 6.21))
  })
  return courier(k)
}

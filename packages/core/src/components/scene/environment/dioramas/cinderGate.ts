import * as T from 'three'
import { landmark } from './forge'
import { Kit, fade, fract, pulse, tau, type V } from './kit'
import { localVertex, noise } from './landscape'

// A distant shore appears inside the aperture. Refract the image only near
// the edge, where two travelling arcs meet and scatter light onto the stones.
const windowFragment = `
  varying vec3 local;
  uniform float time;
  uniform sampler2D shore;
  ${noise}
  void main(){
    float r = length(local.xy);
    float a = atan(local.y,local.x);
    float edge = smoothstep(.78,1.,r);
    float spark = mist(local.xy*14.+vec2(time*2.,-time));
    vec2 q = local.xy * (1.+.18*edge*spark);
    // The sun is low on the far shore. Below it the reflection breaks
    // into horizontal bands, while a second world sits behind thin cloud.
    vec2 uv = vec2(.631,.484)+q*vec2(.101,.15);
    vec3 beach = texture2D(shore,uv).rgb;
    vec3 sky = mix(vec3(1.,.56,.27),vec3(.027,.127,.37),smoothstep(-.21,.86,q.y));
    vec2 moon=q-vec2(.26,.356);
    float body=length(moon);
    float clouds=mist(q*vec2(3.,9.)+time*.009);
    vec3 planet=vec3(.81,.735,.68)*(.83+.25*mist(vec2((moon.y+.43*moon.x)*63.,body*5.)));
    float limb=pow(clamp(body/.32,0.,1.),4.);
    sky=mix(sky,planet,(1.-smoothstep(.309,.316,body))*(.34+.52*limb)*smoothstep(-.32,.16,moon.x+moon.y));
    sky+=.36*vec3(1.,.77,.49)*smoothstep(.43,.83,clouds);
    float ripples=mist(q*vec2(6.,110.)-time*.28);
    vec3 lake=vec3(.08,.15,.22)+beach*vec3(.78,.56,.38)*(.43+.49*ripples);
    vec3 c=mix(lake,sky,smoothstep(-.227,-.183,q.y));
    c+=vec3(1.,.67,.32)*exp(-4.*abs(q.x+.25)-3.*abs(q.y+.22))*(.52+.64*ripples);
    for(int i=0;i<3;i++){
      float layer=float(i);
      float level=-.216-layer*.083;
      vec2 point=vec2(q.x,q.y<level?2.*level-q.y+.015*ripples:q.y);
      float ridge=mist(vec2(point.x*8.,layer))*.12+noise2(vec2(point.x*82.,layer))*.044;
      float spire=pow(max(0.,cos(point.x*10.+layer*2.4)),12.);
      float above=point.y-level-(ridge+.51*spire)*smoothstep(.21,.91,abs(q.x)+.18-.11*layer);
      vec3 rock=mix(vec3(.48,.24,.122),vec3(.104,.053,.049),layer*.42)*(.69+mist(point*vec2(48.,12.)));
      c=mix(c,rock,(1.-smoothstep(-.016,.002,above))*(q.y<level?.3+.4*ripples:.82));
    }
    float arc=.958+.014*sin(7.*a-4.*time)+.068*(spark-.5);
    float bolt=abs(r-arc+.012*noise2(q*78.+time));
    c+=vec3(.11,.39,1.)*(.007/(bolt+.003)+edge*spark*.68);
    c+=vec3(.64,.92,1.)*exp(-bolt*199.);
    gl_FragColor = vec4(c,1.);
    #include <colorspace_fragment>
  }`

function ruins(k: Kit) {
  landmark(k, 'forge_portal', [.48,.076,-3.94], .91)
  for (let i=0;i<17;i++){
    const a=i*Math.PI/16, x=.48+2.2*Math.cos(a), y=2.04+2.2*Math.sin(a)
    k.box([x,y,-3.49],[.134,.012,.014],'#427896',[0,0,a+.53],k.root,true)
    k.box([x+.034*Math.cos(a),y+.034*Math.sin(a),-3.485],[.177,.016,.014],'#62a5c4',[0,0,a-.59],k.root,true)
  }
  // The buried aqueduct and broken piers continue along the contours.
  for (let i=-5;i<=5;i++) {
    const x=i*3.82, h=i > -4 && i < 4 ? 4.58 : 1.22
    k.drum([x,h*.5,-19],.54,.69,h,'#514b49',14)
    k.box([x,h,-19],[1.43,.42,1.34],'#756859')
    // Stone courses on the two piers reached by the valley path.
    if (i === -2 || i === -1) {
      const ground = 1.16
      k.box([x,ground+.065,-19],[1.57,.18,1.56],'#5b554d')
      for (let row=0;row<11;row++) {
        for (let n=0;n<10;n++) {
          const yaw = (n + .5*(row%2))*tau/10
          const color = ['#655f55','#817262','#635e56','#73685d'][(n+row*3)%4]
          k.box([x+.596*Math.sin(yaw),ground+.287+.283*row,-19+.596*Math.cos(yaw)],
            [.402,.269,.23],color,[0,yaw,0])
        }
      }
      for (const y of [ground+.206,h-.361]) k.drum([x,y,-19],.777,.805,.149,'#66594b',12)
    }
    if (i< -3 || i>=3) continue
    for (let j=0;j<16;j++){
      const a=(j+.5)*Math.PI/16
      k.box([x+1.91+1.89*Math.cos(a),h+1.91*Math.sin(a),-19],[.81,.377,1.16],'#605858',[0,0,a])
    }
    k.box([x+1.91,h+2.36,-19],[3.82,.48,1.25],'#514a43')
  }
  for(let j=0;j<84;j++){
    const side=j%2?1:-1,x=.48+side*(1.83+k.random()*3.07)
    k.rock([x,.012,-3.41+2.31*k.random()],[.07+.16*k.random(),.12*k.random(),.11],'#645e56',[.16,k.random()*6,.19])
  }
}

function lantern(k: Kit, x: number, z: number, h: number) {
  const post = '#55404a'
  const at = (y: number): V => [x, y, z]
  k.drum(at(h * 0.46), 0.09, 0.15, h, post, 6)
  k.drum(at(h), 0.27, 0.16, 0.145, post, 6)
  k.add(new T.PointLight('#ffb056', 1.24, 2.1), [x, h + .21, z + .21])
  k.drum(at(h + 0.19), 0.16, 0.16, 0.27, '#ffdb8d', 6, k.root, true)
  for (let i = 0; i < 6; i++) {
    k.box([x + 0.16 * Math.sin(tau * i / 6), h + 0.19, z + 0.16 * Math.cos(tau * i / 6)], [0.025, 0.3, 0.025], post)
  }
  k.drum(at(h + 0.42), 0.08, 0.34, 0.19, post, 6)
  k.drum(at(h + 0.56), 0.005, 0.07, 0.16, '#c39153', 6)
  k.halo([x, h + 0.19, z + 0.16], 1.27, '#ff861c')
  k.shadow([x, 0.006, z], 1.13, 1)
}

export function cinderGate(k: Kit) {
  ruins(k)
  for (let i = 0; i < 6; i++) {
    const h = .046 * (i + 1)
    for (let j=-3;j<=3;j++) {
      const step = .43 + i*.012
      k.box([.48+j*step,h/2,-1.61-i*.35],[step-.012,h,.346],
        k.pick(['#847761','#706a60','#4d4840','#65615b']),[0,.015*Math.cos(i+j),.012*Math.cos(j)])
    }
  }
  lantern(k, -2.18, -1.94, 0.41)
  lantern(k, 2.99, -1.98, 0.47)
  // Echo the dial on the landing. The copper inlay catches the gate light.
  const seal: V = [0.61, 0.007, 1.55]
  k.drum([0.61, 0.001, 1.55], 0.87, 0.87, 0.01, '#31273b', 48)
  for (const r of [0.36, 0.71, 0.83]) k.ring(seal, r, 0.012, '#d49951')
  for (let i = 0; i < 16; i++) {
    const a = tau * i / 16
    k.box([0.61 + Math.sin(a) * 0.53, 0.012, 1.55 + Math.cos(a) * 0.53],
      [0.052, 0.012, i % 2 ? 0.13 : 0.29], '#be905b', [0, a, 0])
  }
  const dial = k.add(new T.Group(), [.48, 2.04, -3.48])
  dial.scale.setScalar(1.34)
  const face: V = [0, 0, 0]
  k.ring(face, 1.35, .052, '#897451', face, dial)
  for (const side of [-1, 1]) {
    const gear = k.add(new T.Group(), [1.42 * side, -.811, .158], dial)
    for (const r of [.084, .239]) k.ring(face, r, .023, '#db8742', face, gear)
    for (let j = 0; j < 20; j++) {
      const a = j * tau / 20
      k.box([.264*Math.cos(a), .264*Math.sin(a), 0], [.067,.038,.067], '#dc9e55', [0,0,a], gear)
      if (j % 4 === 0) k.box([.154*Math.cos(a),.154*Math.sin(a),0],[.169,.031,.043],'#a86439',[0,0,a],gear)
    }
    k.ticks.push((t,p) => { gear.rotation.z = side * (.14*t + tau*fade(p, .2, 4.4)) })
  }
  const time = { value: 0 }
  const gate = k.add(new T.Mesh(new T.CircleGeometry(1, 96), new T.ShaderMaterial({
    uniforms: { time, shore: { value: k.assets?.portal ?? null } }, vertexShader: localVertex, fragmentShader: windowFragment, side: T.DoubleSide
  })), [0, 0, 0.028], dial)
  const fire = k.halo([0, 0, 0.22], 5, '#619cdf', 0.3, dial)
  const lamp = k.add(new T.PointLight('#90d5ff', 0, 7), [0.48, 2.04, -2.39])
  const ray = k.halo([0.61, 0.052, 1.55], 1.64, '#ff880d')
  const opening = (s: number) => pulse(s, 0.5, 2.36, 6.85, 8.91)
  k.ticks.push((t, s) => {
    time.value = t
    const value = opening(s)
    ray.material.opacity = pulse(s, 0.04, 0.62, 1.08, 2.42) * 0.76 + 0.09 * value
    gate.scale.setScalar(0.001 + 1.33 * value)
    fire.material.opacity = 0.11 * value
    lamp.intensity = 1 + value * 12
  })
  // The first embers carry the ignition from the floor seal to the dial.
  k.particles(89, ['#ff9633', '#ffe78a'], (p, i, _, s) => {
    const progress = T.MathUtils.clamp((s - (i % 16) * 0.056) * 0.8, 0, 1)
    const a = i * 2.4 + 7 * progress
    const r = 0.5 + 0.79 * progress
    p.position.set(0.62 + Math.sin(a) * r, 0.04 + progress * (1.9 + Math.cos(a) * r),
      1.55 - progress * 4.96 + Math.cos(a) * r * (1 - progress))
    p.scale.setScalar(0.025 * Math.sin(progress * Math.PI))
  })
  k.particles(460, ['#ff7729', '#ffda64', '#ffffbf'], (p, i, t, s) => {
    const age = fract(t * (0.51 + i % 11 * 0.046) + i * 0.37)
    const a = i * 12.43 + 1.76 * t + age * 0.63
    const r = 1.29 + age * age * (0.37 + (i % 8) * 0.136)
    p.position.set(Math.cos(a) * r, Math.sin(a) * r - age * age * 0.92, 0.13 + age * (i % 5) * 0.11)
    p.rotation.z = a - age * 1.21
    p.scale.set(0.005, 0.01 + 0.027 * (1 - age), 0.009).multiplyScalar((1 - age * age) * (0.13 + opening(s)))
  }, dial)
}

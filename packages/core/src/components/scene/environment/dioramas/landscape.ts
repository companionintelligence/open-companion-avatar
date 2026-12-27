import * as T from 'three'
import type { DioramaId } from '../environmentTypes'
import { Kit } from './kit'
import { terrain } from './terrain'
import { locations } from './worldAssets'

export const noise = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float mist(vec2 p) {
  return .58*noise2(p) + .28*noise2(2.2*p) + .14*noise2(5.3*p);
}
`

export const localVertex = `
varying vec3 local;
void main() {
  local = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`

// The dome stays centred on the eye. Only geometry in front of the distant
// horizon has parallax. Use the local axes so model heading rotates the sky too.
const skyFragment = `
varying vec3 local;
uniform float time, energy, yaw;
uniform sampler2D photo;
uniform vec3 exposure;
#ifdef VISTA
uniform vec3 skyline, zenith, disc;
uniform float daylight, cloudCover;
#endif
${noise}
// Planet seen from the observation deck. Sample the sphere in 3D, including
// the atmospheric limb, so the clouds foreshorten towards the horizon.
float field(vec2 uv){
  float sum=0., a=.5;
  for(int i=0;i<6;i++){
    sum+=a*noise2(uv);
    uv=mat2(1.72,1.13,-1.13,1.72)*uv+17.;
    a*=.51;
  }
  return sum;
}
vec3 orbit(vec3 d, vec2 p){
  float cloud=field(p*vec2(3.,7.)+vec2(13.,8.)+field(p*6.));
  float dust=pow(max(0.,cloud-.33),2.)*smoothstep(-.22,.46,p.y+.15*sin(p.x*5.));
  vec3 c=vec3(.00038,.00065,.0018)+mix(vec3(.035,.092,.24),vec3(.44,.106,.051),smoothstep(.4,.6,cloud))*dust;
  vec3 ctr=vec3(0.,-3.72,-1.25);
  float k=dot(ctr,d);
  float det=k*k-dot(ctr,ctr)+3.792*3.792;
  if(k>0.){
    if(det>0.){
      vec3 n=normalize(d*(k-sqrt(det))-ctr);
      vec2 st=vec2(atan(n.x,n.z),asin(clamp(n.y,-1.,1.)));
      float land=field(st*10.+vec2(8.,21.)+field(st*22.));
      float haze=pow(1.-abs(dot(n,d)),4.);
      vec2 uv=st*vec2(98.,51.)+vec2(.0009*time,2.);
      float cover=field(uv+vec2(3.1,.89)*field(.47*uv));
      float wisps=smoothstep(.49,.76,cover+.085*noise2(uv*16.));
      vec3 terrain=mix(vec3(.008,.053,.124),mix(vec3(.23,.16,.112),vec3(.36,.26,.153),land),smoothstep(.47,.53,land));
      float sun=smoothstep(-.74,.53,dot(n,normalize(vec3(.93,.48,-.2))));
      c = mix(terrain,vec3(.78,.79,.84),wisps)*(.18+.79*sun);
      c = mix(c,vec3(.15,.32,.59),haze*.83);
    }
    c+=vec3(.29,.61,1.)*(exp(-abs(det)*38.)*.5+exp(-abs(det)*240.)*.52);
  }
  return c;
}
void main() {
  vec3 d = normalize(local);
  float x = atan(d.x,-d.z), h = d.y;
  vec2 uv = vec2(yaw+x/6.2831853, .5+asin(h)/3.14159265);
  vec3 c = texture2D(photo, uv).rgb * exposure;
  vec2 p = vec2(x, h);
  #ifdef POLAR
    c = mix(c,vec3(.002,.011,.033),smoothstep(-.08,.24,h));
    for(int i=0; i<3; i++){
      float k = float(i);
      float w = x*4.+time*.18+k*2.9;
      float curve = h - .202 - .058*k - .05*sin(w) - .043*sin(2.8*w+time*.21) - .014*sin(5.*w);
      float strand = noise2(vec2(x*146.+curve*37.-time*1.4,k));
      float veil = smoothstep(-.058,.025,curve)*exp(-max(0.,curve)*9.);
      vec3 tint = mix(vec3(.01,.63,.43),vec3(.17,.06,.42),smoothstep(.025,.23,curve));
      c += tint*veil*(.44+.78*strand)*(.12+.21*energy)*(.55+.41*sin(w*.7));
    }
  #endif
  #ifdef SQUALL
    float density = mist(p*vec2(4.,10.)+vec2(.057*time,.7)+mist(p*11.));
    c *= .39+.88*density;
    c += vec3(.22,.26,.39)*energy*pow(density,3.);
  #endif
  #ifdef SPACE
    c = orbit(d,p);
  #endif
  #if defined(POLAR) || defined(MARINE) || defined(SPACE) || defined(RUINS)
    vec2 star = p*188.;
    float shine = smoothstep(.958,1.,hash(floor(star)));
    c += smoothstep(.1,.23,h)*shine*.69*(1.-smoothstep(.01,.18,length(fract(star)-.5)));
  #endif
  #if defined(MARINE) || defined(RUINS)
    #ifdef MARINE
      vec2 moon = p-vec2(-.147,.239);
    #else
      vec2 moon = p-vec2(-.294,.282);
    #endif
    float m = length(moon);
    float wisp = field(p*vec2(3.,21.)+vec2(-time*.009,3.));
    c = mix(c,vec3(.002,.005,.019)+vec3(.021,.052,.097)*wisp*wisp, smoothstep(-.11,.27,h));
    c += vec3(.42,.63,1.)*(.27*exp(-m*16.)+(.86+.35*noise2(p*210.))*(1.-smoothstep(.016,.0175,m)));
    c += vec3(.085,.135,.26)*smoothstep(.52,.88,wisp)*exp(-abs(h-.107)*13.);
  #endif
  #if defined(POLAR) || defined(SQUALL) || defined(RUINS)
    #ifndef COURT
    #ifdef RUINS
      c*=.76;
    #endif
    for(int i=0; i<2; i++){
      float j=float(i);
      float ridge=field(vec2(x*4.6+1.3,j*9.));
      float peak=.022+.30*ridge*ridge+.15*exp(-abs(x-.295)*8.)-.06*j;
      #ifdef RUINS
        peak*=.56;
      #endif
      float below=max(0.,peak-h);
      vec2 st=vec2(x*65.+below*16.*sin(44.*x), h*16.);
      float facet=field(st);
      float snow=smoothstep(.54,.83,facet-.83*below)*smoothstep(.063,.178,h);
      vec3 rock=mix(vec3(.038,.068,.103),vec3(.001,.008,.016),.81-.57*facet+.23*j);
      #ifdef SQUALL
        rock*=2.1;
      #endif
      rock+=vec3(.35,.49,.57)*snow;
      c=mix(c,rock,1.-smoothstep(peak-.002,peak,h));
    }
    #endif
    c+=vec3(.032,.052,.082)*(.51+.61*mist(p*34.))*exp(-abs(h-.052)*21.);
  #endif
  #ifdef VISTA
    // A horizontal cloud layer, with forward scattering around the light.
    float elevation=clamp(h,0.,1.);
    vec3 tint=mix(skyline,zenith,1.-exp(-elevation*5.6));
    float delta=length(d-disc);
    vec2 wind=d.xz/(.09+elevation)+vec2(time*.006,0.);
    float bands=mist(wind*vec2(.85,1.68)+7.*yaw);
    if(daylight>0.){
      vec3 env=texture2D(photo,uv).rgb;
      float lightCover=smoothstep(.35,.82,bands);
      vec3 sky=tint*mix(.55,1.22,bands);
      c=mix(sky,env*mix(tint,vec3(1.),.37),daylight*.62);
      c+=skyline*(.092/(.031+delta*delta*7.))*(1.-lightCover*.83);
      c+=vec3(1.,.86,.66)*2.5*(1.-smoothstep(.012,.014,delta))*(1.-lightCover);
    }else{
      c=mix(c,tint*(.15+.48*bands),.68-.5*cloudCover);
    }
    c+=skyline*(.025+.18*bands)*exp(-abs(h-.047)*16.);
  #endif
  gl_FragColor = vec4(c,1.);
  #include <colorspace_fragment>
}`

const light = {
  'cinder-gate': { sky: [.026,.061,.15], fill: '#9fbcdf', sun: '#a7cafa', power: 1.18 },
  tidewatch: { sky: [.028,.062,.132], fill: '#95b5eb', sun: '#b5d9ff', power: 1.29 },
  'aurora-post': { sky: [.054,.126,.23], fill: '#7fadd9', sun: '#9edbff', power: 1.16 },
  'storm-orchard': { sky: [.18,.25,.37], fill: '#9fb7d9', sun: '#deedff', power: 1.87 },
  'star-ferry': { sky: [0,0,0], fill: '#9ab9fc', sun: '#ffecd5', power: 3.3 }
}

export function landscape(k: Kit, id: DioramaId, ground=true) {
  const { sky, fill, sun, power } = light[id]
  const uniforms = {
    time: { value: 0 }, energy: { value: 0 }, yaw: { value: locations[id].yaw },
    photo: { value: k.assets?.sky ?? null }, exposure: { value: new T.Vector3().fromArray(sky) }
  }
  const marine = id === 'tidewatch'
  const material = new T.ShaderMaterial({
    uniforms, vertexShader: localVertex, fragmentShader: skyFragment, side: T.BackSide, depthWrite: false,
    defines: { COURT: !ground, RUINS: id === 'cinder-gate', SQUALL: id === 'storm-orchard', SPACE: id === 'star-ferry', POLAR: id === 'aurora-post', MARINE: marine }
  })
  const dome = k.add(new T.Mesh(new T.SphereGeometry(340, 64, 32), material), [0, 0, 0])
  dome.renderOrder = 5
  dome.name = 'Horizon'
  k.ticks.push((time, phase) => {
    uniforms.time.value = time
    uniforms.energy.value = Math.sin(Math.PI * phase / 10) ** 2
  })
  k.add(new T.HemisphereLight(fill, '#55536b', .82), [0, 3, 0])
  const key = k.add(new T.DirectionalLight(sun, power), id === 'star-ferry' ? [10, 5, 3] : [-8, 7, -4])
  k.add(key.target, [0, 0, 0])
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { near: .1, far: 35, left: -10, right: 10, top: 10, bottom: -10 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = .017
  key.shadow.bias = -.00016
  if (ground && !marine) terrain(k, id)
}

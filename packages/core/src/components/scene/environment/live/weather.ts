import * as T from 'three'
import type { JourneyId } from '../environmentTypes'
import { noise } from '../dioramas/landscape'
import { Kit, fract, type V } from '../dioramas/kit'
import { surveys } from './places'

// Local radiance in the air just in front of the facade. Compile only the
// relevant material per site. Distances are in metres from the emitter.
const events: Record<JourneyId, string> = {
  'old-gate': `float arch=abs(length(vec2(x,max(0.,y-3.8)))-3.4);
 light=tint*exp(-arch*9.)*(.1+drive*1.4)*(.43+m)+vec3(.8,.42,.16)*m*exp(-y*.74);`,
  'northern-lights': `float v=y-7.-1.2*cos(.29*x+t*.37)-.39*sin(.94*x+t*.8);
 float ray=mist(vec2(3.*x-.43*v+.7*sin(t*.4),t*.29));
 light=mix(tint,vec3(.65,.28,1.),smoothstep(0.,5.,v))*smoothstep(-.4,.2,v)*exp(-.23*abs(v))*ray*(1.+drive);`,
  'star-deck': `float r=length(vec2(x,y-7.1));
 light=tint*exp(-abs(r-5.)*5.)*(.33+drive)*(.53+.47*cos(atan(y-7.1,x)*12.-t*.39));`,
  'concert-stage': `for(int i=0;i<4;i++){
 float n=float(i)-1.5;float d=x-3.4*n+(.47*sin(.64*t+n*.8)+.25*n)*(y-8.);
 float cue=fract(t*.18)*5.55;
 float gate=smoothstep(float(i)+(i==3?.45:0.),float(i)+(i==3?.72:.27),cue)*(1.-smoothstep(5.,5.55,cue));
 light+=gate*mix(tint,vec3(.3,.56,1.),abs(n)*.5)*exp(-d*d/(.097+.1*abs(y-8.)))*m*(1.-smoothstep(7.6,8.1,y));}`,
  kitchen: `for(int i=0;i<4;i++){
  float dx=x+7.2-float(i)*4.8-sin(2.*y-t+float(i))*.29-m*.84;
  float v=mist(vec2(dx*1.3,1.67*y-t*1.5));
  light+=vec3(1.,.81,.63)*.35*exp(-dx*dx/(.04+.15*y))*v*v*(1.-smoothstep(1.,5.7,y));
 }`,
  workshop: `float s=fract(.12*t)*30.-15.;
 float dist=length(vec2(x-s,(y-3.8-.018*x*x)*4.));
 light=tint*exp(-dist)*(.6+2.*m)*(.3+drive);`,
  observatory: `float f=fract(.113*t);vec2 d=vec2(x-14.+32.*f,y-16.+11.*f);
 float w=abs(d.y-.344*d.x);
 light=vec3(.68,.87,1.)*(exp(-length(d)*3.)*6.+smoothstep(-.25,.2,d.x)*exp(-abs(d.x)*.16-w*11.)*(1.+m*2.))*(1.-smoothstep(.77,.99,f));`,
  'record-shop': `for(int j=0;j<3;j++){
 float v=float(j)-1.;float s=x-4.*v-(y-1.)*sin(.72*t+v*1.6)*.56;
 light+=mix(tint,vec3(.2,.6,1.),abs(v))*smoothstep(.4,1.4,y)*exp(-abs(s)/(y*.085+.06))*(1.-smoothstep(3.,12.,y))*m;}`,
  retrofutura: `vec2 d=vec2(x,y-5.62);float chase=fract(t*.4-x*.061);
 light=tint*exp(-length(vec2(fract(d.x*.86)-.5,d.y)) * 8.-chase*7.)*5.;`,
  'datacenter-1970s': `float a=y-9.; float d=abs(x+9.7-.32*a+1.9*(m-.5));
 light=vec3(.79,.85,.9)*smoothstep(-1.,2.,a)*exp(-d*d*.19)*(.25+.5*m)*m;`,
  'museum-1960s': `vec2 p=vec2(x*1.3,y*4.2);
 float curl=mist(p*.43+sin(t*.4+p.yx*.23));
 light=vec3(.57,.83,.89)*exp(-26.*abs(curl-.52)-.67*y)*(.65+drive);`,
  'museum-1970s': `float glint=abs(length(vec2(x,y-5.))-1.53);
 light=tint*(.28+drive)*exp(-glint*11.)*(.74+.26*sin(2.*t));`,
  'museum-1980s': `vec2 screen=vec2(x,y-5.6);
 float frame=step(abs(screen.x),8.7)*step(abs(screen.y),4.07);
 float f=floor(t*18.)/18.;
 float stripe=exp(-pow(abs(screen.x-6.*sin(f*.75)),2.)*3.);
 light=frame*(.18+.67*drive)*mix(vec3(.99,.73,.43),vec3(.36,.72,.92),smoothstep(-5.,6.,x))*smoothstep(-2.,1.,screen.y+2.*mist(screen*.4+f*.25))*(.3+.31*m+.2*stripe);`,
  'museum-1990s': `float r=length(vec2(x+8.,y-10.));
 light=tint*(.35+drive)*exp(-.21*r-abs(fract(r*.25-t*.4)-.5)*34.);`,
  'gaussian-workshop': `float stripe=abs(y-2.8-2.6*sin(t*.76));
 light=tint*(.19+drive)*exp(-stripe*22.)*(1.+m)+tint*exp(-stripe*2.8)*.24;`,
  none: `vec2 p=vec2(x*.7,y)+.23*vec2(cos(y+t),sin(x+t));
 float a=hash(floor(p));light=tint*step(.78,a)*exp(-length(fract(p)-.5)*14.)*(.55+.54*cos(t*2.4+a*33.));`,
  'cinder-gate': `vec2 q=vec2(x,y-4.16);
 float r=length(q);float s=atan(q.y,q.x)+t*.49;
 float band=abs(r-3.6+.15*sin(8.*s+t)+m*.32);
 light=mix(tint,vec3(.4,.58,1.),smoothstep(0.,3.7,r))*(.24+drive)*(exp(-band*4.)*1.6+exp(-.5*r)*mist(vec2(s*7.,r*3.-t)));`,
  tidewatch: `float d=abs(x)-3.;
 float crest=(2.+3.*sin(t*.8+x*.34))*m;
 light=vec3(.69,.88,1.)*smoothstep(.2,2.,d)*exp(-y*.46)*smoothstep(y-.55,y+.43,crest)*m;`,
  'aurora-post': `float h=y-6.-1.6*sin(x*.44+t*.51)-.61*cos(1.33*x+.43*t);
 float ray=noise2(vec2(x*5.-.68*t+h*.26,.2*t));
 light=mix(vec3(.1,1.,.6),vec3(.45,.31,1.),smoothstep(0.,4.,h))*smoothstep(-1.,.2,h)*exp(-max(0.,h)*.37)*(.16+ray*.41);`,
  'storm-orchard': `float burst=pow(max(.0,cos(.87*t)),44.);
 float zig=x-6.+y*.4+1.42*(mist(vec2(y*1.42,floor(t*.138+.5)))-.49);
 float fork=min(abs(zig),abs(zig+.58*(y-9.)-m*.3)+max(0.,y-8.));
 light=vec3(.5,.68,1.)*burst*smoothstep(2.,5.,y)*(exp(-fork*27.)*2.+m*exp(-fork*.66));`,
  'star-ferry': `vec2 v=vec2(x,y-5.);
 float r=length(v);float a=atan(v.y,v.x);
 float line=noise2(vec2(a*105.,1.));
 light=tint*pow(line,5.)*(.6+drive*3.)*exp(-.24*abs(r-11.*fract(t*.39+line)))*smoothstep(1.,4.,r);`
}

export function weather(k: Kit, id: JourneyId) {
  const p = surveys[id],
    tint = p.accent
  const uniforms = { time: { value: 0 }, power: { value: 0 }, tint: { value: new T.Color(tint) } }
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms,
    vertexShader: `varying vec2 local;void main(){local=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 local;uniform vec3 tint;uniform float time,power;
 ${noise}
 void main(){
 float t=time,x=local.x,y=local.y+10.,drive=power;
 float m=mist(vec2(x*.77,y*.8-t*.61));
 vec3 light=vec3(0.);
 ${events[id]}
 float edge=(1.-smoothstep(12.,16.,abs(x)))*smoothstep(.0,.35,y)*(1.-smoothstep(15.,20.,y));
 gl_FragColor=vec4(light,edge*(.31+.6*drive));
 #include <colorspace_fragment>
 }`
  })
  const veil = k.add(new T.Mesh(new T.PlaneGeometry(32, 20), mat), [p.summit * 0.48, p.crest + 10, -19.86])
  veil.name = p.effect
  veil.raycast = () => {}
  const leaf = ['museum-1970s', 'none', 'storm-orchard'].includes(id)
  const marine = ['workshop', 'record-shop', 'museum-1990s', 'tidewatch', 'museum-1960s'].includes(id)
  const dust = ['kitchen', 'cinder-gate', 'star-ferry', 'star-deck', 'old-gate', 'concert-stage', 'museum-1980s', 'gaussian-workshop'].includes(id)
  const rain = marine && id !== 'museum-1960s'
  k.particles(
    rain ? 400 : leaf ? 95 : 180,
    leaf ? ['#9a733c', '#866647', '#a68a44'] : dust ? [tint, '#e9c178'] : ['#b0c3ce', '#9ab6ce'],
    (o, i, t, phase) => {
      const n = fract(35.733 * i),
        f = fract(i * 0.648 + t * (rain ? 0.64 : 0.047 + 0.077 * n)),
        z = fract(i * 0.457) * 30 - 19
      const x = fract(i * 0.21457) * 31 - 15 + Math.sin(i + t * 0.73) * 0.51
      o.position.set(x + f * (rain ? 1.3 : 0.4), p.crest * 0.44 + (dust ? f : 1 - f) * 9, z)
      const s = Math.sin(f * Math.PI) * (0.33 + n) * (1 + 0.036 * phase)
      if (leaf) {
        o.rotation.set(i + t, i + t * 0.76, i + 1)
        o.scale.set(0.044 * s, 0.009 * s, 0.074 * s)
      } else if (rain) {
        o.rotation.z = 0.15
        o.scale.set(0.002 * s, 0.081 * s, 0.002 * s)
      } else o.scale.setScalar((dust ? 0.006 : 0.014) * s)
    },
    undefined,
    dust
  )
  k.ticks.push((t, phase) => {
    uniforms.time.value = t
    uniforms.power.value = phase * 0.2
  })
}

// Distinct working heads fit onto the common cast-iron equipment pedestal.
export function instrument(k: Kit, base: T.Group, id: JourneyId) {
  const p = surveys[id]
  const head = k.add(new T.Group(), [0, 1.6, 0], base)
  const brass = '#bd874b',
    steel = '#455661',
    tint = p.accent
  const z: V = [Math.PI * 0.5, 0, 0]
  switch (id) {
    case 'old-gate':
      for (const s of [-1, 1]) k.box([s * 0.31, -0.15, 0], [0.14, 0.42, 0.21], brass, undefined, head)
      for (let i = 0; i < 9; i++) {
        const a = i * Math.PI / 8
        k.box([0.31 * Math.cos(a), 0.31 * Math.sin(a) + 0.04, 0], [0.14, 0.116, 0.2],
          i === 4 ? tint : brass, [0, 0, a], head, i === 4)
      }
      break
    case 'star-deck':
      k.drum([0, 0, 0], 0.413, 0.422, 0.081, steel, 48, head, false, z)
      k.drum([0, 0, 0.05], 0.384, 0.384, 0.022, tint, 48, head, true, z)
      k.ticks.push((t, phase) => { head.rotation.y = 0.45 * Math.sin(t * 0.21) + phase * 0.17 })
      break
    case 'concert-stage':
      for (const x of [-0.33, -0.11, 0.11, 0.33]) {
        k.drum([x, 0, 0], 0.104, 0.1, 0.32, steel, 24, head, false, z)
        k.drum([x, 0, 0.17], 0.098, 0.098, 0.02, x < 0 ? tint : '#afdfff', 24, head, true, z)
      }
      k.box([0, -0.2, 0], [0.66, 0.23, 0.11], steel, undefined, head)
      k.ticks.push((t, phase) => { head.rotation.x = -0.27 + 0.1 * phase * Math.sin(t) })
      break
    case 'northern-lights':
    case 'kitchen':
    case 'museum-1970s':
      k.drum([0, 0, 0], 0.17, 0.39, 0.46, brass, 36, head)
      k.drum([0, -0.21, 0], 0.44, 0.44, 0.067, brass, 36, head)
      k.beam([0, -0.3, 0], [0, 0.26, 0], 0.072, steel, head)
      k.ticks.push((t, h) => {
        head.rotation.z = 0.14 * h * Math.sin(5 * t)
      })
      break
    case 'tidewatch':
    case 'cinder-gate':
    case 'star-ferry':
    case 'aurora-post': {
      const angle: V = id === 'tidewatch' ? [-Math.PI / 2, 0, 0] : [0, 0, 0]
      for (let i = -2; i <= 2; i++)
        k.ring([0, i * 0.069, 0], 0.39 - i * i * 0.021, 0.027, i === 0 ? tint : brass, angle, head, i === 0)
      if (id === 'aurora-post') k.drum([0, 0, 0], 0.05, 0.29, 0.73, tint, 3, head, true)
      k.ticks.push((t, h) => {
        head.rotation.y = t * 0.43
        head.rotation.z = Math.sin(t * 0.54) * h * 0.18
      })
      break
    }
    case 'observatory':
    case 'museum-1960s':
    case 'museum-1980s':
    case 'none':
    case 'gaussian-workshop':
      k.drum([0, 0, 0], 0.19, 0.21, 0.72, steel, 32, head, false, z)
      k.drum([0, 0, 0.366], 0.14, 0.14, 0.06, tint, 32, head, true, z)
      for (const x of [-0.19, 0.19]) k.drum([x, 0.24, -0.16], 0.18, 0.18, 0.061, brass, 32, head, false, z)
      break
    case 'museum-1990s':
    case 'workshop':
    case 'storm-orchard':
      for (let i = 0; i < 10; i++)
        k.beam([0, 0, 0], [Math.cos(i * 0.628) * 0.47, Math.sin(i * 0.628) * 0.47, 0], 0.022, brass, head)
      k.ring([0, 0, 0], 0.47, 0.047, steel, [0, 0, 0], head)
      k.ticks.push((t, h) => {
        head.rotation.z = t * (0.12 + h * 0.39)
      })
      break
    default:
      k.box([0, 0, 0], [0.94, 0.41, 0.58], steel, [0.32, 0, 0], head)
      for (let i = -4; i <= 4; i++)
        k.box([i * 0.087, 0.05, 0.312], [0.049, 0.07, 0.06], i % 2 ? tint : brass, undefined, head, true)
  }
}

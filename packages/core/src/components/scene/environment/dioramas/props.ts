import * as T from 'three'
import { worldPlans } from '../scenes/worlds'
import type { DioramaId } from '../environmentTypes'
import { fade, Kit, polar, pulse, tau, type V } from './kit'
import { duration, stories, type StoryFrame } from './stories'

function stand(k: Kit, id: DioramaId, [x, y, z]: V, accent: string, metal: string) {
  const at = (dy: number): V => [x, dy, z]
  if (id === 'tidewatch') {
    k.drum(at(.337),.135,.17,.674,'#453431',12)
    for (let i=0;i<8;i++) k.ring(at(.45+.023*i),.145,.012,i%2?'#95623e':'#af7f57')
    k.drum(at(.069),.185,.192,.12,'#27323a',16)
    k.beam([x-.217,.32,z],[x+.217,.32,z],.032,'#374458')
  } else if (id === 'aurora-post') {
    for(let i=0;i<3;i++){
      const point = (r: number, h: number): V => [x+r*Math.cos(i*tau/3),h,z+r*Math.sin(i*tau/3)]
      k.beam(point(.208,.01),point(.079,.676),.026,'#344149')
      k.beam(point(.112,.5),point(.072,.684),.036,'#d38444')
      k.drum(point(.211,.024),.039,.057,.04,'#272b37')
    }
    k.drum(at(.611),.128,.062,.145,'#343946',14)
  } else if (id === 'cinder-gate') {
    k.drum(at(.33),.137,.175,.632,'#655948',12)
    for (const h of [.048,.585]) {
      k.drum(at(h),.205,.226,.095,'#453e38',12)
      k.ring(at(h+.048),.192,.012,'#a5814a')
    }
    for (let j=0;j<12;j++) {
      const a=j*tau/12
      k.beam([x+.17*Math.sin(a),.095,z+.17*Math.cos(a)],[x+.137*Math.sin(a),.556,z+.137*Math.cos(a)],
        .021,'#807260')
    }
  } else if (id === 'star-ferry') {
    k.box(at(.312),[.286,.61,.26],'#1e2436')
    for(const side of [-1,1])k.box([x+side*.145,.344,z],[.047,.672,.32],'#8b94ab')
    for(let j=0;j<5;j++)k.box([x,.16+j*.042,z+.135],[.174,.014,.019],'#697487')
    k.box([x,.5,z+.136],[.14,.075,.019],'#122131')
    k.box([x,.51,z+.148],[.095,.011,.008],accent,undefined,k.root,true)
    k.box(at(.047),[.419,.093,.371],'#323443')
    k.box(at(.624),[.327,.092,.303],'#3d4153')
  } else {
    // The spindle is wired to the mill through the same copper windings.
    for(const dx of [-.135,.135]) for (const dz of [-.129,.129])
      k.box([x+dx,.326,z+dz],[.063,.652,.063],'#704938')
    k.drum(at(.33),.089,.089,.49,'#373139')
    for(let j=0;j<14;j++)k.ring(at(.14+j*.024),.098,.011,'#a4643a')
    k.box(at(.606),[.389,.086,.377],'#5e4939')
    k.box(at(.056),[.389,.084,.377],'#392c27')
  }
  k.drum(at(.665),.176,.157,.051,'#343436',16)
  k.drum(at(y - .182),.155,.155,.011,accent,18,k.root,true)
  k.drum(at(y - .15),.174,.159,.049,metal,18)
  k.shadow(at(0.011), 0.82, 0.83)
}

/** One prop per set. Both hands reach the same object as ownership changes.
 * The glow follows that transfer even if playback is scrubbed. */
export function storyProps(k: Kit, id: DioramaId) {
  const { start, socket } = stories[id]
  const metal = id === 'aurora-post' ? '#5086ab' : '#dc9b46'
  const accent = id === 'star-ferry' ? '#b2bbff' : id === 'storm-orchard' ? '#ffe784' : id === 'cinder-gate' ? '#ffd362' : id === 'tidewatch' ? '#5fffff' : '#92ffdf'
  stand(k, id, start, accent, metal)
  stand(k, id, socket, accent, metal)
  const prop = k.add(new T.Group(), start)
  prop.name = worldPlans[id].object
  if (id === 'storm-orchard') {
    k.drum([0, 0, 0], 0.063, 0.063, 0.32, '#f9d581', 12, prop)
    for (let i = -4; i <= 4; i++) {
      k.ring([0, i * 0.028, 0], 0.087, 0.015, '#db7430', undefined, prop, true)
    }
    for (const y of [-0.14, 0.14]) k.drum([0, y, 0], 0.12, 0.12, 0.02, '#5d493b', 12, prop)
  } else if (id === 'star-ferry') {
    for (let i = 0; i < 3; i++) k.ring([0, 0, 0], 0.147, 0.013, '#ffa851', [0, i, 0], prop)
    k.drum([0, 0, 0], 0.083, 0.083, 0.18, '#c3eeff', 6, prop, true)
  } else if (id === 'cinder-gate') {
    k.box([0, 0, 0], [0.31, 0.22, 0.045], '#ffe3aa', undefined, prop, true)
    for (const side of [-1, 1]) {
      k.beam([side * 0.145, 0.1, 0.027], [0, -0.025, 0.027], 0.009, '#863120', prop)
    }
    k.drum([0, -0.025, 0.03], 0.044, 0.044, 0.022, '#ee301e', 12, prop, false, [Math.PI / 2, 0, 0])
  } else if (id === 'tidewatch') {
    k.drum([0, 0, 0], 0.108, 0.11, 0.207, '#ccffff', 12, prop, true)
    for (const h of [-0.106, 0.106]) k.drum([0, h, 0], 0.127, 0.127, 0.044, '#ad441b', 10, prop)
    for (let i = 0; i < 4; i++) k.box(polar(i * tau / 4, 0.11, 0), [0.014, 0.24, 0.014], metal, undefined, prop)
    k.ring([0, 0.129, 0], 0.08, 0.014, metal, [0, 0, 0], prop)
  } else {
    k.drum([0, 0.102, 0], 0, 0.144, 0.205, '#8dfbff', 6, prop, true)
    k.drum([0, -0.06, 0], 0.144, 0.071, 0.116, '#3283ac', 6, prop)
    k.ring([0, 0, 0], 0.14, 0.013, metal, undefined, prop)
  }
  const glow = k.halo([0, 0.04, 0], 0.99, accent, 0.58, prop)
  const spot = k.add(new T.PointLight(accent, 0, 1.67), start)
  const shadows = [0, 1].map(() => k.shadow([0, 0.008, 0], 1.07, 0.57))
  // Place the remnants off the actors' approach to the socket.
  if (id === 'tidewatch') {
    for(let i=0;i<7;i++) k.ring([-1.82,.024+.043*i,2.85],.24+.016*Math.sin(i),.023,'#bc9367')
    k.ring([-1.74,.08,-1.35],.24,.065,'#bc4829')
  } else if (id === 'cinder-gate') {
    for(let i=0;i<16;i++) {
      const z = .79 + Math.sin(i*2.8)*.41
      k.box([2.51+.24*Math.cos(i*1.45),.01+.006*i,z],[.22,.006,.15],i%3 ? '#bbc4b7' : '#ca9757',[0,i*1.7,0])
    }
  } else if (id === 'storm-orchard') {
    for(let i=0;i<12;i++) k.drum([-1.87+.18*Math.cos(i*2.4),.06,-.91+i*.056],.05,.046,.097,i%2 ? '#b05c28' : '#a78b2a',12)
  } else if(id === 'aurora-post'){
    for(let i=0;i<4;i++) k.drum([-2.67+i*.17,.083,-1.58],.082,.084,1.22,'#b3c9d5',18,undefined,false,[Math.PI/2,0,0])
  } else {
    for(const x of [-2.67,2.65]) {
      k.drum([x,.075,-1.58],.29,.35,.15,'#405976',24)
      k.ring([x,.15,-1.58],.23,.015,'#89d8ff',undefined,undefined,true)
      k.drum([x,.31,-1.58],.08,.11,.32,'#869bac',20)
    }
  }
  // Activation lifts the letter into the portal. The other instruments stay locked in their sockets.
  const letter = new T.CatmullRomCurve3([new T.Vector3(...socket), new T.Vector3(0.63, 1.35, 1.1),
    new T.Vector3(0.25, 2, 0.36), new T.Vector3(0.48, 2.04, -3.75)])
  return ({ a, b, prop: at, effect, t, owner, exploring }: StoryFrame) => {
    shadows[0].position.set(a.x, 0.008, a.z)
    shadows[1].position.set(b.x, 0.008, b.z)
    prop.position.set(...at)
    const flight = !exploring && id === 'cinder-gate' ? fade(effect, 1.2, 3.22) : 0
    if (flight) letter.getPoint(flight, prop.position)
    prop.rotation.y = Math.sin(flight * Math.PI) * 0.66
    const strength = (1 - fade(flight, 0.82, 1)) * (1 - fade(t, duration - 1.1, duration - 0.31))
    prop.scale.setScalar(exploring ? 1 : strength * fade(t, 0, 0.45))
    prop.visible = prop.scale.x > 0.001
    glow.material.opacity = 0.32 + 0.19 * Math.sin(t * 4) + (owner === 'socket' ? 0.3 : 0)
    spot.position.copy(prop.position)
    spot.intensity = prop.scale.x * (0.28 + pulse(effect, 0, 0.5, 1.88, 2.8) * 1.48)
  }
}

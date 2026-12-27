import * as T from 'three'
import { fade, flat, fract, Kit, polar, pulse, tau, type V } from './kit'
import { elevation, scatter } from './terrain'
import { landmark } from './forge'
import { wetSurface } from './reflection'
import { pathThrough, trail } from './trail'
import { stories } from './stories'

const slate = '#253643'
const wood = '#675346'
const copper = '#cb7837'

function mill(k: Kit) {
  const tower = k.add(new T.Group(), [6.8, elevation(6.8,-19,'storm-orchard')-.11, -19])
  tower.scale.setScalar(1.96)
  // Stone courses, plaster, a repair gallery and a shingled cap.
  k.drum([0, 0.34, 0], 0.82, 0.94, 0.68, '#716668', 24, tower)
  k.drum([0, 1.48, 0], 0.51, 0.81, 1.74, '#e6c89e', 24, tower)
  for (let i = 0; i < 20; i++) {
    const a = i * tau / 20
    for (let j = 0; j < 4; j++) k.box(polar(a + j * 0.16, 0.9 - 0.026 * j, 0.09 + 0.158 * j),
      [0.264, 0.142, 0.099], k.pick(['#665561', '#94867b', '#857472']), [0, a + j * 0.16, 0], tower)
    k.box(polar(a, 0.857, 1.02), [0.031, 0.32, 0.036], wood, [0, a, 0], tower)
    if (i % 2) k.beam(polar(a, 0.67, 0.95), polar(a, 0.5, 2.29), 0.033, wood, tower)
  }
  k.drum([0, 0.83, 0], 0.937, 0.86, 0.115, wood, 24, tower)
  k.ring([0, 1.16, 0], 0.862, 0.024, copper, flat, tower)
  for (let i = 0; i < 6; i++) {
    const r = 0.8 - i * 0.125
    k.drum([0, 2.39 + 0.115 * i, 0], r - 0.14, r, 0.153, i % 2 ? '#263142' : '#324859', 20, tower)
    k.ring([0, 2.32 + 0.115 * i, 0], r, 0.018, copper, flat, tower)
  }
  k.beam([0, 2.88, 0], [0, 3.36, 0], 0.026, copper, tower)
  k.box([0.115, 3.24, 0], [0.24, 0.122, 0.024], '#ec682c', undefined, tower)
  for (let i = 0; i < 7; i++) {
    const a = i * tau / 7
    const window = k.add(new T.Group(), polar(a, 0.685, 1.54), tower)
    window.rotation.set(-0.135, a, 0, 'YXZ')
    k.box([0, 0, 0], [0.218, 0.354, 0.056], wood, undefined, window)
    k.box([0, 0.01, 0.035], [0.162, 0.261, 0.015], '#ffc069', undefined, window, true)
    for (const y of [-0.12, 0.01, 0.147]) k.box([0, y, 0.05], [0.208, 0.021, 0.04], wood, undefined, window)
  }
  k.box([0, 0.387, 0.88], [0.467, 0.76, 0.13], '#302630', undefined, tower)
  for (let i = -2; i <= 2; i++) k.box([0.077 * i, 0.35, 0.956], [0.071, 0.68, 0.031], wood, undefined, tower)
  for (const y of [0.13, 0.57]) k.box([0, y, 0.982], [0.423, 0.034, 0.021], copper, undefined, tower)
  const hub = k.add(new T.Group(), [0, 2.28, 1.05], tower)
  k.beam([0, 0, -0.65], [0, 0, 0.15], 0.097, copper, hub)
  for (let i = 0; i < 4; i++) {
    const wing = k.add(new T.Group(), [0, 0, 0], hub)
    wing.rotation.z = i * tau / 4
    k.box([0, 0.63, 0], [0.049, 1.27, 0.047], wood, undefined, wing)
    k.box([0.273, 0.79, 0], [0.024, 0.92, 0.033], copper, undefined, wing)
    for (let j = 0; j < 10; j++) {
      const y = 0.37 + 0.096 * j
      k.box([0.14, y, 0], [0.306, 0.019, 0.043], wood, undefined, wing)
      if (j < 9) k.box([0.137, y + 0.043, -0.008], [0.252, 0.082, 0.013],
        j === 7 ? '#d96b36' : '#f9dfaa', [0.25, 0, 0], wing)
    }
  }
  k.shadow([0.64, 0.013, -1.49], 3.55, 3.27)
  k.ticks.push((t, s) => { hub.rotation.z = 0.57 - t * 0.63 - tau * 2 * (fade(s, 1, 8.4) + Math.floor(t / 22)) })
}

function pearTree(k: Kit, x: number, z: number, height: number) {
  const tree = k.add(new T.Group(), [x, elevation(x,z)-.09, z])
  tree.scale.setScalar(height)
  const blades: number[] = [], greens: number[] = []
  // A terminal spray is made of actual thin leaves with slightly different
  // angles to the moonlight. Let fruit hang below the last fork.
  function shoot(base: V, angle: number, length: number, level: number) {
    const pitch = .41 + k.random() * .74
    const tip: V = [base[0]+Math.sin(angle)*length*Math.cos(pitch),base[1]+length*Math.sin(pitch),
      base[2]+Math.cos(angle)*length*Math.cos(pitch)]
    k.beam(base,tip,.0027*(level+1),wood,tree,.58)
    if(level){
      for (let j=0;j<3;j++) shoot(tip,angle-1.63+j*1.52+k.random()*.44,length*(.58+.151*k.random()),level-1)
      return
    }
    if(k.random()<.071) k.rock([tip[0],tip[1]-.023,tip[2]],[.013,.019,.013],'#b59a46',undefined,tree)
    for(let j=0;j<26;j++){
      const a=k.random()*tau, shade=.19+k.random()*.32
      const start=new T.Vector3(...tip).add(new T.Vector3(k.random()-.5,k.random()-.5,k.random()-.5).multiplyScalar(.126))
      const end=start.clone().add(new T.Vector3(Math.cos(a)*.067,.028-k.random()*.054,Math.sin(a)*.067))
      const mid=start.clone().lerp(end,.43)
      const side=new T.Vector3(-.023*Math.sin(a),.009,.023*Math.cos(a))
      for(const sign of [-1,1]){
        blades.push(...start.toArray(),...mid.clone().addScaledVector(side,sign).toArray(),...end.toArray())
        for(const light of [.25,.88,1])greens.push(shade*light*.43,shade*light*.59,shade*light*.21)
      }
    }
  }
  k.beam([0,0,0],[0,.32,0],.044,wood,tree,.58)
  for(let i=0;i<8;i++)shoot([0,.29+i*.021,0],2.4*i,.26,3)
  const canopy=new T.BufferGeometry()
  canopy.setAttribute('position',new T.Float32BufferAttribute(blades,3))
  canopy.setAttribute('color',new T.Float32BufferAttribute(greens,3))
  canopy.computeVertexNormals()
  k.add(new T.Mesh(canopy,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})),[0,0,0],tree)
}

function lanterns(k: Kit) {
  const lights = k.add(new T.Group(), [0, 0, 0])
  lights.name = 'Harvest lanterns'
  // Leave headroom for a second worker on the orchard side of the path.
  k.beam([.64,0,-1.5],[.64,2.92,-1.5],.045,wood)
  for (const side of [-1, 1]) {
    const x = side * 2.39
    k.beam([x, 0, 1.17], [x, 2.56, 1.17], 0.043, wood)
    const cord = pathThrough([x, 2.51, 1.17], [x, 2.47, 0], [side * 1.99, 2.65, -0.82], [0.64, 2.86, -1.5])
    for (let j = 0; j < 25; j++) {
      const at = cord.getPointAt(j / 25)
      k.beam(at.toArray(), cord.getPointAt((j + 1) / 25).toArray(), .007, slate)
      if (j % 3 || j === 24) continue
      const bulb = at.clone().add(new T.Vector3(0, -.126, 0)).toArray()
      k.beam(at.toArray(), bulb, .008, wood)
      k.drum([at.x, at.y - .073, at.z], .034,.031,.034, copper, 8)
      k.rock(bulb, [.043,.064,.043], '#824726')
      k.drum(bulb,.05,.05,.103, j % 2 ? '#ff8b39' : '#ffe583', 10, lights, true)
      k.halo(bulb,.56,'#ff9825',.89,lights)
    }
    k.add(new T.PointLight('#ff9b37', 3.7, 3.2), [side * 2.13, 1.94, 0.57], lights)
  }
  k.ticks.push((_, p) => { lights.visible = p > 2.93 && p < 9.56 })
}

function conductor(k: Kit) {
  const x = -2.32, z = -9.84, y = elevation(x,z)
  const size = .327
  landmark(k,'forge_lightning',[x,y,z],size)
  scatter(k,'namaqualand_cliff_01',[[x,y-.91,z,3.08,.3],[x-1.3,y-.71,z+.14,2.57,1.89]],'#838078')
  const tip: V = [x+.747*size,y+14.358*size,z-.245*size]
  const mast = k.add(new T.Group(), tip)
  k.beam([-1.38,0,-.86],[-1.38,1.64,-.86],.047,copper)
  for (let j=0;j<5;j++) k.ring([-1.38,1.58-j*.073,-.86],.116,.017,copper,flat)
  k.beam([-1.38,1.64,-.86],[x,y+1.43,z],.009,copper)
  const arc = pathThrough(stories['storm-orchard'].socket,[-1.38,1.64,-.86],[x,y+1.43,z],tip)
  const charge = trail(k, arc, '#ffbd68', 0.046, 0.49)
  const strike = k.add(new T.Group(), [0, 0, 0])
  const branch = (start: V, end: V, levels: number, width: number) => {
    const a = new T.Vector3(...start)
    const b = new T.Vector3(...end)
    if (!levels) return k.beam(start, end, width, width < .008 ? '#a0b5ed' : '#f2f9ff', strike, 0.83, true)
    const m = a.clone().lerp(b, 0.51)
    const d = a.distanceTo(b) * 0.34
    m.x += (k.random() - 0.5) * d
    m.y += (k.random() - 0.5) * d
    m.z += (k.random() - 0.5) * d
    branch(start, m.toArray(), levels - 1, width)
    branch(m.toArray(), end, levels - 1, width)
    if (levels === 4 && width > .008) {
      const sign=k.random()>.5?1:-1
      const length=.46+1.27*k.random()
      branch(m.toArray(),[m.x+sign*length,m.y+length*(k.random()-.49),m.z+.39],4,.004)
    }
  }
  const crown: V = [tip[0]+1.05,tip[1]+1.29,tip[2]-.62]
  branch([.74,11,-10.23],crown,6,.026)
  branch(crown,tip,6,.022)
  for (let i=0;i<11;i++) {
    const dx=(i%2?1:-1)*(1.44+4.4*k.random())
    branch(crown,[crown[0]+dx,crown[1]-2.83+4.27*k.random(),crown[2]+3.1*k.random()],6,.0082)
  }
  const bloom=k.halo(crown,7.6,'#a09bf9')
  const halo = k.halo(tip, 2.35, '#c2dfff')
  const flash = k.add(new T.PointLight('#badaff', 0, 16), [x,y+4.88,z-.91])
  k.ticks.push((_, p) => {
    charge(fade(p, 0, 1.91), pulse(p, 0, 0.27, 1.8, 2.04))
    const strength = pulse(p, 1.91, 2.14, 2.71, 3.43)
    strike.visible = strength > 0.18
    const flicker = strength*(.84+.16*Math.cos(p*21))
    halo.material.opacity = flicker
    bloom.material.opacity = .71*flicker
    flash.intensity = 57*flicker
  })
  k.particles(90, ['#fffaae', '#ffb140'], (m, i, _, s) => {
    const age = Math.max(0, s - 2.17 - fract(i * .61) * .67)
    m.position.set(tip[0] + .75 * Math.sin(i) * age, tip[1] + age * (Math.cos(i) - 1.85 * age), tip[2] + Math.cos(i * 26) * age)
    m.scale.set(.012, .05, .011).multiplyScalar(pulse(age, 0, .077, .63, 1.03))
  })
  return mast
}

export function stormOrchard(k: Kit) {
  wetSurface(k,false)
  // The harvest is packed under the trees, clear of the delivery route.
  for (const [x,z] of [[-1.78,-.034], [1.91,-.57], [2.29,.47]]) {
    for (let j = 0; j < 3; j++) {
      for (const side of [-1,1]) {
        k.box([x,.054+j*.103,z+side*.187],[.45,.087,.029],wood)
        k.box([x+side*.215,.054+j*.103,z],[.028,.087,.38],copper)
      }
    }
    for (let j = 0; j < 13; j++) k.rock([x+.133*Math.sin(32*j),.265+.03*Math.cos(j),z+.11*Math.sin(j)],
      [.066,.081,.062], j%3 ? '#f0c038' : '#bf6930')
  }
  // Small, concentric impact ripples in the low spots between wet stones.
  const drops = k.add(new T.InstancedMesh(new T.RingGeometry(.91,1,18),
    new T.MeshBasicMaterial({ color:'#afdbff',transparent:true,opacity:.46,depthWrite:false } ), 42),[0,.007,0])
  drops.frustumCulled = false
  const ripple = new T.Object3D()
  ripple.rotation.x = -Math.PI/2
  k.ticks.push(t => {
    for (let i = 0; i < drops.count; i++) {
      const age = fract(1.58*t + i*.614)
      ripple.position.set(...polar(i*2.4, 2.46*Math.sqrt((i+1)/drops.count),0))
      ripple.scale.setScalar(.102 * Math.sqrt(age) * (1-fade(age,.82,1)))
      ripple.updateMatrix()
      drops.setMatrixAt(i,ripple.matrix)
    }
    drops.instanceMatrix.needsUpdate = true
  })
  pearTree(k, -7.5, -2.82, 4.3)
  pearTree(k, -9.8, -8.4, 4.1)
  pearTree(k, 5.6, -2.5, 3.88)
  mill(k)
  lanterns(k)
  k.particles(545, ['#91b9cf', '#6a93b1', '#6283a2'], (m, i, t) => {
    const age = fract(i * 0.619 + t * 1.53)
    m.position.set(3.46 * Math.sin(i * 3) - age * 0.77, 4.95 * (1 - age), Math.cos(719 * i) * 2.85)
    m.rotation.z = -0.153
    m.scale.set(0.0014, 0.062 + 0.031 * Math.sin(i), 0.0014)
  })
  return conductor(k)
}

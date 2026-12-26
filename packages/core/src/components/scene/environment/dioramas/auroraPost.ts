import * as T from 'three'
import { Kit, fract, polar, pulse, tau } from './kit'
import { localVertex, noise } from './landscape'
import { wetSurface } from './reflection'
import { landmark } from './forge'
import { elevation } from './terrain'

function lodge(k: Kit) {
  const x = -6.9, z = -17.9
  const y = elevation(x,z,'aurora-post')
  const home = landmark(k,'forge_frost',[x,y-.1,z],1.83,-.27)
  k.box([0,-.17,0],[2.18,.36,1.56],'#362e32',undefined,home)
  for (const side of [-1,1]) k.halo([side*.57,.68,.94],1.53,'#ff8c39',.48,home)
  k.add(new T.PointLight('#ffad69',9,5.3),[x+.88,y+1.43,z+2.1])
  for(let i=0;i<11;i++){
    const puff=k.halo([0,0,0],1.7,'#8c9fac',.1)
    k.ticks.push(t=>{
      const a=fract(t*.145+i/11)
      puff.position.set(x+1.07+a*a*4.5,y+4.33+a*3.4,z-.12+Math.sin(i*4+a*6)*.17)
      puff.material.opacity=.12*Math.sin(a*Math.PI)
    })
  }
}

// A hexagonal prism with a chisel point. Give each facet its own brightness
// and carry the turquoise light from the heel to the very tip of the shard.
function crystal() {
  const positions: number[] = []
  const colors: number[] = []
  function vertex(i: number, height: number, brightness: number) {
    positions.push(...polar(tau * i / 6, height === 1 ? 0 : 1, height))
    const color = new T.Color(height === 1 ? '#92b8ca' : height ? '#54889e' : '#1c4359')
    colors.push(...color.multiplyScalar(brightness).toArray())
  }
  for (let i = 0; i < 6; i++) {
    const facing = [0.7, 0.22, 0.62, 0.9, 0.42, 1][i]
    for (const [j, h] of [[0, 0], [1, 0], [1, 0.75], [0, 0], [1, 0.75], [0, 0.75]]) {
      vertex(i + j, h, facing)
    }
    vertex(i, 0.75, 1.2 * facing)
    vertex(i + 1, 0.75, 1.2 * facing)
    vertex(i, 1, 1)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.computeVertexNormals()
  const facets = new T.ShaderMaterial({
    vertexColors: true, side: T.DoubleSide, transparent: true,
    vertexShader: `
      varying vec3 ice, local, n, eye;
      void main(){
        local = position;
        vec4 view = modelViewMatrix * instanceMatrix * vec4(position,1.);
        n = normalMatrix * transpose(inverse(mat3(instanceMatrix))) * normal;
        ice = color;
        eye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec3 ice, local, n, eye;
      ${noise}
      void main(){
        vec3 N = normalize(n);
        vec3 V = normalize(eye);
        float rim = pow(1. - abs(dot(N,V)), 3.);
        vec3 ray = refract(-V,faceforward(N,-V,N),.764);
        vec2 q = local.xy + ray.xy*.38;
        float veil = mist(q*vec2(1.8,11.));
        float seam = smoothstep(.69,.89,mist(q*vec2(13.,29.)));
        vec3 c = ice*(.12+.18*veil) + vec3(.04,.29,.4)*seam + vec3(.27,.47,.71)*rim*.71;
        c += vec3(.55,.8,1.)*pow(max(0.,dot(reflect(-V,N),normalize(vec3(-.29,.77,.48)))),24.);
        float crack = .009/(.022+abs(.54-mist(q*vec2(16.,73.)+veil*.4)));
        c += vec3(.24,.51,.67)*crack*crack + vec3(.038,.088,.124)*veil;
        gl_FragColor = vec4(c,.64+.34*rim);
        #include <colorspace_fragment>
      }`
  })
  return new T.InstancedMesh(g, facets, 79)
}

export function auroraPost(k: Kit) {
  lodge(k)
  wetSurface(k,true)
  const shards = k.add(crystal(), [.56, -.083, -3.68])
  shards.frustumCulled = false
  shards.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const shard = new T.Object3D()
  const reflection = k.add(new T.PointLight('#25daff', 0, 4.4), [.56, 1.13, -3.46])
  const glow = k.halo([.56, .56, -3.14], 3.73, '#43ffed')
  const front = { value: 0 }
  const frost = k.add(new T.Mesh(new T.CircleGeometry(1.53, 64), new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { front }, vertexShader: localVertex,
    fragmentShader: `varying vec3 local;
    uniform float front;
    ${noise}
    void main(){
      float r = length(local.xy);
      float a = atan(local.x,local.y);
      float branch = abs(cos(6.*a+mist(local.xy*8.)));
      float edge = r+.3*branch+.14*noise2(local.xy*22.);
      float ice = (1.-smoothstep(front-.12,front,edge))*(1.-smoothstep(1.29,1.53,r));
      gl_FragColor = vec4(mix(vec3(.07,.23,.65),vec3(.44,1.,1.),branch*branch),ice*.47);
      #include <colorspace_fragment>
    }`
  })), [.56, -.021, -3.68])
  frost.rotation.x = -Math.PI / 2
  k.ticks.push((_, s) => {
    const energy = pulse(s, 0.18, 3.53, 6.49, 9.65)
    front.value = 1.96 * energy
    reflection.intensity = energy * 2.6
    glow.material.opacity = energy * 0.17
    for (let i = 0; i < shards.count; i++) {
      const r = Math.sqrt(i / shards.count)
      const a = i * 2.4
      const size = 0.001 + pulse(s, 0.41 + 2.7 * r, 2.52 + 2.82 * r, 7.68 - r, 9.3 - r)
      const height = 3.72 * (1 - .82 * r) * (.75 + .31 * Math.cos(i * 15))
      shard.position.set(...polar(a, r * 2.09, 0))
      shard.position.x *= 2.35
      shard.scale.set(.24 - .164 * r, height, .24 - .164 * r).multiplyScalar(size)
      shard.rotation.set(0, a - Math.PI / 2, -.86 * r + .18*Math.cos(i*34), 'YXZ')
      shard.updateMatrix()
      shards.setMatrixAt(i, shard.matrix)
    }
    shards.instanceMatrix.needsUpdate = true
  })
  k.particles(430, ['#d7ffff', '#ffffff', '#acfaff'], (p, i, t, s) => {
    const age = fract(t * (0.084 + 0.008 * (i % 8)) + i * 0.626)
    const burst = i % 5 === 0
    if (burst) {
      const a = i * 2.4 + t * 1.7
      p.position.set(.56 + Math.sin(a) * 3.26, age * 3.6, -3.68 + Math.cos(a) * 1.23)
    } else {
      p.position.set(5.5 * Math.sin(i * 32) - 1.7 * age + 0.44, 4.2 - age * 5.45, 2.82 * Math.cos(i * 75 + age))
    }
    p.scale.setScalar((burst ? 0.012 * pulse(s, 0.66, 2, 6.3, 8.5) : 0.003 + 0.004 * fract(i * 0.79)) * Math.sin(Math.PI * age))
  })
}

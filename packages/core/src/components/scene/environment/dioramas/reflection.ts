import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import type { Kit } from './kit'
import { noise } from './landscape'

// One clipped camera per wet world. Never recurse through a second reflector
// or replace the stereo view in XR. The displacement lives in lake space.
export function wetSurface(k: Kit, ice: boolean) {
  const plane = new T.PlaneGeometry(ice ? 44 : 11, ice ? 25 : 9)
  const lake = new Reflector(plane, {
    textureWidth: ice ? 768 : 480, textureHeight: ice ? 480 : 300,
    multisample: 0, clipBias: .001,
    shader: {
      name: 'Ice and rain',
      uniforms: { color: { value: null }, textureMatrix: { value: null }, tDiffuse: { value: null }, time: { value: 0 } },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 hit;
        varying vec2 p;
        void main(){
          p = position.xy;
          hit = textureMatrix * vec4(position,1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time;
        varying vec4 hit;
        varying vec2 p;
        ${noise}
        void main(){
          vec2 uv = hit.xy/max(hit.w,.001);
          vec2 q = p*vec2(1.,1.7);
          float ripples = mist(q*vec2(2.,14.)+time*.38)-.5;
          float grit = mist(q*6.);
          float pool = mist(p*1.37+vec2(14.,9.))+.18*grit;
          #ifdef FROZEN
            float seam = abs(mist(p*1.26)+.021*grit-.53);
            float crack = (1.-smoothstep(.001,.005+fwidth(seam),seam))*grit;
            uv += vec2(grit-.5,ripples)*.009;
            vec3 mirror = texture2D(tDiffuse,uv).rgb;
            vec3 c = mirror * vec3(.43,.69,.85) + vec3(.035,.085,.126)*grit;
            c += vec3(.23,.48,.58)*(.22*crack+smoothstep(.72,1.,pool)*grit);
            gl_FragColor = vec4(c,1.);
          #else
            float wet = smoothstep(.46,.65,pool)*smoothstep(.0,1.,4.5-abs(p.y));
            uv += vec2(grit-.5,ripples)*.016;
            vec3 c = vec3(.012,.02,.034)+texture2D(tDiffuse,uv).rgb*.48;
            gl_FragColor = vec4(c,wet*.81);
          #endif
          #include <colorspace_fragment>
        }`
    }
  })
  const material = lake.material as T.ShaderMaterial
  material.defines = { FROZEN: ice }
  material.transparent = !ice
  material.depthWrite = ice
  lake.name = ice ? 'Lake ice' : 'Orchard puddles'
  lake.rotation.x = -Math.PI/2
  const draw = lake.onBeforeRender
  lake.onBeforeRender = function (...args) {
    if (!args[0].xr?.isPresenting && args[0] instanceof T.WebGLRenderer) draw.apply(this, args)
  }
  k.add(lake, ice ? [0,-.038,-8] : [0,.002,0])
  k.ticks.push(t => { material.uniforms.time.value = t })
  k.cleanup.push(() => lake.getRenderTarget().dispose())
}

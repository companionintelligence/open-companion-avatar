import * as T from 'three'
import { DIORAMAS, type DioramaId } from '../environmentTypes'
import { worldPlans } from '../scenes/worlds'
import { elevation } from './ground'
import type { Kit } from './kit'

// The survey station is a second destination, away from the story's two work surfaces.
// The director flips the switch at the end of its reach, independently of the story clock.
export function fieldLight(k: Kit, id: DioramaId) {
  const [x,z] = worldPlans[id].survey
  const { accent } = DIORAMAS[id]
  const base = k.add(new T.Group(), [x,elevation(x,z,id),z])
  base.name = 'Searchlight'
  const metal = '#394455'
  const trim = id === 'star-ferry' ? '#e7e8ea' : '#c99452'
  for (const angle of [0,2.094,4.189]) {
    const dx = .34*Math.cos(angle), dz = .34*Math.sin(angle)
    const y = elevation(x+dx,z+dz,id)-base.position.y
    k.beam([dx,y,dz],[0,.92,0],.027,metal,base)
    k.drum([dx,y+.025,dz],.042,.064,.065,metal,10,base)
    k.beam([dx*.66,.33+y*.66,dz*.66],[0,.43,0],.013,trim,base)
  }
  k.drum([0,.88,0],.104,.082,.28,metal,16,base)
  k.drum([0,1,0],.12,.12,.056,trim,16,base)
  const mount = k.add(new T.Group(), [0,1.07,0],base)
  const beam = k.add(new T.Group(), [0,0,-.3],mount)
  beam.name = 'Searchlight beam'
  const across: [number,number,number] = [Math.PI/2,0,0]
  k.drum([0,.13,0],.23,.19,.43,metal,28,mount,false,across)
  for (const dz of [-.21,-.15,.17]) k.ring([0,.13,dz],.217,.018,trim,[0,0,0],mount)
  k.drum([0,.13,-.225],.19,.19,.02,'#aebdc0',28,mount,false,across)
  k.halo([0,.13,.24],.24,accent,.8,mount)
  k.halo([0,.13,-.03],1.98,accent,.91,beam)
  const lamp = k.add(new T.SpotLight(accent,65,17,.205,.65), [0,.13,0],beam)
  lamp.target = k.add(new T.Object3D(), [0,.13,-6],beam)
  const cone = k.add(new T.Mesh(new T.CylinderGeometry(.15,1.17,7,32,1,true),
    new T.ShaderMaterial({
      uniforms: { tint: { value: new T.Color(accent) } },
      vertexShader: `
        varying float light;
        void main() {
          vec4 eye = modelViewMatrix * vec4(position, 1.);
          float facing = abs(dot(normalize(normalMatrix * normal), normalize(-eye.xyz)));
          light = pow(uv.y, 2.) * smoothstep(0., .5, facing);
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        uniform vec3 tint;
        varying float light;
        void main() {
          gl_FragColor = vec4(tint, .18 * light);
          #include <colorspace_fragment>
        }`,
      blending:T.AdditiveBlending, transparent:true, depthWrite:false, side:T.DoubleSide
    })),[0,.13,-3.5],beam)
  cone.raycast = () => {}
  cone.rotation.x = Math.PI/2
  beam.visible = false
  return (seconds: number, active: boolean) => {
    beam.visible = active
    mount.rotation.y = Math.atan2(x,z) + (active ? .7*Math.sin(seconds*.74) : 0)
    mount.rotation.x = active ? -.12 : 0
  }
}

import * as T from 'three'
import { Kit, type V } from './kit'

export const pathThrough = (...points: V[]) =>
  new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)))

/** A travelling segment of a tube. Parameterising by distance keeps the tail
 * behind the head through a turn and makes it reversible without frame history. */
export function trail(k: Kit, path: T.Curve<T.Vector3>, color: string, radius: number, length: number) {
  const uniforms = {
    tint: { value: new T.Color(color) }, head: { value: 0 },
    size: { value: length }, strength: { value: 0 }
  }
  const mesh = k.add(new T.Mesh(new T.TubeGeometry(path, 96, radius, 6), new T.ShaderMaterial({
    uniforms, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `
      uniform float head, size;
      varying float brightness;
      void main() {
        float age = (head - uv.x) / size;
        brightness = 1. - age;
        vec3 p = position - normal * ${radius.toFixed(5)} * clamp(age,0.,1.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      varying float brightness;
      uniform vec3 tint;
      uniform float strength;
      void main() {
        if (brightness > 1. || brightness <= 0.) discard;
        gl_FragColor = vec4(tint, strength * brightness);
        #include <colorspace_fragment>
      }`
  })), [0, 0, 0])
  return (progress: number, strength: number) => {
    mesh.visible = strength > 0.001
    uniforms.head.value = progress
    uniforms.strength.value = strength
  }
}

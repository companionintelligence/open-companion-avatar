import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import {
  ClampToEdgeWrapping,
  Color,
  CustomBlending,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MaxEquation,
  Mesh,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
  type WebGLRenderer
} from 'three'
import { useContextReturns } from '../../../rendering/useContextReturns'
import { NOISE } from '../shaderKit'

/**
 * A picture that the graphics card draws once, when the scene opens: tens of thousands of strokes take it no time, and
 * nothing has to be sent over the network. It has smaller copies of itself, so it stays calm where one looks along it.
 */
export interface Plate {
  /** Dots across and up. */
  dots: readonly [number, number]
  /** What of the lake it shows, metres: its first corner, and how large that is. */
  from: readonly [number, number]
  size: readonly [number, number]
  /** Whether it goes on beyond its edges with what is at the other one. */
  repeats?: boolean
  /**
   * Strokes, ten numbers each: from x, z to x, z in metres. Half as wide as its core is, and as the soft light round it
   * is. How bright. 0, or 1 for a bubble, or 2 for a feather, which is as wide as its core and has a barb every so many
   * metres instead of the soft light. And a number for each of its ends, such as when the frost gets there.
   */
  strokes?: () => number[]
  /** GLSL that says what each place is, instead of strokes: `vec4 plate(vec2 at)`, 0 to 1 each way. */
  code?: string
}

const strokeCode = {
  vertex: /* glsl */ `
    attribute vec4 ends, how;
    attribute vec2 marks;
    uniform vec2 from, size;
    uniform float dot_;
    varying vec2 at;
    flat varying vec4 run, own;
    flat varying vec2 mark;
    void main() {
      vec2 again = REPEATS == 1 ? vec2(float(gl_InstanceID % 3), float((gl_InstanceID / 3) % 3)) - 1.0 : vec2(0.0);
      vec2 along = ends.zw - ends.xy;
      along = dot(along, along) > 0.0 ? normalize(along) : vec2(1.0, 0.0);
      float reach = max(how.x * 1.3, how.y) + dot_ * 1.5;
      at = mix(ends.xy, ends.zw, position.x * 0.5 + 0.5);
      at += (along * position.x + vec2(-along.y, along.x) * position.y) * reach;
      run = ends;
      own = how;
      mark = marks;
      gl_Position = vec4((at + again * size - from) / size * 2.0 - 1.0, 0.0, 1.0);
    }`,
  /** Red is its core, green the light round it, blue are bubbles, alpha the number of the place. The largest stays. */
  fragment: /* glsl */ `
    uniform float dot_;
    varying vec2 at;
    flat varying vec4 run, own;
    flat varying vec2 mark;
    ${NOISE}
    void main() {
      vec2 along = run.zw - run.xy, off = at - run.xy;
      float t = clamp(dot(off, along) / max(dot(along, along), 1e-9), 0.0, 1.0);
      float away = length(off - along * t);
      if (own.w > 1.5) {
        // A rib, and barbs that leave it at sixty degrees to both sides, some of them shorter than others.
        float long_ = length(along);
        along /= long_;
        float aside = dot(off, vec2(-along.y, along.x)), out_ = abs(aside), root = dot(off, along) - out_ * 0.577;
        float share = root / long_;
        if (share < 0.0 || share > 1.0) discard;
        float barb = floor(root / own.y), short_ = hash12(vec2(barb + mark.x * 997.0, aside < 0.0 ? 3.0 : 7.0));
        float wide = own.x * (1.0 - 0.5 * short_) * pow(1.0 - share, 0.6) * smoothstep(-0.05, 0.2, share);
        float inside = clamp((wide - out_) / dot_ + 0.5, 0.0, 1.0);
        float line = abs(fract(root / own.y) - 0.5) * own.y * 0.866;
        float barbs = inside * clamp((dot_ * 0.5 - line) / dot_ + 0.5, 0.0, 1.0);
        float ribs = max(clamp(1.0 - out_ / dot_, 0.0, 1.0) * 0.8, barbs * 0.75);
        float fill = inside * (1.0 - 0.5 * out_ / max(wide, 1e-4)) * 0.8;
        float when = mix(mark.x, mark.y, share) - out_ * 0.2;
        gl_FragColor = vec4(ribs * own.z, fill * own.z, 0.0, max(ribs, fill) > 0.0 ? when : 0.0);
        return;
      }
      if (own.w > 0.5) {
        // Milky, with a brighter rim that is not quite round.
        float way = atan(off.y, off.x);
        float rim = own.x * (1.0 + 0.14 * sin(way * 3.0 + mark.x * 6.3) + 0.08 * sin(way * 7.0 - mark.x * 9.0));
        float milk = clamp((rim - away) / dot_ + 0.5, 0.0, 1.0) * (0.55 + 0.45 * pow(min(away / rim, 1.0), 3.0));
        gl_FragColor = vec4(0.0, 0.0, milk * own.z, 0.0);
        return;
      }
      float half_ = max(own.x, dot_ * 0.5);
      float core = clamp((half_ - away) / dot_ + 0.5, 0.0, 1.0) * min(own.x / (dot_ * 0.5), 1.0);
      float round = max(1.0 - away / own.y, 0.0);
      float when = max(core, round) > 0.0 ? mix(mark.x, mark.y, t) : 0.0;
      gl_FragColor = vec4(core * own.z, round * round * own.z, 0.0, when);
    }`
}

const plateCode = {
  vertex: /* glsl */ `
    varying vec2 at;
    void main() {
      at = position.xy * 0.5 + 0.5;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragment: (code: string) => /* glsl */ `
    varying vec2 at;
    ${NOISE}
    /** Soft noise that repeats after \`period\` cells, and the same with four finer ones on it. */
    float cellAt(vec2 i, vec2 period, float seed) { return hash12(mod(i, period) + seed * 7.31); }
    float softly(vec2 p, vec2 period, float seed) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(
        mix(cellAt(i, period, seed), cellAt(i + vec2(1, 0), period, seed), f.x),
        mix(cellAt(i + vec2(0, 1), period, seed), cellAt(i + vec2(1, 1), period, seed), f.x), f.y);
    }
    float roughly(vec2 p, vec2 period, float seed) {
      float sum = 0.0, share = 0.5;
      for (int k = 0; k < 5; k++) {
        sum += share * softly(p, period, seed + float(k));
        p *= 2.0;
        period *= 2.0;
        share *= 0.5;
      }
      return clamp((sum / 0.969 - 0.5) * 1.8 + 0.5, 0.0, 1.0);
    }
    ${code}
    void main() { gl_FragColor = plate(at); }`
}

function etch(gl: WebGLRenderer, target: WebGLRenderTarget, { dots, from, size, repeats, strokes, code }: Plate) {
  const plane = new PlaneGeometry(2, 2)
  const geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.setAttribute('position', plane.getAttribute('position'))
  geometry.instanceCount = 1
  if (strokes) {
    const all = new Float32Array(strokes())
    const again = repeats ? 9 : 1
    const buffer = new InstancedInterleavedBuffer(all, 10, again)
    geometry.setAttribute('ends', new InterleavedBufferAttribute(buffer, 4, 0))
    geometry.setAttribute('how', new InterleavedBufferAttribute(buffer, 4, 4))
    geometry.setAttribute('marks', new InterleavedBufferAttribute(buffer, 2, 8))
    geometry.instanceCount = (all.length / 10) * again
  }
  const material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    defines: { REPEATS: repeats ? 1 : 0 },
    uniforms: {
      from: { value: new Vector2(...from) },
      size: { value: new Vector2(...size) },
      dot_: { value: size[0] / dots[0] }
    },
    vertexShader: code ? plateCode.vertex : strokeCode.vertex,
    fragmentShader: code ? plateCode.fragment(code) : strokeCode.fragment
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.add(mesh)
  const before = gl.getRenderTarget()
  const [empty, alpha] = [gl.getClearColor(new Color()), gl.getClearAlpha()]
  const { autoClear } = gl
  const { enabled } = gl.xr
  gl.xr.enabled = false
  gl.autoClear = false
  gl.setRenderTarget(target)
  gl.setClearColor(0, 0)
  gl.clear()
  gl.render(scene, new OrthographicCamera())
  gl.setRenderTarget(before)
  gl.setClearColor(empty, alpha)
  gl.autoClear = autoClear
  gl.xr.enabled = enabled
  plane.dispose()
  geometry.dispose()
  material.dispose()
}

/** The picture of a plate, for shaders. It is drawn before the scene is, and again if the system took it away. */
export function useEtching(plate: Plate): IUniform<Texture> {
  const gl = useThree((state) => state.gl)
  const returns = useContextReturns()
  const target = useMemo(() => {
    const target = new WebGLRenderTarget(...plate.dots, {
      depthBuffer: false,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      anisotropy: 8
    })
    target.texture.wrapS = target.texture.wrapT = plate.repeats ? RepeatWrapping : ClampToEdgeWrapping
    return target
  }, [plate])
  useLayoutEffect(() => etch(gl, target, plate), [gl, target, plate, returns])
  useEffect(() => () => target.dispose(), [target])
  return useMemo(() => ({ value: target.texture }), [target])
}

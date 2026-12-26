import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Data3DTexture,
  LinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  Vector3,
  WebGLRenderTarget,
  type ArrayCamera,
  type Camera,
  type IUniform,
  type Texture,
  type WebGLRenderer
} from 'three'
import { startShaders } from '../../../rendering/startShaders'
import { useContextReturns } from '../../../rendering/useContextReturns'
import { sceneTime } from '../../levels'
import { usePictures } from '../../pictures'
import { behindAvatar, showMaterial, untouched } from '../shaderKit'
import { EYE, LIGHT } from './lightKit'
import { depthAt, foot, half, PLUME, type Reach } from './plume'
import { firstFountain, lamps, type Rig } from './rig'
import type { Switch } from './switches'

/** 64 slices of a cube of round billows, side by side. The cube repeats. */
const pictures = ['/assets/environments/concert-stage/show-smoke.webp']
const cells = 64

/** The billows as a volume. Beside each value is which way it rises, so that a look at it also says how it is lit. */
function billowVolume(sheet: Texture): Data3DTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = cells * 8
  const pen = canvas.getContext('2d', { willReadFrequently: true })!
  pen.drawImage(sheet.image as CanvasImageSource, 0, 0)
  const seen = pen.getImageData(0, 0, canvas.width, canvas.height).data
  const value = new Uint8Array(cells ** 3)
  for (let z = 0, k = 0; z < cells; z++)
    for (let y = 0; y < cells; y++) {
      const row = (((z >> 3) * cells + y) * canvas.width + (z & 7) * cells) * 4
      for (let x = 0; x < cells; x++) value[k++] = seen[row + x * 4]
    }
  // A quarter of a million places: the page waits for this, so the loop makes nothing but numbers.
  const data = new Uint8Array(cells ** 3 * 4)
  const wrap = cells - 1
  const rowAt = (y: number, z: number) => ((z & wrap) * cells + (y & wrap)) * cells
  for (let z = 0, k = 0; z < cells; z++)
    for (let y = 0; y < cells; y++) {
      const row = rowAt(y, z)
      const [above, below, ahead, behind] = [rowAt(y + 1, z), rowAt(y - 1, z), rowAt(y, z + 1), rowAt(y, z - 1)]
      for (let x = 0; x < cells; x++, k += 4) {
        data[k] = value[row + x]
        data[k + 1] = 128 + (value[row + ((x + 1) & wrap)] - value[row + ((x - 1) & wrap)]) / 2
        data[k + 2] = 128 + (value[above + x] - value[below + x]) / 2
        data[k + 3] = 128 + (value[ahead + x] - value[behind + x]) / 2
      }
    }
  const volume = new Data3DTexture(data, cells, cells, cells)
  volume.format = RGBAFormat
  volume.wrapS = volume.wrapT = volume.wrapR = RepeatWrapping
  volume.minFilter = volume.magFilter = LinearFilter
  volume.needsUpdate = true
  return volume
}

/**
 * A skin close round both plumes with all their billows: only what is seen through it is worked out. It is a tube along
 * the middle of the arch, as wide on each side as it must be there. `way` is where the teal smoke goes. The pink goes
 * the other way.
 *
 * Whoever stands in the smoke sees no skin before the smoke around him. For that there is one triangle more, which
 * fills the view and has no `way`.
 */
function hull(): BufferGeometry {
  const [rings, sides] = [44, 18]
  const points: number[] = []
  const ways: number[] = []
  for (let i = 0; i <= rings; i++) {
    const turn = (Math.PI * i) / rings
    const along = Math.min(turn, Math.PI - turn) / (Math.PI / 2)
    const out = new Vector3(Math.cos(turn) / half, Math.sin(turn) / 2, 0).normalize()
    const [x, y, z] = [half * Math.cos(turn), foot + 2 * Math.sin(turn), -2.2 - 1.31 * along]
    for (let k = 0; k <= sides; k++) {
      const round = (k / sides) * Math.PI * 2
      const [dx, dy, dz] = [out.x * Math.cos(round), out.y * Math.cos(round), Math.sin(round)]
      let r = 1.7
      while (r > 0.05 && depthAt(x + dx * r, y + dy * r, z + dz * r, 1.6) < -0.05) r -= 0.03
      r += 0.03
      points.push(x + dx * r, y + dy * r, z + dz * r)
      ways.push(-out.y, out.x, 0)
    }
  }
  const quads: number[][] = []
  for (let i = 0; i < rings; i++) {
    const ring: number[] = []
    for (let k = 0; k < sides; k++) {
      const [a, b] = [i * (sides + 1) + k, (i + 1) * (sides + 1) + k]
      ring.push(a, b, a + 1, a + 1, b, b + 1)
    }
    quads.push(ring)
  }
  const first = points.length / 3
  const view = [first, first + 1, first + 2]
  points.push(-1, -1, 0, 3, -1, 0, -1, 3, 0)
  ways.push(...Array<number>(9).fill(0))
  // Far leg first, whichever side one stands on.
  const fromRight = quads.flat()
  const fromLeft = [...quads].reverse().flat()
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geometry.setAttribute('way', new BufferAttribute(new Float32Array(ways), 3))
  geometry.setIndex([...fromRight, ...view, ...fromLeft, ...view])
  geometry.setDrawRange(0, fromRight.length)
  geometry.userData.part = fromRight.length
  return geometry
}

/**
 * For vertex shaders: where a corner is. The triangle that fills the view is 0.6 m ahead of the eye, so that a hand is
 * seen before the smoke.
 */
const CORNER = /* glsl */ `
attribute vec3 way;
vec3 corner() {
  if (way != vec3(0.0)) return position;
  vec2 lens = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  vec3 ahead = vec3((position.xy + projectionMatrix[2].xy) / lens, -1.0) * 0.6;
  return (inverse(modelViewMatrix) * vec4(ahead, 1.0)).xyz;
}
`

/** How fast the billows go along their way, metres a second. */
const flow = 0.4

/**
 * On a phone the smoke is worked out into a small picture of its own, some times a second, and what the visitor sees is
 * that picture on the skin of the smoke. It is soft by nature, so nobody can tell. Between two pictures it is carried
 * on along its way, and it stays where it is when the camera turns.
 */
class SmallPicture {
  readonly target = new WebGLRenderTarget(8, 8, { depthBuffer: false })
  /** From the scene to where it is on the picture, and how long ago the picture was taken. */
  readonly seen: IUniform<Matrix4> = { value: new Matrix4() }
  readonly late: IUniform<number> = { value: 0 }
  private readonly from = new Matrix4()
  private readonly clear = new Color()
  /** Sees all that the two eyes of a headset see. */
  private readonly bothEyes = new PerspectiveCamera()
  private taken = -1

  constructor() {
    this.bothEyes.matrixAutoUpdate = this.bothEyes.matrixWorldAutoUpdate = false
  }

  /** Takes a new picture if it is time for one. `now` when the smoke is on the move or anything else is. */
  take(gl: WebGLRenderer, camera: Camera, smoke: Scene, now: boolean): void {
    const time = sceneTime.value
    this.late.value = time - this.taken
    const turned = camera.matrixWorld.elements.some((n, i) => Math.abs(n - this.from.elements[i]) > 2e-4)
    // The camera of a headset is one for each eye. They share the canvas, and one picture does for both.
    const { cameras } = camera as Partial<ArrayCamera>
    const { width, height } = gl.domElement
    const [w, h] = [Math.ceil((width * 0.5) / (cameras?.length || 1)), Math.ceil(height * 0.5)]
    const resized = this.target.width !== w || this.target.height !== h
    if (!now && !turned && !resized && this.taken >= 0 && this.late.value >= 0 && this.late.value < 1 / 15) return
    if (resized) this.target.setSize(w, h)
    const [before, alpha, { enabled }] = [gl.getRenderTarget(), gl.getClearAlpha(), gl.xr]
    gl.getClearColor(this.clear)
    gl.setClearColor(0, 0)
    gl.setRenderTarget(this.target)
    // Where the bloom is, three.js no longer clears by itself.
    gl.clear()
    // With a headset's camera three.js would draw once for each eye, into its own part of the picture. So a plain one
    // takes it. While XR is on, three.js would go back to the headset's.
    let view = camera
    if (cameras) {
      view = this.bothEyes
      view.matrixWorld.copy(camera.matrixWorld)
      view.matrixWorldInverse.copy(camera.matrixWorldInverse)
      view.projectionMatrix.copy(camera.projectionMatrix)
      view.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
    }
    gl.xr.enabled = false
    gl.render(smoke, view)
    gl.xr.enabled = enabled
    gl.setRenderTarget(before)
    gl.setClearColor(this.clear, alpha)
    this.from.copy(camera.matrixWorld)
    this.seen.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.taken = time
    this.late.value = 0
  }

  /** The graphics context that held the picture was lost. */
  forget() {
    this.taken = -1
  }

  dispose() {
    this.target.dispose()
  }
}

const eye = new Vector3()

/**
 * Two plumes of coloured smoke that roll in from both sides and fold into each other over the riser.
 *
 * The smoke is a formula: an arch that gets thicker, with billows from the picture that are carried along it. A ray
 * goes through it in a few steps, long ones where there is none and short ones at its skin, so that few are enough. How
 * it is lit is worked out once, for the skin that was found.
 */
export function Plumes({
  small,
  rig,
  reach,
  puff,
  level,
  work
}: {
  small?: boolean
  rig: Rig
  reach: Reach
  puff: Switch
  level: IUniform<number>
  work: IUniform<number>
}) {
  const [sheet] = usePictures(pictures, 'as in models')
  /**
   * How much longer the steps are than on a screen: a headset has two pictures to draw, and many more a second. The
   * small picture is one for both eyes, and needs no more than on a phone.
   */
  const wideStep = useMemo<IUniform<number>>(() => ({ value: 1 }), [])
  const { geometry, material, volume, cards } = useMemo(() => {
    const volume = billowVolume(sheet)
    // From where to where it gets thick. The coarse steps of a phone need a softer skin, which begins further out.
    const [skin, soft] = small ? ['-0.08, 0.22', '0.08'] : ['-0.02, 0.2', '0.0']
    // How long the steps are: at least and at most between the billows, and in the smoke.
    const [nearSkin, inside] = small ? ['0.08, 0.22', '0.08'] : ['0.04, 0.15', '0.05']
    // The later ones get longer, above all where nothing was found yet. Else a look along a plume would come to its
    // last step in there, and leave a gap.
    const longer = small ? '0.2 * max(float(i) - 5.0, 0.0)' : '0.1 * max(float(i) - 10.0, 0.0)'
    /** How far billows of this size have gone. */
    const drift = (size: number) => `vec3(${(flow * size).toFixed(4)}, 0.0, 0.0) * time`
    // The smallest billows: how small, how rough, and how much darker it is between them.
    const [least, roughness, dark] = small ? [1.2, '2.2', '0.2'] : [2.4, '1.1', '0.1']
    const material = showMaterial({
      uniforms: {
        billows: { value: volume },
        time: sceneTime,
        wideStep,
        reach,
        work,
        from: rig.from,
        aim: rig.aim,
        tint: rig.tint
      },
      vertexShader: /* glsl */ `
        uniform float time;
        centroid varying vec3 place;
        varying vec3 eye;
        varying vec2 roll;
        varying float around;
        ${EYE}
        ${CORNER}
        void main() {
          place = corner();
          around = way == vec3(0.0) ? 1.0 : 0.0;
          eye = eyeInScene();
          roll = vec2(cos(time * 0.17 + 1.5), sin(time * 0.17 + 1.5));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D billows;
        uniform float time, wideStep, work;
        uniform vec3 from[${lamps}], aim[${lamps}], tint[${lamps}];
        centroid varying vec3 place;
        varying vec3 eye;
        varying vec2 roll;
        varying float around;
        ${LIGHT}
        ${PLUME}

        /** The smoke in full light, and where hardly any light gets to it. */
        const vec3 pink = vec3(1.0, 0.1, 0.4), teal = vec3(0.045, 0.62, 0.74);
        const vec3 pinkShade = vec3(0.5, 0.02, 0.36), tealShade = vec3(0.01, 0.2, 0.42);
        /** What the two are together. Mixed as numbers it would be grey. */
        const vec3 both = vec3(0.34, 0.1, 0.6), bothShade = vec3(0.25, 0.11, 0.39);

        /**
         * How deep a place is in one plume with its billows, how deep without them, and how deep it would be in the
         * highest of them. How thick the smoke is there, how far the billow stands out, and the slope of its skin.
         */
        struct Look { float depth; float core; float most; float thick; float lump; vec3 slope; };
        const Look nothing = Look(-1.0, -1.0, -1.0, 0.0, 0.0, vec3(0.0));

        /** Rolls about the middle line of a plume. */
        mat2 rolled(float side) { return mat2(roll.x, roll.y * side, -roll.y * side, roll.x); }
        /** Where a place is among the billows. They roll, and near the machine they are smaller. */
        vec3 among(Course c, float side) {
          vec3 at = vec3(c.along * 3.64, rolled(side) * c.off * mix(2.4, 1.0, smoothstep(0.0, 0.55, c.along)));
          at.yz += side * vec2(0.37, 0.71);
          return at;
        }

        Look lookAt(vec3 p, float side) {
          Look here = nothing;
          Course c = courseAt(p, side);
          // Past the middle it is a veil, without heavy billows that would tear off.
          float veil = smoothstep(0.84, 1.3, c.along);
          float swell = c.wide * (0.62 - 0.34 * veil) + 0.015;
          here.core = c.depth;
          here.depth = here.most = c.depth + swell * 0.95 + ${soft};
          if (here.most < 0.0) return here;
          // The billows go along with the smoke.
          vec3 at = among(c, side);
          vec4 large = textureLod(billows, at * 0.46 - ${drift(0.46)}, 0.0);
          here.lump = large.r;
          vec3 rise = large.gba - 0.5;
          ${
            small
              ? ''
              : `vec3 gone = ${drift(1.27)} + vec3(0.0, 0.05 * side, 0.09) * time;
          vec4 fine = textureLod(billows, at * 1.27 - gone + 0.31, 0.0);
          here.lump = here.lump * 0.74 + fine.r * 0.26;
          rise += (fine.gba - 0.5) * 0.6;`
          }
          here.depth = c.depth + swell * (here.lump - 0.5) * 2.0;
          here.thick = (1.0 - 0.88 * veil) * smoothstep(0.0, 0.05, c.wide);
          float r = length(c.off), ahead = clamp(0.5 + (c.wide - r - c.front) / 0.6, 0.0, 1.0);
          vec2 across = c.off / max(r, 0.02) * (1.0 - ahead) - rise.yz * rolled(side) * 5.0;
          float on = ahead - rise.x * 5.0;
          here.slope = vec3(across.x * c.outward + on * side * vec2(-c.outward.y, c.outward.x), across.y);
          return here;
        }

        /** How far it is through the smoke from a place in a plume, without billows, in one direction. */
        float through(Course c, vec3 way) {
          float b = c.off.x * dot(way.xy, c.outward) + c.off.y * way.z;
          return sqrt(max(c.wide * c.wide * 1.15 - dot(c.off, c.off) + b * b, 0.0)) - b;
        }

        /**
         * The light of one plume, for the skin that was found of it, and how far it has taken on the colour of the
         * other.
         */
        vec3 lit(vec3 p, vec3 slope, float lump, float side, float mixed) {
          Course c = courseAt(p, side);
          // The smallest billows are only painted on.
          vec4 fine = textureLod(billows, among(c, side) * ${least.toFixed(1)} - ${drift(least)} + 0.17, 0.0);
          vec3 rough = (fine.gba - 0.5) * ${roughness};
          rough.yz = rough.yz * rolled(side);
          vec3 n = normalize(slope + 1e-6);
          n = normalize(n - vec3(rough.y * c.outward + rough.x * side * vec2(-c.outward.y, c.outward.x), rough.z));
          lump = mix(lump, fine.r, ${dark});
          vec3 own = mix(side < 0.0 ? pink : teal, both, mixed);
          vec3 shade = mix(side < 0.0 ? pinkShade : tealShade, bothShade, mixed);
          // Between two billows it is dark, on top of them it is bright.
          float crest = smoothstep(0.22, ${small ? '0.88' : '0.7'}, lump);
          // Its lamps stand behind it and above. They shine through where it is thin, and on all that looks up to them.
          vec3 lamp = vec3(side * 0.2, 0.62, -0.76);
          float behind = through(c, lamp), above = through(c, vec3(0.0, 1.0, 0.0));
          float light = 1.6 * exp(-behind * 5.0) + 0.4 * exp(-behind * 1.4);
          light *= 0.35 + 0.65 * max(dot(n, lamp) * 0.6 + 0.4, 0.0);
          float up = max(n.y * 0.55 + 0.45, 0.0);
          light += 1.2 * up * up * exp(-above * 1.1);
          light = (light + 0.1) * (0.38 + 0.77 * crest);
          // Its brightest parts still have shape and colour.
          light = ${small ? '1.3' : '1.55'} * light / (0.55 + light);
          vec3 sum = mix(shade, own, clamp(light * 1.25, 0.0, 1.0)) * light;
          // The work light in front.
          float front = max(dot(n, vec3(-0.5, 0.33, 0.8)), 0.0) * (0.35 + 0.65 * crest);
          sum += own * vec3(1.0, 0.82, 0.62) * work * 0.24 * front;
          vec3 extra = vec3(0.0);
          // The sparks light it from below and from in front.
          for (int i = ${firstFountain}; i < ${lamps}; i++) {
            vec3 to = vec3(from[i].x * 0.93, clamp(p.y, 0.4, 2.3), from[i].z + 0.2) - p;
            extra += tint[i] * (0.25 + 0.75 * max(dot(n, normalize(to)), 0.0)) * 0.16 / (0.2 + dot(to, to));
          }
          // Each beam paints its pool on it.
          for (int i = 0; i < ${firstFountain}; i++) {
            vec3 to = p - from[i];
            float s = dot(to, aim[i]);
            float wide = 0.1 + 0.075 * s;
            float r2 = max(dot(to, to) - s * s, 0.0) / (wide * wide);
            float spot = (1.1 * exp(-r2) + 0.05 * exp(-r2 * 0.12)) * step(0.0, s) * exp(-3.0 * through(c, -aim[i]));
            float turned = 0.15 + 0.85 * max(dot(n, -aim[i]) * 0.8 + 0.2, 0.0);
            extra += tint[i] * spot * turned * (0.15 + 0.85 * crest * crest);
          }
          // Pink stays pink and teal stays teal: gold on them would make red and green. And where many beams meet it
          // still has a colour.
          float bright = dot(extra, vec3(0.4, 0.4, 0.2));
          return sum + mix(vec3(bright), extra, 0.45) / (1.0 + bright) * (own * 0.95 + 0.05) * ${small ? '0.62' : '0.9'};
        }

        void main() {
          vec3 look = normalize(place - eye);
          float t = around > 0.5 ? 0.0 : length(place - eye);
          bool close = t < 0.25;
          float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          t = max(t, 0.25) + ${small ? '0.02' : '0.04'} * shake;
          float clear = 1.0;
          vec2 last = vec2(-99.0);
          // What is found of the left plume and of the right one: how much, where, how it slopes, how far its billows
          // stand out, and how much of the other is in it.
          vec2 found = vec2(0.0), lump = vec2(0.0), mixed = vec2(0.0);
          vec3 leftSkin = vec3(0.0), rightSkin = vec3(0.0), leftSlope = vec3(0.0), rightSlope = vec3(0.0);
          // What the last look found, and how far back that was. Between two looks the smoke is the middle of both.
          float before = 0.0, stride = 0.0, isRight = 0.0;
          vec4 bump = vec4(0.0);
          for (int i = 0; i < ${small ? 12 : 24}; i++) {
            vec3 p = eye + look * t;
            Look left = nothing, right = nothing;
            if (p.x < 1.7) left = lookAt(p, -1.0);
            if (p.x > -1.7) right = lookAt(p, 1.0);
            float depth = max(left.depth, right.depth), most = max(left.most, right.most);
            // The smoke around the eye is left to the triangle, and all other smoke to the skin before it.
            if (i == 0 && close && (most < 0.0) == (around > 0.5)) break;
            // Thin at its skin.
            float a = smoothstep(${skin}, left.depth) * left.thick, b = smoothstep(${skin}, right.depth) * right.thick;
            float much = a + b;
            if (much > 0.0) {
              bump = vec4(left.slope * a + right.slope * b, left.lump * a + right.lump * b) / much;
              // The plume that is deeper here gives the colour. A billow of one that looks out of the other would be an
              // island.
              isRight = smoothstep(-0.16, 0.16, right.core - left.core + 0.25 * (right.lump - left.lump));
            }
            // Thinner close to the eye, so that nobody stands before a wall.
            float cover = 1.0 - exp(-(before + much) * stride * 5.5 * reach.z * smoothstep(0.2, 1.0, t));
            vec2 seen = clear * cover * vec2(1.0 - isRight, isRight);
            vec3 middle = p - look * stride * 0.5;
            leftSkin += middle * seen.x;
            rightSkin += middle * seen.y;
            leftSlope += bump.xyz * seen.x;
            rightSlope += bump.xyz * seen.y;
            lump += bump.w * seen;
            mixed += 4.0 * isRight * (1.0 - isRight) * seen;
            found += seen;
            clear *= 1.0 - cover;
            // It is covered, or it has left the smoke and comes no closer to either plume. Far out on one side only one
            // was looked at, and the other may still lie ahead.
            bool leaves = left.most <= last.x && right.most <= last.y && (abs(p.x) < 1.7 || p.x * look.x > 0.0);
            if (clear < 0.03 || (most < 0.0 && leaves)) break;
            last = vec2(left.most, right.most);
            before = much;
            if (most < 0.0) stride = max(-most, 0.05);
            else stride = wideStep * (depth < 0.0 ? clamp(-depth * 0.8, ${nearSkin}) : ${inside});
            stride *= 1.0 + (clear < 1.0 ? 1.0 : 2.5) * ${longer};
            t += stride;
          }
          float weight = found.x + found.y;
          if (weight < 0.004) {
            gl_FragColor = vec4(0.0);
            return;
          }
          // Each plume has its own light. Seen as one where it is only the edge of one before the other, the smoke would
          // be somewhere between the two, and shine there.
          vec3 sum = vec3(0.0);
          if (found.x > 0.01 * weight)
            sum += found.x * lit(leftSkin / found.x, leftSlope, lump.x / found.x, -1.0, mixed.x / found.x);
          if (found.y > 0.01 * weight)
            sum += found.y * lit(rightSkin / found.y, rightSlope, lump.y / found.y, 1.0, mixed.y / found.y);
          sum /= weight;
          // What is hidden is hidden: a lamp behind the smoke would still shine through the last hundredth.
          weight = min(weight * 1.05, 1.0);
          ${small ? 'gl_FragColor = vec4(curve(sum) * weight, weight);' : 'lay(sum, weight);'}
        }`
    })
    if (!small) return { geometry: hull(), material, volume }
    const taken = new SmallPicture()
    const card = showMaterial({
      uniforms: { picture: { value: taken.target.texture }, seen: taken.seen, late: taken.late, reach },
      vertexShader: /* glsl */ `
        uniform mat4 seen;
        uniform float late;
        varying vec4 at;
        varying vec2 gone;
        ${CORNER}
        void main() {
          vec3 place = corner();
          at = seen * modelMatrix * vec4(place, 1.0);
          vec4 before = seen * modelMatrix * vec4(place - way * late * ${flow.toFixed(2)}, 1.0);
          gone = (before.xy / before.w - at.xy / at.w) * 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D picture;
        uniform vec3 reach;
        varying vec4 at;
        varying vec2 gone;
        ${LIGHT}
        void main() {
          vec2 here = at.xy / at.w * 0.5 + 0.5;
          vec4 now = texture2D(picture, here);
          if (now.a * reach.z < 0.004) {
            gl_FragColor = vec4(0.0);
            return;
          }
          // Its colour says which way it goes.
          gl_FragColor = texture2D(picture, here + gone * clamp((now.g - now.r) * 4.0 / now.a, -1.0, 1.0));
          // It is made for a screen. The buffer of the bloom holds light instead.
          if (linearToOutputTexel(vec4(0.5)).r < 0.6) gl_FragColor.rgb *= gl_FragColor.rgb / max(gl_FragColor.a, 1e-3);
          grain();
        }`
    })
    return { geometry: hull(), material, volume, cards: { card, taken } }
  }, [sheet, small, wideStep, rig, reach, work])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
      volume.dispose()
      cards?.card.dispose()
      cards?.taken.dispose()
    },
    [geometry, material, volume, cards]
  )
  /** On a phone: what is worked out into the small picture. It has a scene of its own, without lamps. */
  const [model, alone] = useMemo(() => {
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false
    return [mesh, new Scene().add(mesh)]
  }, [geometry, material])
  const mesh = useRef<Mesh>(null)
  const drawn = useRef(false)
  const { gl, camera } = useThree()
  const returns = useContextReturns()
  // Once more for a graphics context that was lost: it comes back empty, and with less motion nothing else would ask
  // for a new picture.
  useEffect(() => {
    drawn.current = false
    if (!cards) return
    cards.taken.forget()
    startShaders(gl, alone, camera, alone, true)
  }, [cards, gl, alone, camera, returns])
  useFrame(({ gl, camera }, dt) => {
    const t = Math.min(dt, 0.1)
    const { value } = reach
    const before = value.x + value.y + value.z
    if (puff.calm.value) value.set(!puff.turned && level.value > 0 ? 1.75 : -0.05, -0.5, level.value)
    else if (puff.on.value) {
      // The machines spit it out fast, and it slows down in the air.
      value.x += (1.75 - value.x) * (1 - Math.exp(-t / 2.6))
      value.y += (-0.5 - value.y) * (1 - Math.exp(-t / 0.5))
      value.z += (1 - value.z) * (1 - Math.exp(-t / 0.4))
    } else {
      value.y += (1.5 - value.y) * (1 - Math.exp(-t / 2.4))
      value.z = Math.min(value.z, level.value * 1.4)
      if (level.value < 0.01) value.set(-0.05, -0.5, 0)
    }
    // Without smoke there is nothing to draw, once the shaders have been at work for the first time.
    const nothing = value.z < 0.002 && drawn.current
    if (!mesh.current) return
    mesh.current.visible = !nothing
    if (nothing) return
    wideStep.value = gl.xr.isPresenting && !small ? 1.9 : 1
    const { part } = geometry.userData as { part: number }
    // In a headset the camera's own position is the one in the tracked room.
    const { x, y, z } = mesh.current.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld))
    const deep = depthAt(x, y, z, 1.6)
    const first = x > 0 ? part + 3 : 0
    geometry.setDrawRange(first, deep > -0.4 ? part + 3 : part)
    if (!cards) return
    model.matrixWorld.copy(mesh.current.matrixWorld)
    const moves = Math.abs(value.x + value.y + value.z - before) > t * 0.05
    cards.taken.take(gl, camera, alone, moves)
    // The small picture has all the smoke in it. For an eye in the smoke it is laid over the whole view, once.
    if (deep > -0.2) geometry.setDrawRange(first + part, 3)
  })
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={cards?.card ?? material}
      renderOrder={behindAvatar}
      frustumCulled={false}
      raycast={untouched}
      onAfterRender={() => {
        drawn.current = true
      }}
    />
  )
}

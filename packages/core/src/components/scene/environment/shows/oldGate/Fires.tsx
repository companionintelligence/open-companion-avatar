import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Vector3 } from 'three'
import { levelOf, sceneTime } from '../../levels'
import { behindAvatar, noiseVolume, showMaterial, untouched } from '../shaderKit'
import { flames } from './flames'
import { MIX } from './glow'
import { bowl, bowls } from './measures'

/** Metres above the coals that a flame can reach, and how far from the middle of its bowl. */
const reach = { up: 1.5, out: 0.4 }

/**
 * The charred logs on the coals as the room script lays them: where one points, how high its middle lies above the
 * coals, its radius and half its length. Flames go in front of them and behind them.
 */
const logs = [
  [
    { turn: 4.6, lift: 0.045, radius: 0.036, half: 0.25 },
    { turn: 81.6, lift: 0.075, radius: 0.031, half: 0.23 },
    { turn: 128.7, lift: 0.1, radius: 0.028, half: 0.21 }
  ],
  [
    { turn: 20.2, lift: 0.045, radius: 0.036, half: 0.25 },
    { turn: 65.1, lift: 0.075, radius: 0.031, half: 0.23 },
    { turn: 140, lift: 0.1, radius: 0.028, half: 0.21 }
  ]
]

/** So much of the fire's level is for the coals alone. */
const rest = 0.08

/** The flames of both bowls: a ray goes through each in short steps. */
export function Flames({ small = false }: { small?: boolean }) {
  const level = levelOf('fire')
  const [geometry, material] = useMemo(() => {
    const box = new BoxGeometry(reach.out * 2, reach.up, reach.out * 2).translate(0, bowl.coals + reach.up / 2, 0)
    const geometry = new InstancedBufferGeometry()
    geometry.index = box.index
    geometry.setAttribute('position', box.getAttribute('position'))
    geometry.instanceCount = bowls.length
    const each = <T,>(make: (k: number) => T) => bowls.map((_, k) => make(k))
    const places = each((k) => [...bowls[k], k])
    geometry.setAttribute('bowl', new InstancedBufferAttribute(new Float32Array(places.flat()), 3))
    for (const n of [0, 1, 2]) {
      const log = each((k) => {
        const { turn, lift, radius, half } = logs[k][n]
        const a = (turn * Math.PI) / 180
        return [Math.cos(a) * half, -Math.sin(a) * half, lift, radius]
      })
      geometry.setAttribute(`log${n}`, new InstancedBufferAttribute(new Float32Array(log.flat()), 4))
    }
    const material = showMaterial({
      toneMapped: false,
      uniforms: { flames, level, time: sceneTime, risen: { value: new Vector3() }, noise: noiseVolume() },
      defines: { STEPS: small ? 12 : 20 },
      vertexShader: /* glsl */ `
        attribute vec3 bowl;
        attribute vec4 log0, log1, log2;
        varying vec3 spot;
        flat varying vec3 eye;
        flat varying float which, outside;
        flat varying vec4 logA, logB, logC;
        const float OUT = ${reach.out.toFixed(3)}, UP = ${reach.up.toFixed(3)};
        void main() {
          // Seen from the middle of the coals.
          vec3 middle = vec3(bowl.x, ${bowl.coals.toFixed(3)}, bowl.y);
          vec3 at = position + vec3(bowl.x, 0.0, bowl.y);
          spot = at - middle;
          eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - middle;
          which = bowl.z;
          // Only the front of the box is drawn, and an eye in it sees none. So all in it fades before the eye is there.
          vec3 off = vec3(abs(eye.x) - OUT, max(-eye.y, eye.y - UP), abs(eye.z) - OUT);
          outside = smoothstep(0.1, 0.35, length(max(off, 0.0)));
          logA = log0; logB = log1; logC = log2;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D noise;
        uniform float flames, level, time;
        /** How far the noise has climbed: for the bends, for the tongues, and for their edges. */
        uniform vec3 risen;
        varying vec3 spot;
        flat varying vec3 eye;
        flat varying float which, outside;
        flat varying vec4 logA, logB, logC;
        const float OUT = ${reach.out.toFixed(3)}, UP = ${reach.up.toFixed(3)};
        const float RIM = ${(bowl.rim - bowl.coals).toFixed(3)}, PAN = ${bowl.radius.toFixed(3)};

        /** Where a ray meets a log, or far away. */
        float logAt(vec3 way, vec4 log_) {
          vec3 axis = vec3(log_.x, 0.0, log_.y) * 2.0, from = eye - vec3(-log_.x, log_.z, -log_.y);
          float long_ = length(axis);
          axis /= long_;
          // Without what runs along the log, the ray is a line in a plane, and the log a circle in it.
          float pace = dot(way, axis), start = dot(from, axis);
          vec3 across = way - axis * pace, off = from - axis * start;
          float speed = dot(across, across), nearing = dot(across, off);
          float inside = nearing * nearing - speed * (dot(off, off) - log_.w * log_.w);
          if (inside < 0.0) return 1e4;
          float t = -(nearing + sqrt(inside)) / speed, place = start + t * pace;
          return t > 0.0 && place > 0.0 && place < long_ ? t : 1e4;
        }

        /** How wide the flame is at a height, and how far its field rises above 0 in its middle. */
        vec2 bodyAt(float y, float tall) {
          float h = y / tall;
          // Down on the coals it is still clear, so the logs stand dark before what burns behind them.
          return vec2(
            mix(0.265, 0.11, smoothstep(0.05, 0.9, h)),
            0.50 - 0.98 * h * h - 0.06 * h - 0.47 * (1.0 - smoothstep(0.01, 0.15, y))
              - 1.2 * smoothstep(UP * 0.80, UP, y)
          );
        }

        /** Which way the flame bends about a place. The bends are so wide that one look at them does for a ray. */
        vec2 bendAt(vec3 p) {
          return texture(noise, vec3(p.x * 0.62, p.y * 0.55 - risen.x, p.z * 0.62) + which * 0.37).rg - 0.5;
        }
        /** How far it leans that way: the more the higher. */
        float leanAt(float y) { return 0.05 + 0.40 * y; }

        /**
         * The flame: above 0 inside it. Broad on the coals and drawn out upward, it leans and curls the more the higher
         * it gets. Noise that rises, stretched to four times its width, splits it into tongues.
         */
        float flameAt(vec3 p, vec2 bend, float tall) {
          float seed = which * 0.37, h = p.y / tall;
          vec2 body = bodyAt(p.y, tall), q = p.xz + bend * leanAt(p.y);
          float a = texture(noise, vec3(q.x * 1.9, p.y * 0.43 - risen.y, q.y * 1.9) + seed + 0.13).b - 0.5;
          float b = texture(noise, vec3(q.x * 4.3, p.y * 1.05 - risen.z, q.y * 4.3) + seed + 0.71).a - 0.5;
          float r = length(q) / body.x;
          return body.y - 0.55 * r * r + a * (1.00 + 0.80 * h) + b * (0.50 + 0.55 * h);
        }

        float sumTo(float f, float w) { float x = clamp(f, 0.0, w); return x * x / (2.0 * w) + max(f - w, 0.0); }
        /** What a ramp from 0 to 1, w wide, comes to on the way from f0 to f1. It is exact, so edges stay sharp. */
        float meanOf(float f0, float f1, float w) {
          return abs(f1 - f0) < 0.004 ? clamp(f1 / w, 0.0, 1.0) : (sumTo(f1, w) - sumTo(f0, w)) / (f1 - f0);
        }

        void main() {
          vec3 way = normalize(spot - eye);
          // The part of the ray in an upright cylinder.
          float a = dot(way.xz, way.xz), b = dot(eye.xz, way.xz), c = dot(eye.xz, eye.xz);
          float d = b * b - a * (c - OUT * OUT);
          if (d <= 0.0) discard;
          d = sqrt(d);
          float from = max((-b - d) / a, 0.0), to = (-b + d) / a;
          float low = (0.005 - eye.y) / way.y, high = (UP - eye.y) / way.y;
          from = max(from, min(low, high));
          float coals = way.y < 0.0 ? low : 1e4;
          to = min(to, max(low, high));
          // What stands in the way: the rim of the pan, and the logs.
          float pan = b * b - a * (c - PAN * PAN);
          bool behindRim = false;
          if (pan > 0.0) {
            float t = (-b - sqrt(pan)) / a;
            if (t > 0.0 && eye.y + way.y * t < RIM) { to = min(to, t); behindRim = true; }
          }
          float wood = 1e4;
          if (eye.y + min(way.y * from, way.y * to) < 0.13) {
            wood = min(logAt(way, logA), min(logAt(way, logB), logAt(way, logC)));
            to = min(to, wood);
          }

          float tall = 1.12 * flames;
          // From the near side to the far one, and what is near hides what is behind it. So one sees the skins of the
          // tongues, thin and orange, one before the other, and through them the front of the hot heart.
          vec3 sum = vec3(0.0);
          float free = 1.0, stride = 1.0, count = 0.0;
          vec2 bend = vec2(0.0);
          if (to > from && flames > 0.02) {
            // The tongues are thin and far from the edge of the box, so steps are only taken where the flame leans to.
            vec3 mid = eye + way * clamp(-b / a, from, to);
            bend = bendAt(mid);
            vec2 aside = eye.xz + bend * leanAt(mid.y), body = bodyAt(mid.y, tall);
            float most = body.y + 0.70 + 0.62 * mid.y / tall;
            float wide = body.x * sqrt(max(most, 0.0) / 0.55) + 0.005 + 0.16 * abs(way.y);
            float bb = dot(aside, way.xz), dd = bb * bb - a * (dot(aside, aside) - wide * wide);
            dd = most > 0.0 && dd > 0.0 ? sqrt(dd) : 0.0;
            from = max(from, (-bb - dd) / a);
            to = min(to, (-bb + dd) / a);
            // All rays step alike, and those that go through less of it take fewer steps. They count from the middle of
            // the bowl: from where each enters the flame, neighbors would be out of step, and that shows as stripes.
            stride = 2.0 * wide / (sqrt(a) * float(STEPS));
            count = floor((from + b / a) / stride) + 1.0;
          }
          if (to > from + 0.001 && flames > 0.02) {
            float last = flameAt(eye + way * from, bend, tall), at = from;
            for (int i = 0; i <= STEPS; i++) {
              float next = min((count + float(i)) * stride - b / a, to), step_ = next - at;
              at = next;
              vec3 p = eye + way * at;
              float f = flameAt(p, bend, tall), h = p.y / tall;
              if (max(f, last) > 0.0) {
                // The hot heart ends lower than the flame. High up a flame has softer edges and gets thin, so what
                // tears off fades away. Down on the coals it is thin too, so that a log in it stays dark.
                float heart = 0.09 + 0.42 * h * h, soft = 0.05 + 0.20 * h * h;
                float thick = mix(0.22, 1.0, smoothstep(0.03, 0.17, p.y)) * (1.0 - 0.66 * smoothstep(0.70, 1.20, h));
                // Its foot is orange: pale gas as thin as that would look grey before the night.
                float foot = smoothstep(-0.02, 0.21, p.y);
                vec3 skin = mix(vec3(1.0, 0.215, 0.012), vec3(0.95, 0.135, 0.004), smoothstep(0.30, 0.95, h));
                // Each step is cut in two where the heart begins, and what is near in it counts for more. Otherwise the
                // color would jump from step to step, and that shows as lines, like the grain of wood.
                float cut = (heart - last) / (abs(f - last) < 0.0001 ? 0.0001 : f - last);
                if (cut <= 0.0 || cut >= 1.0) cut = 0.5;
                float f0 = last, f1 = mix(last, f, cut), part = cut;
                for (int k = 0; k < 2; k++) {
                  float all_ = meanOf(f0, f1, soft), deep = meanOf(f0 - heart, f1 - heart, 0.10);
                  float dense = (11.0 * all_ + 21.0 * deep) * thick * step_ * part, passes = exp(-dense);
                  float near = dense < 0.02 ? 0.5 : 1.0 / dense - passes / (1.0 - passes);
                  float hot = clamp((mix(f0, f1, near) - heart) * 2.3 + 0.22 - 0.75 * h, 0.0, 1.0) * foot;
                  vec3 core = mix(vec3(1.0, 0.40, 0.045), vec3(1.30, 1.00, 0.44), hot * hot * (3.0 - 2.0 * hot));
                  sum += free * (1.0 - passes) * mix(skin, core, deep / max(all_, 0.001));
                  free *= passes;
                  f0 = f1;
                  f1 = f;
                  part = 1.0 - cut;
                }
              }
              last = f;
              if (free < 0.03 || at >= to - 0.0005) break;
            }
          }
          float cover = (1.0 - free) * 0.96;

          // The coals, where nothing hides them.
          if (coals < 1e3 && coals < wood && !behindRim) {
            vec2 at = (eye + way * coals).xz;
            float r = length(at);
            float lumps = texture(noise, vec3(at * 2.6, time * 0.035 + which * 0.4)).r;
            float cracks = 1.0 - abs(texture(noise, vec3(at * 4.4, 0.3 + time * 0.02)).g - 0.5) * 2.0;
            float breath = 0.75 + 0.25 * sin(time * 0.9 + lumps * 9.0);
            float glow = smoothstep(0.35, 0.95, cracks * 0.6 + lumps * 0.6) * breath;
            glow *= 1.0 - smoothstep(0.20, 0.30, r);
            sum += vec3(1.0, 0.17, 0.012) * glow * (0.35 + 1.0 * level) * (1.0 - cover);
          }
          // The logs are burnt black and stand dark before the flames, with red in their cracks.
          if (wood < 1e3 && !behindRim && wood < coals + 0.02) {
            vec3 on = eye + way * wood;
            float crack = 1.0 - abs(texture(noise, on * vec3(5.0, 7.0, 5.0) + which * 0.3).r - 0.5) * 2.0;
            float under = 1.0 - smoothstep(0.02, 0.13, on.y);
            float ash = smoothstep(0.80, 0.97, crack) * (0.25 + 0.75 * under);
            ash *= 0.7 + 0.3 * sin(time * 0.8 + on.x * 19.0);
            sum += vec3(1.0, 0.18, 0.014) * ash * (0.25 + 0.75 * level) * (1.0 - cover);
            cover += (1.0 - cover) * 0.86;
          }
          gl_FragColor = vec4(sum, cover) * outside;
          ${MIX}
        }`
    })
    return [geometry, material]
  }, [level, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  useMemo(() => {
    flames.value = Math.max(0, (level.value - rest) / (1 - rest))
  }, [level])
  const surge = useMemo(() => ({ last: level.value, over: 0 }), [level])
  useFrame((_, dt) => {
    // As it catches, a flame shoots up higher than it stands afterwards.
    const rising = level.value - surge.last > 0.12 * dt && level.value < 0.97
    surge.last = level.value
    surge.over = MathUtils.damp(surge.over, rising ? 1 : 0, rising ? 2.6 : 1.8, dt)
    flames.value = Math.max(0, (level.value - rest) / (1 - rest)) * (1 + 0.34 * surge.over)
    // The noise repeats after 1. A shader's numbers are too coarse for all the way that it has climbed after some days.
    const t = sceneTime.value
    material.uniforms.risen.value.set((t * 0.58) % 1, (t * 0.62) % 1, (t * 1.75) % 1)
  })
  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={behindAvatar}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}

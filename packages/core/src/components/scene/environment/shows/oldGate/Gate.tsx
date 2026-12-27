import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, Path, Shape, ShapeGeometry } from 'three'
import { levelOf, sceneTime } from '../../levels'
import { behindAvatar, noisePicture, showMaterial, untouched } from '../shaderKit'
import { flames } from './flames'
import { MIX, ownGlow, readGlow } from './glow'
import { gate, palm, signs } from './measures'
import { OTHER_WORLD, useOtherWorld } from './otherWorld'
import { sheet, signSheet } from './signFigures'
import { TIMELINE } from './timeline'

/** The opening goes this far into the stone, whose edges are worn and chipped. */
const spare = 0.05

/** The outline of the opening, counted from the middle of the threshold. */
function opening(): ShapeGeometry {
  const { half, sides, z, foot } = gate
  const shape = new Shape()
  const outline: Path = shape
  outline.moveTo(-half - spare, -0.02)
  outline.lineTo(half + spare, -0.02)
  outline.lineTo(half + spare, sides)
  outline.absarc(0, sides, half + spare, 0, Math.PI, false)
  outline.closePath()
  return new ShapeGeometry(shape, 24).translate(0, foot, z) as ShapeGeometry
}

/** The other world, the skin of water before it, and the bright rim where that is torn. One flat thing, in the arch. */
export function Opening() {
  const world = useOtherWorld(sceneTime)
  const mesh = useRef<Mesh>(null)
  const level = levelOf('gate')
  const [geometry, material] = useMemo(() => {
    const { half, sides, foot, z } = gate
    const material = showMaterial({
      side: DoubleSide,
      // Its colours are those of the screen already.
      toneMapped: false,
      uniforms: { ...world, level, ownGlow, fires: flames },
      vertexShader: /* glsl */ `
        uniform float level;
        varying vec3 spot, eye;
        flat varying float awake, climb, skin, open;
        ${TIMELINE}
        void main() {
          spot = position;
          eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
          awake = awakeAt(level);
          climb = climbAt(awake);
          skin = skinAt(awake);
          open = openAt(awake);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float ownGlow, fires;
        varying vec3 spot, eye;
        flat varying float awake, climb, skin, open;
        ${TIMELINE}
        ${OTHER_WORLD}
        const float HALF = ${half.toFixed(3)}, SIDES = ${sides.toFixed(3)};
        const float FOOT = ${foot.toFixed(3)}, PLANE = ${z.toFixed(3)};

        /** How far in from the stone, metres. */
        float edgeAt(vec2 q) {
          float side = HALF - length(vec2(q.x, max(q.y - SIDES, 0.0)));
          float round_ = max(0.16 - abs(side - q.y), 0.0) / 0.16;
          return min(side, q.y) - round_ * round_ * 0.04;
        }
        /** How far from the middle of the threshold along the stone, up both sides, metres. The keystone is at 4.93. */
        float alongAt(vec2 q) {
          if (q.y > SIDES) return HALF + SIDES + HALF * atan(q.y - SIDES, abs(q.x));
          return q.y < HALF - abs(q.x) ? abs(q.x) : HALF + q.y;
        }

        /** Which way a surface as high as the noise leans. */
        vec2 swell(vec2 at) {
          const float STEP = 0.055;
          float here = texture2D(worldNoise, at).b;
          float right = texture2D(worldNoise, at + vec2(STEP, 0.0)).b;
          float up = texture2D(worldNoise, at + vec2(0.0, STEP)).b;
          return (vec2(right, up) - here) * 1.5;
        }

        void main() {
          vec2 q = spot.xy - vec2(0.0, FOOT);
          float edge = max(edgeAt(q), 0.0), along = alongAt(q);
          // A little above the middle, where the head of whoever stands before it does not hide it.
          vec2 middle = q - vec2(0.0, 1.95);
          float out_ = length(middle);
          // From 0 in the middle to 1 at the stone, in rings that are round first and shaped like the arch at last.
          float reach = out_ / (out_ + edge);

          vec4 soft = texture2D(worldNoise, q * 0.62 + vec2(0.021, -0.034) * worldTime);
          vec4 fine = texture2D(worldNoise, q * 1.55 - vec2(0.043, 0.017) * worldTime + 0.37);
          float ragged = soft.r * 0.62 + fine.g * 0.38 - 0.5;

          // Where the skin is torn: positive in the opening. At rest a fringe of it stays along the stone.
          float wide = 1.0 - pow(1.0 - open, 1.7);
          float torn = mix(-0.24, 0.972, wide) + ragged * mix(0.42, 0.10, wide) - reach;
          float px = fwidth(torn) + 0.004;
          float hole = smoothstep(-px, px, torn) * step(0.0001, open);

          // The skin: it comes in from the stone, and trembles more the nearer it is to tearing.
          vec3 light = vec3(0.0);
          float cover = 0.0;
          float front = 1.08 - skin * 1.5;
          float film = smoothstep(front, front + 0.22, reach + ragged * 0.35) * step(0.0001, skin);
          vec3 way = normalize(spot - eye);
          // From behind one sees that world as well.
          vec3 from = vec3(eye.xy, PLANE + abs(eye.z - PLANE)), ahead = vec3(way.xy, -abs(way.z));
          takeRun(ahead);
          if (film > 0.0 && hole < 1.0) {
            // Which way the water leans here: slow swell, small waves, and rings that run outward from the middle.
            vec2 lean = swell(q * vec2(0.17, 0.30) + vec2(0.035, 0.02) * worldTime) * 0.62
              + swell(q * vec2(0.45, 0.95) - vec2(0.03, 0.06) * worldTime) * 0.30;
            float beat = sin(out_ * 19.0 - worldTime * 9.0 + soft.g * 2.5) * exp(-out_ * 0.55);
            beat *= smoothstep(0.48, 0.61, awake);
            lean += middle / max(out_, 0.05) * beat * 0.34;
            float steep = dot(lean, vec2(0.45, 0.89));
            light = mix(vec3(0.004, 0.024, 0.044), vec3(0.030, 0.125, 0.155), clamp(0.5 + steep * 1.1, 0.0, 1.0));
            light += COLD * (pow(clamp(0.50 + steep * 1.05, 0.0, 1.0), 9.0) * 1.1 + 0.08 * reach * reach);
            // The two fires stand before it, and the waves break their picture.
            vec3 seen = normalize(way + vec3(lean * 0.20, 0.0));
            for (int i = 0; i < 2; i++) {
              vec3 fire = normalize(vec3(i == 0 ? -1.18 : 1.18, 1.45, 2.0 * PLANE + 2.9) - spot);
              vec3 off = seen - fire;
              light += vec3(1.0, 0.42, 0.09) * exp(-(off.x * off.x * 130.0 + off.y * off.y * 26.0)) * 0.62 * fires;
            }
            // The afternoon behind it shines through, more and more.
            float through = exp(-out_ * out_ * 1.15) * smoothstep(0.48, 0.69, awake);
            light += WARM * through * (0.62 + 0.9 * clamp(steep + 0.25 * beat, -0.5, 1.0));
            cover = film * mix(0.84, 0.95, through);
            light *= cover;
          }
          if (hole > 0.0) {
            vec3 there = otherWorld(from, ahead);
            // Its light spills over the edge.
            there = mix(there, vec3(1.0, 0.84, 0.60), 0.34 * exp(-torn * 30.0) + 0.45 * (1.0 - wide));
            light = mix(light, there, hole);
            cover = mix(cover, 1.0, hole);
          }

          // The rim. Threads of it run along the stone.
          float lanes = texture2D(worldNoise, vec2(along * 0.21 - worldTime * 0.13, edge * 2.3 + soft.r * 0.25)).g;
          float lanes2 = texture2D(worldNoise, vec2(along * 0.47 + worldTime * 0.09, edge * 5.2 + soft.g * 0.3)).r;
          float wire = exp(-abs(torn) * 105.0);
          float haze = exp(-abs(torn) * 13.0) * ownGlow;
          vec3 rimColor = mix(COLD, WARM, 0.30 + 0.45 * open);
          float torn_ = step(0.0001, open) * smoothstep(0.0, 0.12, open);
          light += ((rimColor * 0.7 + 0.35) * wire * (0.5 + 0.9 * lanes) + rimColor * haze * lanes * 0.36) * torn_;

          // Light that climbs from both feet to the keystone, and stays along the stone.
          float head = climb * 5.4;
          float lit = (1.0 - smoothstep(head - 0.5, head, along)) * step(0.0001, climb);
          float tip = exp(-abs(along - head) * 5.0) * step(0.0001, climb) * (1.0 - smoothstep(0.9, 1.0, climb));
          float stone = exp(-edge * 42.0) * 0.8 + exp(-edge * 11.0) * (0.06 + 0.8 * lanes * lanes2) * ownGlow;
          light += mix(COLD, WARM, 0.55 * open) * stone * (lit * (0.7 + 0.5 * lanes) * (1.0 - 0.45 * open) + tip * 1.6);

          gl_FragColor = vec4(light, cover);
          ${MIX}
        }`
    })
    return [opening(), material]
  }, [world, level])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  useFrame(() => {
    if (!mesh.current) return
    mesh.current.visible = level.value > 0.001
    // While it is open nothing that is behind it may be drawn over it.
    material.depthWrite = level.value > 0.97
  })
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      renderOrder={behindAvatar - 1}
      // Open, it is a wall to the view, which would otherwise go back through it and lose the host. Closed, the arch
      // is empty.
      raycast={function (this: Mesh, ray, hits) {
        if (level.value > 0.5) Mesh.prototype.raycast.call(this, ray, hits)
      }}
    />
  )
}

/** The signs, each on a square with room for its glow. */
export function Signs() {
  const [geometry, material] = useMemo(() => {
    const all = [...signs, palm]
    const [places, corners, across, figures, index] = [[], [], [], [], []] as number[][]
    all.forEach(({ at, turn, yaw, lean = 0, size, rank }, i) => {
      for (const [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
      ]) {
        const half = size / 2
        const u = (x * Math.cos(turn) - y * Math.sin(turn)) * half
        const v = (x * Math.sin(turn) + y * Math.cos(turn)) * half
        const back = v * Math.sin(lean)
        places.push(...at)
        corners.push(x, y)
        across.push(
          u * Math.cos(yaw) - back * Math.sin(yaw),
          v * Math.cos(lean),
          -u * Math.sin(yaw) - back * Math.cos(yaw)
        )
        figures.push(i % sheet.columns, Math.floor(i / sheet.columns), rank, i * 0.37)
      }
      index.push(...[0, 1, 2, 0, 2, 3].map((n) => n + i * 4))
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(places), 3))
    geometry.setAttribute('corner', new BufferAttribute(new Float32Array(corners), 2))
    geometry.setAttribute('across', new BufferAttribute(new Float32Array(across), 3))
    geometry.setAttribute('figure', new BufferAttribute(new Float32Array(figures), 4))
    geometry.setIndex(index)
    const material = showMaterial({
      toneMapped: false,
      uniforms: { level: levelOf('gate'), time: sceneTime, ownGlow, signSheet: signSheet(), noise: noisePicture() },
      vertexShader: /* glsl */ `
        attribute vec2 corner;
        attribute vec3 across;
        attribute vec4 figure;
        uniform float level;
        varying vec2 at;
        varying vec4 which;
        flat varying float awake, woken;
        ${TIMELINE}
        void main() {
          awake = awakeAt(level);
          woken = signAt(awake, figure.z);
          // Room for its glow, in halves of a hollow. Asleep it has none.
          float room = mix(1.1, 2.3, smoothstep(0.0, 0.25, woken));
          at = corner * room;
          which = figure;
          vec4 seen = modelViewMatrix * vec4(position + across * room, 1.0);
          gl_Position = projectionMatrix * seen;
          // It lies in a hollow, and its glow on the stone round that: so it counts as four centimetres nearer.
          vec4 nearer = projectionMatrix * vec4(seen.xyz * (1.0 - 0.04 / max(length(seen.xyz), 0.1)), 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D signSheet, noise;
        uniform float time, ownGlow;
        varying vec2 at;
        varying vec4 which;
        flat varying float awake, woken;
        ${TIMELINE}
        /** How far from the nearest stroke, in halves of a hollow. */
        float strokeAt(vec2 at) {
          vec2 in_ = clamp(at, vec2(-0.97), vec2(0.97));
          vec2 place = (which.xy + in_ * 0.5 + 0.5) / vec2(${sheet.columns}.0, ${sheet.rows}.0);
          float d = textureLod(signSheet, place, 0.0).r;
          return (d - 0.5) * ${(2 * sheet.deepest).toFixed(2)} + length(at - in_);
        }
        void main() {
          vec2 at_ = at / ${(sheet.reach / 1.12).toFixed(4)};
          float d = strokeAt(at_);
          float px = fwidth(d) * 0.75 + 0.004;
          float line = 1.0 - smoothstep(-px, px, d);
          float asleep = 1.0 - woken, dream = 0.0;
          vec4 groove = vec4(0.0);
          if (asleep > 0.0) {
            // Asleep it is a groove: dark, with one lit edge.
            float edge = (1.0 - smoothstep(-px, px, strokeAt(at_ + vec2(0.05, -0.05)))) * (1.0 - line);
            float worn = 0.6 + 0.8 * (textureLod(noise, at * 0.11 + which.w, 0.0).r - 0.5);
            groove = vec4(vec3(0.30, 0.27, 0.23) * edge * 0.22, line * 0.62 * worn) * asleep;
            // Now and then a little light goes round the ring, as if it breathed in its sleep.
            dream = pow(max(0.5 + 0.5 * sin(time * 0.4 - which.z * 3.0), 0.0), 10.0) * 0.10 * asleep;
          }

          // It fills with light from below.
          float full = smoothstep(-0.25, 0.25, woken * 2.9 - 1.45 - at.y);
          float breath = 0.90 + 0.10 * sin(time * 1.3 + which.w * 9.0);
          // Brightest as it wakes.
          float flare = 1.0 + 0.9 * woken * (1.0 - smoothstep(0.0, 0.12, awake - 0.13 - which.z * 0.35));
          vec3 color = mix(COLD, WARM, smoothstep(0.70, 0.96, awake) * 0.85);
          float lit = woken * full * breath;
          float glow = (exp(-max(d, 0.0) * 9.0) * 0.50 + exp(-max(d, 0.0) * 2.6) * 0.16) * (0.35 + 0.65 * ownGlow);
          glow *= 1.0 - smoothstep(1.2, 2.3, length(at));
          vec3 light = (color * 0.62 + 0.42) * line * (lit * flare + dream);
          light += color * glow * (woken * breath * flare + dream);
          gl_FragColor = vec4(light + groove.rgb, groove.a);
          ${MIX}
        }`
    })
    return [geometry, material]
  }, [])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={behindAvatar}
      frustumCulled={false}
      raycast={untouched}
      onBeforeRender={readGlow}
    />
  )
}

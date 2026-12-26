import type { IUniform } from 'three'
import { sceneTime } from '../../levels'
import { noisePicture } from '../shaderKit'
import { inHeadset } from './glow'
import { moon } from './measures'

const degree = Math.PI / 180
const [side, up] = [moon.right * degree, moon.up * degree]
const vec = (...v: number[]) => `vec${v.length}(${v.map((n) => n.toFixed(6)).join(', ')})`

/** The seas of the Moon where they are on the real one: across and up from its middle, half as wide, half as high. */
const seas = [
  [-0.25, 0.52, 0.36, 0.33],
  [0.27, 0.45, 0.25, 0.23],
  [0.46, 0.13, 0.31, 0.25],
  [0.8, 0.29, 0.11, 0.15],
  [0.73, -0.13, 0.17, 0.25],
  [0.53, -0.28, 0.14, 0.13],
  [-0.64, 0.18, 0.32, 0.52],
  [-0.36, -0.04, 0.32, 0.22],
  [-0.22, -0.34, 0.29, 0.22],
  [-0.6, -0.42, 0.17, 0.16],
  [0.04, 0.2, 0.17, 0.14]
]

export const nightUniforms: Record<string, IUniform> = { skyNoise: noisePicture(), skyTime: sceneTime, inHeadset }

/**
 * The night over the old gate, for `Sky`: a full Moon, banks of cloud that it lights, and stars where they leave room.
 */
export const NIGHT = /* glsl */ `
  uniform sampler2D skyNoise;
  uniform float skyTime, inHeadset;
  const vec3 MOON = ${vec(Math.sin(side) * Math.cos(up), Math.sin(up), -Math.cos(side) * Math.cos(up))};
  const vec3 MOON_RIGHT = ${vec(Math.cos(side), 0, Math.sin(side))};
  const float MOON_SIZE = ${Math.sin(moon.radius * degree).toFixed(6)};
  const vec3 MOONLIGHT = vec3(0.397, 0.552, 1.0);
  const vec4 SEAS[${seas.length}] = vec4[](${seas.map((sea) => vec(...sea)).join(', ')});

  /** One star at most in each cell of a grid in space, where that lies on the ball of the sky. */
  vec3 starsAt(vec3 way, float px, float cells, float fewer) {
    vec3 cell = floor(way * cells);
    float id = dot(cell, vec3(1.0, 61.0, 173.0));
    vec3 dice = hash31(id + 0.5);
    if (dice.x < fewer) return vec3(0.0);
    vec3 on = normalize(cell + 0.15 + 0.7 * hash31(id + 317.2));
    vec3 in_ = on * cells - cell;
    if (any(lessThan(in_, vec3(0.08))) || any(greaterThan(in_, vec3(0.92)))) return vec3(0.0);
    float wide = max(px * 0.75, 0.0007), off = length(way - on) / wide;
    float bright = 0.10 + 1.1 * pow(dice.y, 7.0);
    float twinkle = 1.0 + 0.30 * sin(skyTime * (0.7 + 1.6 * dice.z) + id) * (1.0 - way.y * 0.5);
    vec3 tint = mix(vec3(1.0, 0.86, 0.70), vec3(0.72, 0.84, 1.0), dice.z);
    return tint * bright * twinkle * exp(-off * off);
  }

  /** The face of the Moon, with its edge 1 from its middle, before a sky of so much light. */
  vec3 moonAt(vec2 on, float r, vec3 light) {
    vec4 rough = textureLod(skyNoise, on * 0.19 + vec2(0.31, 0.62), 0.0);
    vec4 small = textureLod(skyNoise, on * 0.55 + 0.13, 0.0);
    // The seas run into each other, and noise frays their shores.
    vec2 frayed = on + (rough.rg - 0.5) * 0.20;
    float dry = 1.0;
    for (int i = 0; i < ${seas.length}; i++) {
      vec2 off = (frayed - SEAS[i].xy) / SEAS[i].zw;
      dry *= 1.0 - 0.94 * exp(-dot(off, off) * 1.15);
    }
    float dark = smoothstep(0.36, 0.80, 1.0 - dry + (small.b - 0.5) * 0.30) * (0.72 + 0.40 * rough.b);
    vec3 stone = mix(vec3(0.93, 0.90, 0.83), vec3(0.36, 0.38, 0.43), dark) * (0.90 + 0.20 * small.g);
    // A young crater in the south, with bright splashes about it.
    float from = length(on - vec2(-0.14, -0.70));
    stone += 0.16 * exp(-from * 7.0) + 0.05 * exp(-from * 2.0);
    // Almost full: it only gets darker toward one edge. What lies in shadow has the color of the sky before it.
    float day = smoothstep(-0.36, 0.24, dot(vec3(on, sqrt(max(1.0 - r * r, 0.0))), vec3(-0.30, 0.12, 0.946)));
    return light * (1.0 - 0.7 * day) + stone * day * 0.82;
  }

  vec3 skyAt(vec3 way) {
    float height = max(way.y, 0.0), px = wayStep;
    float near = max(dot(way, MOON), 0.0);
    float wide = pow(near, 5.0), glow = pow(near, 34.0), close = pow(near, 260.0);
    vec3 light = mix(vec3(0.034, 0.070, 0.166), vec3(0.0092, 0.0225, 0.076), smoothstep(0.0, 0.34, height));
    light = mix(light, vec3(0.0036, 0.0092, 0.040), smoothstep(0.25, 1.0, height));
    light += MOONLIGHT * (0.030 * wide + 0.055 * glow + 0.16 * close);

    // The clouds lie on a plane high above, so they run together toward the horizon. One look gives the banks, and
    // bends what is smaller. The wind carries the small ones a little faster, so they change as they go.
    const mat2 WIND = mat2(0.940, 0.342, -0.342, 0.940);
    vec2 at = WIND * way.xz / (height + 0.16);
    vec2 bank = at * vec2(0.085, 0.120) + vec2(skyTime * 0.00075 + 0.05, 0.55);
    vec4 broad = texture2D(skyNoise, bank);
    vec4 lump = texture2D(skyNoise, at * vec2(0.30, 0.44) + vec2(skyTime * 0.0027, 0.0) + (broad.ba - 0.5) * 0.08);
    vec2 torn = (broad.rb - 0.5) * 0.12 + (lump.gb - 0.5) * 0.05;
    float fine = texture2D(skyNoise, at * vec2(0.95, 1.35) + vec2(skyTime * 0.0093, 0.0) + torn).b;
    torn = (lump.ab - 0.5) * 0.3;
    float finer = texture2D(skyNoise, at * vec2(2.75, 3.91) + vec2(skyTime * 0.027, 0.0) + torn).a - 0.5;
    // Toward the horizon the smallest would be smaller than a pixel, and glitter.
    finer *= 1.0 - smoothstep(3.0, 10.0, 1000.0 * px / ((height + 0.16) * (height + 0.16)));
    float dense = broad.g * 0.52 + lump.r * 0.30 + fine * 0.22 + finer * 0.13;
    // The side toward the Moon is the brighter one.
    vec2 moonward = normalize(WIND * MOON.xz / (MOON.y + 0.16) - at);
    float beside = texture2D(skyNoise, bank + moonward * 0.022).g;
    float faces = clamp(0.5 + (broad.g - beside) * 3.6, 0.0, 1.0);
    // A break in them round the Moon.
    float thick = smoothstep(0.44, 0.88, dense) * smoothstep(-0.02, 0.10, way.y) * (1.0 - 0.45 * close);
    // It shines through where they are thin: so their edges are bright, and the middle of a thick one is dark and has
    // only the blue of the sky.
    vec3 lit = vec3(0.0060, 0.0145, 0.0400) + MOONLIGHT * (0.008 + 0.022 * wide
      + (0.045 + 0.26 * wide + 0.50 * glow + 0.40 * close) * exp(-2.6 * thick) * (0.5 + faces));
    float clear = exp(-3.4 * thick);

    // On a flat screen the lens draws what is off to the side longer. A long Moon looks wrong, so there it is kept
    // round. A headset shows every angle as it is.
    vec2 on = vec2(dot(way, MOON_RIGHT), dot(way, cross(MOON_RIGHT, MOON)));
    vec3 ahead = mat3(viewMatrix) * way, middle = mat3(viewMatrix) * MOON;
    if (inHeadset < 0.5 && max(ahead.z, middle.z) < 0.0) on = (middle.xy / middle.z - ahead.xy / ahead.z) * -middle.z;
    on /= MOON_SIZE;
    float r = length(on), edge = px / MOON_SIZE;
    float disc = near > 0.0 ? 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r) : 0.0;

    float dark = clear * clear * (1.0 - glow) * smoothstep(0.03, 0.22, height) * (1.0 - disc);
    if (dark > 0.002) light += (starsAt(way, px, 34.0, 0.62) + 0.6 * starsAt(way.zxy, px, 61.0, 0.55)) * dark;
    if (disc > 0.0) light = mix(light, moonAt(on, r, light), disc);
    light = mix(light, lit, 1.0 - clear);
    #ifdef TONE_MAPPING
      light *= 1.35;
    #endif
    return light;
  }`

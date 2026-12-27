import { ORB_MAX_RINGS } from '../orbMotion'
import { ORB_OUTPUT, ORB_POINT_SIZE } from '../orbShaders'

/** What every part of her shares: how she holds herself, the light on her, and how a point is drawn. */
const FIGURE = /* glsl */ `
uniform float uFlow;
uniform float uOrbit;
uniform float uGlow;
uniform float uScale;
uniform float uVoice;
uniform float uListen;
uniform float uThink;
uniform float uSpeak;
uniform float uPoke;
uniform vec2 uRings[${ORB_MAX_RINGS}];
uniform sampler2D uSpectrum;
uniform sampler2D uWave;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uBright;
uniform vec3 uHot;
uniform mat3 uTurn;
uniform float uLean;
uniform vec3 uMouth;
${ORB_POINT_SIZE}

varying vec4 vColour;
varying float vSize;

const vec3 NECK = vec3(0.0, -0.105, -0.06);

float held;  // 1 for what moves with the head, 0 for the shoulders

vec3 pose(vec3 p) {
  held = smoothstep(-0.2, -0.09, p.y);
  p = mix(p, NECK + uTurn * (p - NECK), held);
  p.z += uLean * smoothstep(-0.4, 0.0, p.y);
  return p;
}

/** The camera, as she sees it. Her model matrix only moves, turns and scales evenly. */
vec3 viewer() {
  return (cameraPosition - modelMatrix[3].xyz) * mat3(modelMatrix) / dot(modelMatrix[0].xyz, modelMatrix[0].xyz);
}

/** 1 for a place that her head or neck hides. */
float hidden(vec3 p, vec3 eye) {
  vec3 size = vec3(0.066, 0.108, 0.088);
  vec3 from = (eye - vec3(0.0, 0.004, -0.05)) / size;
  vec3 way = (p - eye) / size;
  vec3 closest = from + way * clamp(-dot(from, way) / dot(way, way), 0.0, 1.0);
  float head = 1.0 - smoothstep(0.7, 1.0, dot(closest, closest));
  size = vec3(0.046, 0.09, 0.05);
  from = (eye - vec3(0.0, -0.15, -0.065)) / size;
  way = (p - eye) / size;
  closest = from + way * clamp(-dot(from, way) / dot(way, way), 0.0, 1.0);
  return max(head, 1.0 - smoothstep(0.7, 1.0, dot(closest, closest)));
}

/** Light that runs outward from the mouth with each syllable, and from the face when she is touched. */
float ripple(vec3 p) {
  float sum = 0.0;
  float away = distance(p, uMouth);
  for (int i = 0; i < ${ORB_MAX_RINGS}; i++) {
    float d = (away - uRings[i].x * 0.36) / 0.016;
    sum += uRings[i].y * (1.0 - uRings[i].x) * exp(-d * d);
  }
  return sum;
}

/** A band of light that moves slowly down over her. */
float scan(float y) {
  float d = y - mix(0.17, -0.3, fract(uFlow * 0.17));
  return 0.5 * exp(-d * d / 0.00002) + 0.5 * exp(-max(d, 0.0) / 0.03) * step(0.0, d);
}

vec3 wander(vec3 p, float t) {
  return vec3(
    sin(p.y * 31.0 + t) + sin(p.z * 23.0 - t * 1.3),
    sin(p.z * 29.0 + t * 1.1) + sin(p.x * 19.0 - t),
    sin(p.x * 27.0 + t * 0.9) + sin(p.y * 21.0 - t * 1.2)) * 0.5;
}

float random(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

/** Three nested rings around her crown, like the ones of the logo. */
vec3 orbit(float angle, float ring) {
  float r = 0.098 + 0.016 * ring;
  vec3 p = vec3(r * sin(angle), 0.0, r * cos(angle));
  float tilt = 0.42 + 0.1 * ring;
  p.yz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.yz;
  return p + vec3(0.0, 0.07 + 0.012 * ring, -0.045);
}

/** Draws the point: brighter ones are larger, and one too small to see is dimmed instead. */
void shine(vec3 p, float light, float metres, float shown) {
  vec3 colour = mix(uDeep, uMid, smoothstep(0.0, 0.3, light));
  colour = mix(colour, uBright, smoothstep(0.25, 0.7, light));
  colour = mix(colour, uHot, smoothstep(0.65, 1.15, light));
  vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  float size = orbPointSize(length(modelMatrix[0].xyz) * metres, -view.z);
  float cover = min(1.0, size / 1.2);
  vSize = max(size, 1.2) + 1.0;
  gl_PointSize = vSize;
  float a = shown * cover * cover;
  vColour = vec4(colour * a, a);
}
`

export const HOLOGRAM_SKIN_VERTEX = /* glsl */ `
${FIGURE}
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
uniform float uRoom;
uniform float uReach[6];
uniform float uMien[6];

attribute vec3 aNormal;
attribute vec3 aLook;  // tone, openness, room
attribute vec3 aOpen;
attribute vec3 aWide;
attribute vec3 aRound;
attribute vec3 aBlink;
attribute vec3 aBrows;
attribute vec3 aSmile;

void main() {
  vec3 rest = uBoxMin + position * uBoxSize;
  vec3 p = rest
    + aOpen * uReach[0] * uMien[0] + aWide * uReach[1] * uMien[1] + aRound * uReach[2] * uMien[2]
    + aBlink * uReach[3] * uMien[3] + aBrows * uReach[4] * uMien[4] + aSmile * uReach[5] * uMien[5];
  p = pose(p);
  vec3 n = normalize(mix(aNormal, uTurn * aNormal, held));
  float seed = random(float(gl_VertexID) * 0.137 + 1.7);
  float other = random(float(gl_VertexID) * 0.311 + 5.3);

  // The voice: her shoulders ride on its spectrum, her face hardly.
  float band = texture2D(uSpectrum, vec2(min(0.95, abs(rest.x) / 0.14), 0.5)).r;
  p += n * (0.012 * band * (1.0 - held) + (uScale - 1.0) * 0.05 * (1.0 - 0.9 * held));

  // Her lower edge comes apart in sparks that drift up.
  float edge = clamp(max(smoothstep(0.07, 0.125, abs(rest.x)) * (1.0 - held), 1.0 - smoothstep(-0.27, -0.17, rest.y)), 0.0, 1.0) * (1.0 - 0.35 * uListen);
  float life = fract(seed + uFlow * (0.08 + 0.1 * other));
  p += edge * life * (n * 0.03 + vec3(0.0, 0.035, 0.0) + 0.012 * wander(p, uFlow + seed * 6.0));
  float shown = mix(1.0, (1.0 - edge) * 0.7 + 0.5 * edge * sin(3.14 * life) * step(0.72, other), smoothstep(0.0, 0.25, edge));

  // Thinking: her crown comes loose, circles her head and settles again.
  float loose = uThink * smoothstep(0.02, 0.11, rest.y + 0.5 * rest.x + 0.03 * other);
  float turn = fract(other + uOrbit * 0.09);
  float out_ = loose * smoothstep(0.0, 0.25, turn) * (1.0 - smoothstep(0.75, 1.0, turn));
  vec3 round_ = orbit(atan(rest.x, rest.z + 0.045) + (seed - 0.5) * 0.7 + uOrbit * (0.5 + 0.2 * seed), floor(seed * 2.999));
  p = mix(p, round_ + 0.004 * wander(p, seed * 40.0), out_);

  vec3 toViewer = normalize(viewer() - p);
  float facing = dot(n, toViewer);
  float wave = ripple(p);
  p += n * wave * mix(0.007, 0.0015, uSpeak);

  vec3 key = normalize(vec3(-0.5, 0.5, 0.8));
  float open = aLook.y * aLook.y;
  float tone = aLook.x * smoothstep(0.1, 0.75, aLook.x);
  float diffuse = max(0.0, 0.2 + 0.8 * dot(n, key));
  float fill = max(0.0, n.z) * 0.14 + max(0.0, dot(n, normalize(vec3(0.9, 0.0, 0.4)))) * 0.1;
  float gloss = pow(max(0.0, dot(reflect(-key, n), toViewer)), 16.0);
  float front = smoothstep(-0.05, 0.3, facing);
  float rim = pow(1.0 - clamp(facing, 0.0, 1.0), 3.0);
  float light = open * (tone * (0.02 + 0.95 * diffuse * diffuse + fill) + 0.28 * gloss * aLook.x + 0.45 * rim * tone);
  light = mix(0.03, light, front) * (0.75 + 0.3 * uGlow);
  light += front * (0.35 * scan(rest.y) + 0.5 * wave);
  light = mix(light, 0.55 + 0.4 * seed, out_);
  shown *= mix(1.0, 0.75, out_);

  float room = aLook.z * uRoom * mix(0.72, 1.0, clamp(1.6 * facing, 0.0, 1.0));
  float plane = smoothstep(-0.052, -0.008, rest.z);
  float skin = held * plane * front;
  float gain = clamp(1.00 * light + 0.021 * skin, 0.0, 1.0);
  float size = mix(0.43, 1.94, held) * room;
  vec3 localViewer = NECK + (viewer() - vec3(0.0, 0.0, uLean) - NECK) * uTurn;
  float occlusion = smoothstep(-0.058, -0.005, rest.z + 0.04 * normalize(localViewer).x * sign(rest.x));
  float alpha = mix(0.28, 0.57, held) * shown * max(front * occlusion, out_);
  alpha *= mix(0.36, 1.0, smoothstep(0.04, 0.25, aLook.x));
  shine(p, gain, size, alpha);
  vec3 rose = mix(vec3(0.037, 0.006, 0.119), vec3(1.0, 0.52, 0.62), gain);
  float keySide = smoothstep(-0.03, 0.046, -rest.x - 0.009 * n.x);
  vec3 pixel = mix(vColour.rgb, rose * vColour.a, skin * keySide * 0.94);
  float edgeLight = smoothstep(0.1, 0.98, n.x) * (0.24 + 0.75 * rim);
  pixel += vec3(0.05, 0.49, 0.69) * edgeLight * vColour.a;
  // Pigment follows the rest-pose samples when the brow and lip shapes move.
  vec2 lc = vec2(rest.x / 0.023, (rest.y + 0.063) / 0.008);
  float lips = (1.0 - smoothstep(0.6, 1.1, dot(lc, lc))) * skin;
  pixel = mix(pixel, (vec3(0.16, 0.008, 0.065) + gain * vec3(0.76, 0.16, 0.32)) * vColour.a, lips * 0.78 * open);
  vec2 bc = vec2((abs(rest.x) - 0.03) / 0.02, (rest.y - 0.018) / 0.0045);
  float brow = (1.0 - smoothstep(0.45, 1.2, dot(bc, bc))) * (1.0 - smoothstep(0.4, 0.7, aLook.x));
  pixel *= 1.0 - 0.85 * brow;
  vec2 socket = vec2((abs(rest.x) - 0.032) / 0.022, (rest.y - 0.004) / 0.011);
  pixel = mix(pixel, vec3(0.047, 0.016, 0.12) * vColour.a, skin * 0.61 * exp(-1.8 * dot(socket, socket)));
  float trace = 0.5 + 0.5 * cos(1365.0 * rest.y + 2.0 * uFlow);
  vColour.rgb = pixel * (0.91 + 0.12 * trace);
}
`

/** Both the luminous fibres and their moving glints follow the same cubic guides. */
const HAIR_VERTEX = /* glsl */ `
${FIGURE}
uniform sampler2D uStrands;
uniform vec2 uStrandSize;
uniform vec2 uLag;
uniform float uNod;
varying float vAcross;

void main() {
  int strand = int(position.x);
  float seed = fract(position.x * 0.618034);
  float along = position.y;
  #ifdef GLINTS
    along = fract(along + uFlow * (0.072 + 0.064 * uThink) * (0.6 + 0.8 * position.z));
  #endif
  float at = along * (uStrandSize.x - 1.0);
  int last = int(uStrandSize.x) - 1;
  int i = min(int(at), last - 1);
  float f = at - float(i);
  vec3 a = texelFetch(uStrands, ivec2(max(i - 1, 0), strand), 0).xyz;
  vec3 b = texelFetch(uStrands, ivec2(i, strand), 0).xyz;
  vec3 c = texelFetch(uStrands, ivec2(i + 1, strand), 0).xyz;
  vec3 d = texelFetch(uStrands, ivec2(min(i + 2, last), strand), 0).xyz;
  vec3 q = 2.0 * a - 5.0 * b + 4.0 * c - d;
  vec3 r = 3.0 * b - a - 3.0 * c + d;
  vec3 rest = b + 0.5 * f * (c - a + f * (q + f * r));
  vec3 tangent = normalize(c - a + f * (2.0 * q + f * 3.0 * r) + 1e-5);

  // A softly graduated cut: short on her right and sweeping forward past her left jaw.
  float front = smoothstep(-0.12, 0.01, rest.z);
  float side = smoothstep(-0.045, 0.045, rest.x);
  float end = -0.11 - 0.036 * side - 0.032 * front * side + (seed - 0.5) * 0.034;
  float tip = 1.0 - smoothstep(end, end + 0.065, rest.y);
  float flex = (1.0 - smoothstep(end, 0.025, rest.y)) * smoothstep(0.0, 0.4, along);
  float crown = smoothstep(0.021, 0.106, rest.y);
  rest.z += front * (0.004 + 0.011 * crown);
  rest.x -= (2.0 * smoothstep(-0.04, 0.04, rest.x) - 1.0) * front * (0.004 + 0.008 * crown);
  rest.x += crown * 0.009;
  rest.x *= 1.0 - 0.064 * crown - 0.14 * tip;
  rest.z += 0.023 * front * tip;
  // Pin the roots, carry each lock with the skull, let the lengths trail the head.
  float phase = uFlow * 1.85 + 24.0 * rest.y + 17.0 * rest.z + seed * 0.42;
  float lag = mix(uLag.x, uLag.y, side);
  // Follow an arc around the neck. A sideways translation alone makes the
  // trailing side pass through the cheek instead of moving around it.
  float angle = lag * flex * (8.4 + 1.2 * seed);
  vec2 pivot = vec2(0.0, NECK.z);
  rest.xz = pivot + mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * (rest.xz - pivot);
  rest.x += flex * (0.0051 * sin(phase) + 0.18 * lag);
  rest.z += flex * (0.003 * cos(phase * 0.83) + uNod * (0.62 + 0.38 * tip));
  // Sweep a small band of the foremost guides over the brow. Anchor their
  // roots in the part and let the flyaways clear the cheek as she turns.
  if (strand < 52) {
    float u = clamp(along * 2.65, 0.0, 1.0);
    float sweep = 1.0 - cos(u * 1.57);
    float down = max(0.0, along - 0.377);
    float height = 0.039 * seed;
    rest.x = 0.031 - 0.107 * sin(1.62 * u) + 0.007 * seed + 0.01 * sin(7.0 * down);
    rest.y = 0.095 + 0.008 * seed - 0.094 * sweep - height * sin(u * 3.14) - 0.49 * down;
    rest.z = 0.016 + 0.055 * sin(u * 2.65) - 0.006 * seed + down * 0.04;
    float sway = smoothstep(0.21, 0.62, along);
    rest.x += sway * (0.60 * uLag.x + 0.003 * sin(1.6 * uFlow + 3.8 * u + seed));
    rest.z += sway * (uNod + 0.72 * uLag.x);
    end = -0.078 - 0.045 * seed;
    tip = 1.0 - smoothstep(end, end + 0.062, rest.y);
    front = 1.0;
    tangent = normalize(vec3(-0.17 * cos(1.62 * u), -0.146 * sin(u * 1.57) - height * 3.14 * cos(u * 3.14), 0.138 * cos(u * 2.65)));
  }
  // A shorter side part follows the temple. Carry each end toward the
  // shoulder while retaining a little lift through the bend above the ear.
  if (strand >= 52 && strand < 82) {
    float u = clamp(along * 3.9, 0.0, 1.0);
    float down = max(0.0, along - 1.0 / 3.9);
    float sway = smoothstep(0.22, 0.58, along);
    float arc = 1.57 * u;
    float bend = 1.3 * uFlow + 0.73 * seed + along * 16.0;
    rest.x = 0.014 + (0.052 + 0.011 * seed) * sin(arc) + sway * (0.64 * uLag.y + 0.005 * sin(bend));
    rest.y = 0.099 + 0.004 * seed - (0.086 - 0.022 * seed) * (1.0 - cos(arc)) - 0.48 * down;
    rest.z = 0.015 + 0.037 * sin(2.3 * u) - 0.01 * seed + sway * (uNod - 0.7 * uLag.y + 0.006 * cos(bend));
    end = -0.121 - 0.038 * seed;
    tip = 1.0 - smoothstep(end, end + 0.054, rest.y);
    front = 1.0;
    vec3 rootTangent = vec3(0.091 * cos(arc), -0.117 * sin(arc), 0.085 * cos(2.3 * u));
    tangent = normalize(mix(rootTangent, vec3(0.08 * cos(bend), -0.48, -0.096 * sin(bend)), sway));
  }
  // Soft contact with the cheek and jaw, tapering to nothing on the crown.
  // Use a smooth maximum so the contact does not snap at the boundary.
  float cheek = smoothstep(-0.147, -0.045, rest.y) * (1.0 - smoothstep(0.009, 0.043, rest.y));
  float gap = 0.065 + 0.004 * seed - abs(rest.x);
  float push = 0.5 * (gap + sqrt(gap * gap + 0.000032));
  rest.x += sign(rest.x) * push * cheek * front * smoothstep(0.023, 0.046, abs(rest.x));
  vec3 p = NECK + uTurn * (rest - NECK);
  p.z += uLean;
  vec3 eye = viewer();
  vec3 toViewer = normalize(eye - p);
  vec3 direction = uTurn * tangent;
  vec3 localEye = NECK + (eye - vec3(0.0, 0.0, uLean) - NECK) * uTurn;
  float visible = (1.0 - hidden(rest, localEye)) * smoothstep(end - 0.004, end + 0.019, rest.y) * smoothstep(0.0, 0.072, along);

  // Iridescence across the locks, narrow specular bands along them.
  vec3 light = normalize(vec3(-0.38, 0.8, 0.54));
  float halfDot = dot(direction, normalize(light + toViewer));
  // Stagger the broad light bands between locks. A shared white reflection
  // across every strand reads as a metal shell at the part.
  halfDot += (seed - 0.5) * 0.28;
  float spec = pow(max(0.0, 1.0 - halfDot * halfDot), 12.0);
  float beam = pow(max(0.0, 0.5 + 0.5 * sin(rest.y * 51.0 + 17.0 * rest.z - 1.4 * uFlow + seed)), 9.0);
  vec3 tint = mix(vec3(0.96, 0.17, 0.43), vec3(0.033, 0.69, 1.0), smoothstep(-0.081, 0.054, rest.x));
  float power = 0.042 + seed * seed * 0.44 + 0.22 * spec + 0.17 * beam;
  power *= mix(0.46, 1.0, front) * (0.86 + 0.16 * uGlow);
  power += 0.29 * scan(rest.y) + 0.22 * ripple(p);
  vec3 colour = vec3(0.016, 0.006, 0.075) + power * tint + 0.075 * spec * front;
  #ifdef GLINTS
    float sparkle = pow(max(0.0, 0.5 + 0.5 * sin(3.4 * uFlow + position.z * 81.0)), 4.0);
    shine(p, 1.0, 0.0007 + sparkle * 0.0005, visible * (0.032 + 0.48 * sparkle));
    vColour.rgb = (0.35 + tint * 1.35) * vColour.a;
  #else
    vec3 across = normalize(cross(direction, toViewer) + 1e-6);
    p += across * position.z * (0.0029 + 0.0019 * seed) * (1.0 - 0.72 * tip);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    vAcross = position.z;
    vColour = vec4(colour, visible * (0.45 + 0.32 * front));
  #endif
}
`

export const HOLOGRAM_HAIR_VERTEX = '#define GLINTS\n' + HAIR_VERTEX
export const HOLOGRAM_RIBBON_VERTEX = HAIR_VERTEX

export const HOLOGRAM_RIBBON_FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying float vAcross;
varying vec4 vColour;

void main() {
  float stripe = exp(-39.0 * vAcross * vAcross) / (1.0 + 3.0 * fwidth(vAcross));
  float a = uOpacity * vColour.a * (1.0 - smoothstep(0.24, 1.0, abs(vAcross)));
  gl_FragColor = vec4(vColour.rgb * (0.78 + 1.55 * stripe), a);
  ${ORB_OUTPUT}
  gl_FragColor.rgb *= a;
}
`

export const HOLOGRAM_EYE_VERTEX = /* glsl */ `
${FIGURE}
uniform vec3 uEye;
uniform vec2 uLids;
uniform vec4 uLidCurves;
uniform float uShut;
uniform vec2 uGaze;

varying vec2 vIris;
varying vec3 vLid;

void main() {
  float side = position.z;
  float along = position.x;
  float arch = 4.0 * along * (1.0 - along);
  float x = mix(uLids.x - 0.001, uLids.y + 0.001, along);
  float low = uLidCurves.z + uLidCurves.w * arch;
  float high = mix(uLidCurves.x + uLidCurves.y * arch * 0.88, low, uShut);
  high = mix(low, high, smoothstep(0.0, 0.45, arch));
  float slant = 0.0017 * (along - 0.43);
  high += slant;
  low += slant;
  float y = mix(low - 0.0007, high + 0.0019, position.y);
  float offset = x - uEye.x;
  float z = uEye.z + sqrt(max(0.0, 0.000275 - offset * offset)) + 0.0014;
  vec3 p = pose(vec3(side * x, y, z));
  vIris = (vec2(side * offset, y) - uGaze * 0.014 + vec2(0.0, 0.0002)) / 0.0063;
  vLid = vec3(along, y - low, high - y);
  float facing = dot(normalize(viewer() - p), uTurn * vec3(0.2 * side, 0.0, 1.0));
  vColour = vec4(smoothstep(0.02, 0.35, facing));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

export const HOLOGRAM_EYE_FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying vec2 vIris;
varying vec3 vLid;
varying vec4 vColour;

void main() {
  // The reflection stays on the cornea as the pupil travels behind the lids.
  float r = length(vIris);
  float edge = max(0.04, fwidth(r));
  float opening = smoothstep(-0.0001, 0.001, min(vLid.y, vLid.z - 0.00044));
  float fade = smoothstep(0.0, 0.10, min(vLid.x, 1.0 - vLid.x));
  vec3 ink = vec3(0.004, 0.005, 0.035);
  vec3 iris = mix(vec3(0.028, 0.055, 0.34), vec3(0.01, 0.8, 1.0), smoothstep(-0.67, 0.64, -vIris.y));
  iris += 0.24 * exp(-190.0 * (r - 0.58) * (r - 0.58));
  iris = mix(ink, iris, smoothstep(0.50 - edge, 0.5 + edge, r) * (1.0 - smoothstep(0.85 - edge, 0.91, r)));
  vec3 white = vec3(0.34, 0.41, 0.8) * (0.15 + 0.5 * fade * smoothstep(0.0002, 0.006, vLid.z));
  vec3 colour = mix(iris, white, smoothstep(1.0 - edge, 1.0 + edge, r));
  colour += 1.2 * (1.0 - smoothstep(0.12 - edge, 0.14 + edge, length(vIris - vec2(-0.29, 0.27))));
  colour = mix(ink, colour, opening);
  float a = uOpacity * vColour.a * fade * smoothstep(-0.0019, -0.0012, vLid.z);
  gl_FragColor = vec4(colour, a);
  ${ORB_OUTPUT}
  gl_FragColor.rgb *= a;
}
`

export const HOLOGRAM_POINT_FRAGMENT = /* glsl */ `
uniform float uOpacity;

varying vec4 vColour;
varying float vSize;

void main() {

  float inside = clamp(vSize * (0.5 - length(gl_PointCoord - 0.5)), 0.0, 1.0);
  float coverage = inside * uOpacity;
  #ifdef SOFT_SKIN
    vec2 delta = gl_PointCoord - 0.5;
    coverage *= exp(-12.0 * dot(delta, delta));
  #endif
  float a = vColour.a * coverage;
  gl_FragColor = vec4(vColour.rgb / max(0.00001, vColour.a), a);
  ${ORB_OUTPUT}
  gl_FragColor.rgb *= a;
}
`

export const HOLOGRAM_VEIL_VERTEX = /* glsl */ `
${FIGURE}
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
uniform float uReach[6];
uniform float uMien[6];

attribute vec3 aNormal;
attribute vec3 aOpen;

varying vec3 vRest;
varying vec3 vNormal;
varying vec3 vViewer;

void main() {
  vRest = uBoxMin + position * uBoxSize;
  vec2 mouth = vec2(vRest.x / 0.029, (vRest.y + 0.063) / 0.014);
  float recess = 1.0 - smoothstep(0.56, 1.4, dot(mouth, mouth));
  vec3 p = pose(vRest + aOpen * uReach[0] * uMien[0] - vec3(0.0, 0.0, 0.011 * recess));
  vNormal = mix(aNormal, uTurn * aNormal, held);
  vViewer = viewer() - p;
  vColour = vec4(held, scan(vRest.y), ripple(p), step(0.1, dot(aNormal, aNormal)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

export const HOLOGRAM_VEIL_FRAGMENT = /* glsl */ `
uniform float uOpacity;
uniform float uFlow;

varying vec4 vColour;
varying vec3 vRest;
varying vec3 vNormal;
varying vec3 vViewer;

void main() {
  vec3 n = normalize(vNormal + vec3(0.0, 0.0, 1.0 - vColour.w));
  vec3 view = normalize(vViewer);
  float facing = max(0.0, dot(n, view));
  float rim = pow(1.0 - facing, 2.5);
  float key = max(0.0, dot(n, normalize(vec3(-0.56, 0.46, 0.73))));
  float fill = max(0.0, dot(n, normalize(vec3(0.8, 0.1, 0.52))));
  float side = smoothstep(-0.058, 0.045, vRest.x);
  vec3 edge = mix(vec3(0.83, 0.14, 0.4), vec3(0.08, 0.84, 1.0), side);
  vec3 colour = vec3(0.015, 0.008, 0.065) + vec3(0.113, 0.2, 0.5) * fill;
  colour += mix(vec3(0.86, 0.38, 0.49), vec3(0.29, 0.38, 0.85), side) * key * key;
  colour += edge * (rim * 0.66 + 0.15 * vColour.y + 0.16 * vColour.z);
  float chest = 1.0 - smoothstep(-0.179, -0.097, vRest.y);
  vec2 mouth = vec2(vRest.x / 0.025, (vRest.y + 0.063) / 0.006);
  float lip = (1.0 - smoothstep(0.18, 1.3, dot(mouth, mouth))) * smoothstep(0.033, 0.04, vRest.z);
  colour = mix(colour, vec3(0.074, 0.003, 0.025), lip);
  // Faint, antialiased scan lines wrap around the shell in head space.
  float frequency = 1480.0;
  float fade = 1.0 - smoothstep(1.6, 3.1, fwidth(vRest.y) * frequency);
  float scanLine = 0.5 + 0.5 * cos(vRest.y * frequency + 0.8 * uFlow);
  colour *= 1.0 - 0.147 * scanLine * fade;
  vec2 mark = (vRest.xy - vec2(-0.044, -0.014)) * 1000.0;
  float id = clamp(floor(mark.x / 4.3 + 0.5), -2.0, 0.0);
  float pin = length(mark - vec2(4.3, -1.2) * id);
  float pearl = exp(-pin * pin * 0.29) + 1.0 - smoothstep(0.62, 1.2, pin);
  colour += vec3(1.7, 1.15, 0.63) * pearl * smoothstep(0.012, 0.035, vRest.z);
  float bottom = vRest.y - length(vec2(vRest.x, 0.04)) * 0.37;
  float a = smoothstep(-0.266, -0.146, bottom) * uOpacity;
  float contour = sin(690.0 * (bottom - 0.025 * vRest.z) + uFlow);
  float trace = pow(max(0.0, contour), 6.0);
  colour = mix(colour, (0.04 + 1.2 * trace) * edge, chest);
  a *= mix(0.99, 0.66 + 0.29 * trace, chest);
  if (vColour.w < 0.5) colour = vec3(0.015, 0.002, 0.012);
  if (a < 0.014) discard;
  gl_FragColor = vec4(colour, a);
  ${ORB_OUTPUT}
  gl_FragColor.rgb *= a;
}
`

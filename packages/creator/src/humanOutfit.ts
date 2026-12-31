import {
  BufferGeometry,
  Float32BufferAttribute,
  MathUtils,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type Scene,
  type Skeleton
} from 'three'
import { markFabric, markFittedTop } from './fabric'
import { drapeMaterial, hem, topMaterial } from './humanOutfitTextile'

export const humanOutfits = ['captured', 'vest', 'jacket', 'jersey', 'cape', 'apron'] as const
export type HumanOutfit = (typeof humanOutfits)[number]
type Cut = Exclude<HumanOutfit, 'captured'>
type Original = {
  body: BufferGeometry
  top: BufferGeometry
  fabric: MeshStandardMaterial
  pins: number[]
}
const sources = new WeakMap<Scene, Original>()

function bindPoint(rig: Skeleton, name: string, height: number) {
  const idx = rig.bones.findIndex((b) => b.name === name)
  return new Vector3().setFromMatrixPosition(rig.boneInverses[idx].clone().invert()).divideScalar(height)
}

// Distance to the cuff plane measured along the captured upper arm or forearm.
// Bind matrices, rather than posed bone transforms, keep the fit stable while
// changing garments mid-animation.
function sleeve(rig: Skeleton, side: string, height: number, cut: Cut) {
  const shoulder = bindPoint(rig, side + 'Arm', height)
  const elbow = bindPoint(rig, side + 'ForeArm', height)
  const wrist = bindPoint(rig, side + 'Hand', height)
  const [a, b, t] = cut === 'jacket' ? [elbow, wrist, 0.86] : [shoulder, elbow, cut === 'jersey' ? 0.47 : 0.71]
  const d = new Vector3().subVectors(b, a).normalize()
  const end = new Vector3().lerpVectors(a, b, t)
  return (x: number, y: number) => (end.x - x) * d.x + (end.y - y) * d.y
}

type Panel = ReturnType<typeof panel>
function panel() {
  const p: number[] = [],
    n: number[] = [],
    uv: number[] = [],
    ids: number[] = [],
    w: number[] = [],
    tones: number[] = [],
    indices: number[] = [],
    pins: number[] = []
  function geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    if (n.length) g.setAttribute('normal', new Float32BufferAttribute(n, 3))
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    if (tones.length) g.setAttribute('color', new Float32BufferAttribute(tones, 3))
    g.setAttribute('skinIndex', new Uint16BufferAttribute(ids, 4))
    g.setAttribute('skinWeight', new Float32BufferAttribute(w, 4))
    g.setIndex(indices)
    return g
  }
  return { p, n, uv, ids, w, indices, pins, tones, geometry }
}

// Re-cut the captured triangles. At a cut edge the two pieces must receive
// identical interpolated binding weights, including on atlas duplicates.
function tailor(source: Original, rig: Skeleton, cut: Cut, height: number) {
  const garment = panel(),
    body = panel()
  const left = sleeve(rig, 'Left', height, cut),
    right = sleeve(rig, 'Right', height, cut)
  const arms = rig.bones.map((b) => /^(Left|Right)(Arm|ForeArm|Hand)/.test(b.name))
  const clamp = MathUtils.clamp
  const normal = new Vector3()
  for (const g of [source.body, source.top]) {
    const { position, normal: normals, uv, skinIndex, skinWeight } = g.attributes
    const count = position.count
    const depth = new Float32Array(count)
    const seen = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()]
    for (let i = 0; i < count; i++) {
      const x = position.getX(i) / height,
        y = position.getY(i) / height,
        z = position.getZ(i) / height
      let arm = 0
      for (let k = 0; k < 4; k++) if (arms[skinIndex.getComponent(i, k)]) arm += skinWeight.getComponent(i, k)
      const neck = clamp(1 - Math.abs(x) / 0.038, 0, 1)
      const collar =
        0.835 +
        0.017 * MathUtils.smoothstep(-z, 0, 0.04) -
        (cut === 'vest' ? 0.053 : cut === 'jersey' ? 0.03 : 0.009) * neck * clamp((z + 0.022) / 0.04, 0, 1)
      const core = Math.min(y - hem(cut), (0.62 - arm) * 0.065)
      const width = Math.abs(x)
      const region =
        cut === 'vest'
          ? Math.min(y - hem(cut), 0.094 - width + 0.009 * MathUtils.smoothstep(0.78 - y, 0, 0.15))
          : Math.max(core, Math.min((x > 0 ? left : right)(x, y), y - 0.48))
      depth[i] = Math.min(collar - y, region)
    }
    function vertex(out: Panel, chart: number, a: number, b = a) {
      // Order edges so adding the same seam from adjacent triangles always
      // performs the same interpolation, even at a texture boundary.
      if (a > b) [a, b] = [b, a]
      const key = a * count + b
      const found = seen[chart].get(key)
      if (found !== undefined) return found
      const i = out.p.length / 3
      seen[chart].set(key, i)
      const t = a === b ? 0 : depth[a] / (depth[a] - depth[b])
      const mix = (v: number, w: number) => v * (1 - t) + w * t
      const x = mix(position.getX(a), position.getX(b)) / height
      const y = mix(position.getY(a), position.getY(b)) / height
      const z = mix(position.getZ(a), position.getZ(b)) / height
      normal
        .set(
          mix(normals.getX(a), normals.getX(b)),
          mix(normals.getY(a), normals.getY(b)),
          mix(normals.getZ(a), normals.getZ(b))
        )
        .normalize()
      out.n.push(normal.x, normal.y, normal.z)
      let ease = 0
      if (out === garment) {
        const q = a === b ? depth[a] : 0
        if (q === 0) out.pins.push(i)
        const padding = cut === 'vest' ? 0.006 : cut === 'jersey' ? 0.002 : 0.004
        const quilting = cut === 'vest' ? Math.cos(((y + 0.2 * Math.abs(x)) * Math.PI * 2) / 0.036) * 0.0016 : 0
        const seam = Math.exp(-(((q - 0.006) / 0.0035) ** 2)) * 0.0017
        const waist = Math.exp(-(((y - 0.562) / 0.068) ** 2))
        const folds = waist * Math.sin(y * 203 + Math.cos(x * 43) * 2.1) * 0.0011
        ease = MathUtils.smoothstep(q, 0, 0.007) * (padding + quilting + seam + folds)
        const shade =
          0.52 + 0.48 * MathUtils.smoothstep(q, 0, 0.006) - 0.21 * Math.exp(-(((q - 0.011) / 0.003) ** 2)) + folds * 55
        const channel = clamp(shade, 0, 1)
        out.tones.push(channel, channel, channel)
        out.uv.push(
          clamp(0.5 + x / 0.6, 0.002, 0.998),
          (chart === 1 ? 0 : 0.5) + clamp((y - 0.42) / 0.92, 0.002, 0.498)
        )
      } else out.uv.push(mix(uv.getX(a), uv.getX(b)), mix(uv.getY(a), uv.getY(b)))
      out.p.push((x + normal.x * ease) * height, (y + normal.y * ease) * height, (z + normal.z * ease) * height)
      if (a === b) {
        for (let k = 0; k < 4; k++) {
          out.ids.push(skinIndex.getComponent(a, k))
          out.w.push(skinWeight.getComponent(a, k))
        }
      } else {
        const weights = new Map<number, number>()
        for (const id of [a, b])
          for (let k = 0; k < 4; k++) {
            const bone = skinIndex.getComponent(id, k)
            weights.set(bone, (weights.get(bone) ?? 0) + skinWeight.getComponent(id, k) * (id === a ? 1 - t : t))
          }
        const sorted = Array.from(weights)
          .sort((a, b) => b[1] - a[1] || a[0] - b[0])
          .slice(0, 4)
        const total = sorted.reduce((s, p) => s + p[1], 0)
        for (let k = 0; k < 4; k++) {
          out.ids.push(sorted[k]?.[0] ?? 0)
          out.w.push((sorted[k]?.[1] ?? 0) / total)
        }
      }
      return i
    }
    const faces = g.index!.array
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f],
        b = faces[f + 1],
        c = faces[f + 2]
      const chart = position.getZ(a) + position.getZ(b) + position.getZ(c) > -0.055 * height ? 1 : 2
      if (depth[a] >= 0 && depth[b] >= 0 && depth[c] >= 0) {
        garment.indices.push(vertex(garment, chart, a), vertex(garment, chart, b), vertex(garment, chart, c))
      } else if (depth[a] <= 0 && depth[b] <= 0 && depth[c] <= 0) {
        body.indices.push(vertex(body, 0, a), vertex(body, 0, b), vertex(body, 0, c))
      } else {
        for (const out of [body, garment]) {
          const section = out === body ? 0 : chart,
            sign = out === body ? -1 : 1
          const polygon = []
          for (let k = 0; k < 3; k++) {
            const p = faces[f + k],
              q = faces[f + ((k + 1) % 3)]
            if (depth[p] * sign >= 0) polygon.push(vertex(out, section, p))
            if (depth[p] * depth[q] < 0) polygon.push(vertex(out, section, p, q))
          }
          for (let k = 2; k < polygon.length; k++) out.indices.push(polygon[0], polygon[k - 1], polygon[k])
        }
      }
    }
  }
  return { body: body.geometry(), top: garment.geometry(), pins: garment.pins }
}

// One welded, two-sided cloth panel. Anchor the yoke to the measured back
// profile at the shoulders. Lower rows follow the spine/hips in a GLB viewer
// without a solver, and become movable particles with Workshop fabric.
function drape(top: SkinnedMesh, height: number, color: string, accent: string, apron: boolean) {
  const pos = top.geometry.attributes.position
  const cloth = panel(),
    cols = 17,
    rows = apron ? 15 : 19
  const profile = new Float32Array(cols).fill(1)
  const sign = apron ? -1 : 1
  const attach = apron ? 0.592 : 0.779
  let far = 0
  const half = apron ? 0.076 : 0.079
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / height,
      y = pos.getY(i) / height,
      z = (sign * pos.getZ(i)) / height
    if (y < 0.465 || y > attach + 0.022 || Math.abs(x) > 0.112) continue
    far = Math.min(far, z)
    if (y < attach - 0.019 || y > attach + 0.013) continue
    const col = Math.round(((x / half + 1) * (cols - 1)) / 2)
    if (col >= 0 && col < cols) profile[col] = Math.min(z, profile[col])
  }
  for (let i = 0; i < cols; i++) if (profile[i] === 1) profile[i] = far
  const rig = top.skeleton
  const spine = ['Hips', 'Spine', 'Spine1', 'Spine2'].map((name) => rig.bones.findIndex((b) => b.name === name))
  const pins: number[] = []
  for (let j = 0; j < rows; j++) {
    const v = j / (rows - 1)
    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1),
        s = 2 * u - 1
      const x = (half + (apron ? 0.019 : 0.07) * v) * s
      const y = attach - v * (apron ? 0.32 : 0.54 - 0.036 * s * s)
      const fold = Math.sin(u * 8 * Math.PI) * (apron ? 0.003 : 0.009) * v
      const z =
        sign *
        (MathUtils.lerp(profile[i], far, MathUtils.smoothstep(v, 0, 0.22)) -
          0.0025 -
          (apron ? 0.028 : 0.077) * v +
          fold)
      cloth.p.push(x * height, y * height, z * height)
      cloth.uv.push(u, v)
      const t = MathUtils.clamp((y - 0.515) * 12, 0, 3),
        k = Math.floor(t)
      cloth.ids.push(spine[k], t > k ? spine[k + 1] : 0, 0, 0)
      cloth.w.push(1 - (t - k), t - k, 0, 0)
      const id = i + j * cols
      if (!j) pins.push(id)
      if (j > 0 && i > 0) cloth.indices.push(id - cols - 1, id - cols, id, id - cols - 1, id, id - 1)
    }
  }
  const g = cloth.geometry()
  g.computeVertexNormals()
  const mesh = new SkinnedMesh(g, drapeMaterial(color, accent, apron))
  mesh.name = apron ? 'WorkshopApron' : 'WorkshopCape'
  mesh.bind(rig, top.bindMatrix)
  mesh.frustumCulled = false
  markFabric(mesh, pins, { height })
  return mesh
}

function discard(mesh: SkinnedMesh) {
  mesh.geometry.dispose()
  if (mesh.material instanceof MeshStandardMaterial) {
    mesh.material.map?.dispose()
    mesh.material.dispose()
  }
}

export function dressHuman(scene: Scene, outfit: HumanOutfit, color = '#205767', accent = '#edbf75') {
  const height = scene.userData.captureRig?.height
  const body = scene.getObjectByName('CapturedBody')
  const top = scene.getObjectByName('Wolf3D_Outfit_Top')
  if (!height || !(body instanceof SkinnedMesh) || !(top instanceof SkinnedMesh))
    throw Error('Create a photo avatar first.')
  if (!humanOutfits.includes(outfit) || ![color, accent].every((t) => /^#[0-9a-f]{6}$/i.test(t)))
    throw Error('Choose a photo outfit and six-digit colors.')
  const original = sources.get(scene) ?? {
    body: body.geometry,
    top: top.geometry,
    pins: top.userData.scanPins,
    fabric: top.material
  }
  const next =
    outfit === 'captured'
      ? original
      : {
          ...tailor(original, top.skeleton, outfit, height),
          fabric: topMaterial(outfit, color, accent)
        }
  const extra = scene.getObjectByName('WorkshopCape') ?? scene.getObjectByName('WorkshopApron')
  if (extra instanceof SkinnedMesh) {
    extra.removeFromParent()
    discard(extra)
  }
  if (body.geometry !== next.body) {
    body.geometry.dispose()
    top.geometry.dispose()
    if (top.material !== original.fabric) {
      top.material.map?.dispose()
      top.material.dispose()
    } else original.fabric.dispose()
    body.geometry = next.body
    top.geometry = next.top
    top.userData.scanPins = next.pins
    top.material = next.fabric
    for (const part of [body, top]) {
      if (part.boundingBox) part.computeBoundingBox()
      if (part.boundingSphere) part.computeBoundingSphere()
    }
  }
  if (outfit === 'captured') {
    sources.delete(scene)
    delete scene.userData.captureRig.outfit
  } else {
    sources.set(scene, original)
    scene.userData.captureRig.outfit = { style: outfit, color, accent }
    if (outfit === 'cape' || outfit === 'apron') scene.add(drape(top, height, color, accent, outfit === 'apron'))
  }
  markFittedTop(scene)
  scene.updateMatrixWorld(true)
}

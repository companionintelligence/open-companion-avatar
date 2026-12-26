import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

import { HologramFace } from './hologramFace'
import { readHologram, type HologramFile } from './hologramFile'
import { hairRibbons, HologramHair } from './hologramHair'
import {
  HOLOGRAM_EYE_FRAGMENT,
  HOLOGRAM_EYE_VERTEX,
  HOLOGRAM_HAIR_VERTEX,
  HOLOGRAM_POINT_FRAGMENT,
  HOLOGRAM_RIBBON_FRAGMENT,
  HOLOGRAM_RIBBON_VERTEX,
  HOLOGRAM_SKIN_VERTEX,
  HOLOGRAM_VEIL_FRAGMENT,
  HOLOGRAM_VEIL_VERTEX
} from './hologramShaders'
import { HOLOGRAM_URL } from '../orbCatalog'
import { mouthShape } from '../orbMouth'
import { seededRandom } from '../orbRandom'
import { ORB_BLENDING, type OrbBodyProps } from '../orbUniforms'

/** Her size, and how far her eyes are above the middle of the picture. */
const SIZE = 0.92
const EYE_HEIGHT = 0.045
const HAIR_POINTS = 7200

function skinGeometry(file: HologramFile, share: number): THREE.BufferGeometry {
  const moving = Math.round(file.moving * share)
  const still = Math.round(file.still * share)
  const count = moving + still
  const pick = <T extends Uint16Array | Uint8Array | Int8Array>(from: T, size: number): T => {
    const to = from.slice(0, count * size) as T
    to.set(from.subarray(file.moving * size, (file.moving + still) * size), moving * size)
    return to
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(pick(file.places, 3), 3, true))
  geometry.setAttribute('aNormal', new THREE.BufferAttribute(pick(file.normals, 3), 3, true))
  geometry.setAttribute('aLook', new THREE.BufferAttribute(pick(file.looks, 3), 3, true))
  const all = file.shapes.length
  file.shapes.forEach((name, s) => {
    const offsets = new Int8Array(3 * count)
    for (let i = 0; i < moving; i++) offsets.set(file.offsets.subarray(3 * (i * all + s), 3 * (i * all + s) + 3), 3 * i)
    geometry.setAttribute(`a${name[0].toUpperCase()}${name.slice(1)}`, new THREE.BufferAttribute(offsets, 3, true))
  })
  return geometry
}

function hairGeometry(strands: number, count: number): THREE.BufferGeometry {
  const random = seededRandom(7)
  const points = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) points.set([i % strands, random(), random()], 3 * i)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3))
  return geometry
}

function strandTexture({ strandPlaces, nodes, strands, min, size }: HologramFile): THREE.DataTexture {
  const data = new Float32Array(4 * nodes * strands)
  for (let i = 0; i < nodes * strands; i++) {
    for (let axis = 0; axis < 3; axis++) data[4 * i + axis] = min[axis] + (strandPlaces[3 * i + axis] / 65535) * size[axis]
  }
  const texture = new THREE.DataTexture(data, nodes, strands, THREE.RGBAFormat, THREE.FloatType)
  texture.needsUpdate = true
  return texture
}

function eyeGeometry(): THREE.BufferGeometry {
  // A short strip over each cornea. The vertex shader curves its edges along the lids.
  const places: number[] = []
  const triangles: number[] = []
  const intervals = 20
  for (const side of [1, -1]) {
    for (let i = 0; i <= intervals; i++) {
      const v = places.length / 3
      const x = side > 0 ? i / intervals : 1 - i / intervals
      places.push(x, 0, side, x, 1, side)
      if (i > 0) triangles.push(v - 2, v, v - 1, v - 1, v, v + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3))
  geometry.setIndex(triangles)
  return geometry
}

function veilGeometry(file: HologramFile): THREE.BufferGeometry {
  // An unlit back to the open mouth keeps the neck and room from shining
  // through the moving lips. Zero normals distinguish it from the skin.
  const v = file.veil
  const coords = new Uint16Array(3 * (v + 4))
  const normals = new Int8Array(coords.length)
  const jaw = new Int8Array(coords.length)
  const indices = new Uint16Array(file.veilTriangles.length + 6)
  coords.set(file.veilPlaces)
  normals.set(file.veilNormals)
  jaw.set(file.veilJaw)
  indices.set(file.veilTriangles)
  const places = new THREE.BufferAttribute(coords, 3, true)
  for (let i = 0; i < 4; i++) {
    const x = file.mouth[0] + (i % 2 ? 0.027 : -0.027)
    const y = file.mouth[1] + (i >= 2 ? 0.014 : -0.022)
    places.setXYZ(v + i, (x - file.min[0]) / file.size[0], (y - file.min[1]) / file.size[1], (file.mouth[2] - 0.036 - file.min[2]) / file.size[2])
  }
  indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], file.veilTriangles.length)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', places)
  geometry.setAttribute('aNormal', new THREE.BufferAttribute(normals, 3, true))
  geometry.setAttribute('aOpen', new THREE.BufferAttribute(jaw, 3, true))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  return geometry
}

export default function HologramBody({ uniforms, detail }: OrbBodyProps) {
  const bytes = useLoader(THREE.FileLoader, HOLOGRAM_URL, (loader) => loader.setResponseType('arraybuffer')) as ArrayBuffer
  const file = useMemo(() => readHologram(bytes), [bytes])
  const share = Math.min(1, 0.35 + 0.65 * detail)
  const parts = useMemo(
    () => ({
      veil: veilGeometry(file),
      ribbons: hairRibbons(file.strands, file.nodes, detail > 0.55 ? 2 : 1),
      skin: skinGeometry(file, share),
      hair: hairGeometry(file.strands, Math.round(HAIR_POINTS * detail)),
      eyes: eyeGeometry(),
      strands: strandTexture(file)
    }),
    [file, share, detail]
  )
  useEffect(() => () => Object.values(parts).forEach((part) => part.dispose()), [parts])

  const hair = useMemo(() => new HologramHair(), [])
  const face = useMemo(() => new HologramFace(), [])
  const own = useMemo(
    () => ({
      ...uniforms,
      uBoxMin: { value: new THREE.Vector3(...file.min) },
      uBoxSize: { value: new THREE.Vector3(...file.size) },
      uRoom: { value: file.room / Math.sqrt(share) },
      uReach: { value: file.reach },
      uMien: { value: file.shapes.map(() => 0) },
      uMouth: { value: new THREE.Vector3(...file.mouth) },
      uTurn: { value: new THREE.Matrix3() },
      uLean: { value: 0 },
      uStrands: { value: parts.strands },
      uStrandSize: { value: new THREE.Vector2(file.nodes, file.strands) },
      uEye: { value: new THREE.Vector3(...file.eye) },
      uGaze: { value: new THREE.Vector2() },
      uLids: { value: new THREE.Vector2(file.lids.from, file.lids.to) },
      uLidCurves: { value: new THREE.Vector4(...file.lids.high, ...file.lids.low) },
      uShut: { value: 0 },
      uLag: { value: hair.lag },
      uNod: { value: 0 }
    }),
    [uniforms, file, parts, share, hair]
  )

  const group = useMemo(() => ({ current: null as THREE.Group | null }), [])
  const scratch = useMemo(() => ({ viewer: new THREE.Vector3(), turn: new THREE.Matrix4(), euler: new THREE.Euler() }), [])
  useFrame(({ camera }, dt) => {
    if (!group.current) return
    const { viewer, turn, euler } = scratch
    group.current.worldToLocal(viewer.setFromMatrixPosition(camera.matrixWorld))
    const pose = face.step(
      {
        listen: uniforms.uListen.value,
        think: uniforms.uThink.value,
        speak: uniforms.uSpeak.value,
        poke: uniforms.uPoke.value,
        voice: uniforms.uVoice.value,
        flow: uniforms.uFlow.value,
        mouth: mouthShape(uniforms.uSpectrum.value.image.data as Uint8Array, uniforms.uVoice.value, uniforms.uSparkle.value),
        viewerYaw: Math.atan2(viewer.x, viewer.z),
        viewerPitch: Math.atan2(viewer.y, Math.hypot(viewer.x, viewer.z))
      },
      THREE.MathUtils.clamp(dt, 0, 0.1)
    )
    own.uTurn.value.setFromMatrix4(turn.makeRotationFromEuler(euler.set(-pose.pitch, pose.yaw, pose.roll, 'YXZ')))
    hair.step(pose.yaw, pose.roll, dt, pose.pitch)
    own.uNod.value = hair.nod
    own.uLean.value = pose.lean
    own.uGaze.value.set(pose.eyeYaw, pose.eyePitch)
    own.uShut.value = pose.blink
    own.uMien.value = [pose.open, pose.wide, pose.round, pose.blink, pose.brows, pose.smile]
  })

  return (
    <group ref={group} scale={SIZE} position={[0, EYE_HEIGHT, 0]}>
      <mesh geometry={parts.veil} frustumCulled={false} renderOrder={10}>
        <shaderMaterial vertexShader={HOLOGRAM_VEIL_VERTEX} fragmentShader={HOLOGRAM_VEIL_FRAGMENT} uniforms={own} {...ORB_BLENDING} depthWrite />
      </mesh>
      <points geometry={parts.skin} frustumCulled={false} renderOrder={11}>
        <shaderMaterial defines={{ SOFT_SKIN: 1 }} vertexShader={HOLOGRAM_SKIN_VERTEX} fragmentShader={HOLOGRAM_POINT_FRAGMENT} uniforms={own} {...ORB_BLENDING} />
      </points>
      <mesh geometry={parts.eyes} frustumCulled={false} renderOrder={12}>
        <shaderMaterial vertexShader={HOLOGRAM_EYE_VERTEX} fragmentShader={HOLOGRAM_EYE_FRAGMENT} uniforms={own} {...ORB_BLENDING} />
      </mesh>
      <mesh geometry={parts.ribbons} frustumCulled={false} renderOrder={13}>
        <shaderMaterial
          vertexShader={HOLOGRAM_RIBBON_VERTEX}
          fragmentShader={HOLOGRAM_RIBBON_FRAGMENT}
          uniforms={own}
          side={THREE.DoubleSide}
          forceSinglePass
          {...ORB_BLENDING}
        />
      </mesh>
      <points geometry={parts.hair} frustumCulled={false} renderOrder={14}>
        <shaderMaterial vertexShader={HOLOGRAM_HAIR_VERTEX} fragmentShader={HOLOGRAM_POINT_FRAGMENT} uniforms={own} {...ORB_BLENDING} />
      </points>
    </group>
  )
}

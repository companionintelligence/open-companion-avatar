import * as T from 'three'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { LocalRoomState } from '../../splats/localRoomState'
import { director } from '../../../../services/stage'
import { roomName } from '../scenes/sceneSpec'
import { Kit, fract } from '../dioramas/kit'
import { episodes, type JourneyScene } from './episodes'
import { entryPlants } from './entryPlants'
import { surveys } from './places'

// The theatre exists only while the cast is performing in an unscanned studio.
// Keep every solid part outside the clear rehearsal square.
function rehearsal(k: Kit) {
  const iron = '#272835',
    oak = '#8d6751'
  for (let i = -22; i <= 22; i++) {
    const z = i * 0.19
    for (let j = -2; j <= 2; j++)
      k.box(
        [j * 2.19 + (i % 2) * 0.71, -0.045, z],
        [2.18, 0.085, 0.187],
        k.pick([oak, '#996d4e', '#805e45', '#71513c'])
      )
  }
  k.box([0, 2.39, -4.02], [10, 5, 0.19], iron)
  k.box([0, 2.37, -3.86], [5.8, 3.16, 0.07], '#d9bf92')
  for (const s of [-1, 1]) {
    k.box([s * 4.52, 2, 0], [0.28, 5.5, 9], iron)
    for (let i = 0; i < 19; i++) {
      const x = s * (2.34 + 0.111 * i)
      k.drum(
        [x, 2.29, -3.89 + 0.067 * Math.sin(i * 2)],
        0.114,
        0.162,
        4.57,
        k.pick(['#50242b', '#802d2d', '#6b2129']),
        10
      )
    }
    for (const z of [-3, -0.4, 2.4]) {
      k.box([s * 4.17, 2.28, z], [0.17, 4.6, 0.21], oak)
      k.beam([s * 4.17, 2.47, z], [s * 2.77, 4.18, z], 0.098, oak)
      k.box([0, 4.26, z], [8.56, 0.19, 0.12], oak)
      const x = s * 2.4
      k.beam([x, 4.19, z], [x, 3.55, z], 0.055, iron)
      k.drum([x, 3.46, z], 0.19, 0.27, 0.45, iron, 18, undefined, false, [0, 0, -s * 0.62])
      k.halo([x - 0.18 * s, 3.21, z], 1.23, '#ffc47b', 0.54)
    }
    k.add(new T.SpotLight(s < 0 ? '#ffb671' : '#92b6ff', 24, 8, 0.59, 0.57), [s * 2.2, 3.25, 2.36])
    for (const z of [-1, 1])
      for (const angle of [-0.76, 0.76]) k.box([1.31 * s, 0.003, z], [0.21, 0.004, 0.034], '#d5c38f', [0, angle, 0])
  }
  k.box([0, 4.51, 0], [9, 0.1, 10], iron)
}

function stageLighting(k: Kit, scene: JourneyScene) {
  const studio = scene.id === 'none'
  if (studio) rehearsal(k)
  const device = episodes[scene.id].first.replace(/^(show|start)-/, '')
  const item = scene.stage.things.find((t) => t.id === device) ?? scene.stage.things[0]
  const [x, y, z] = item?.at ?? [0, 2, -3.45]
  const { accent, warmth, bend } = surveys[scene.id]
  const light = k.add(new T.PointLight(accent, 0, 3.2), [x, y + 0.42, z + 0.36])
  const rim = k.add(new T.PointLight(warmth, 0.84, 5.4), [bend, 2.47, -1.12])
  const steam = scene.id === 'kitchen'
  k.particles(92, [warmth, accent, '#f8eed2'], (o, i, t, phase) => {
    const a = fract(i * 0.7223 + t * (0.035 + 0.016 * Math.sin(i))),
      u = fract(0.6316 * i) - 0.5
    const rise = steam && phase > 0 && i < 48
    const v = rise ? fract(t * 0.32 + i * 0.51) : a
    o.position.set(
      rise ? x + 0.125 * Math.sin(9 * v + i) : x + u * 2.8 + 0.3 * Math.sin(i + t * 0.24),
      rise ? y + 0.13 + v * 0.83 : 0.22 + v * 2.42,
      rise ? z + 0.084 * Math.cos(i) : z + 0.7 + Math.cos(i * 5.2 + t * 0.088) * 1.25
    )
    o.scale.setScalar((rise ? 0.008 : 0.0025) * Math.sin(v * Math.PI))
  })
  k.ticks.push((t, active) => {
    light.intensity = active ? 1.94 + 0.15 * Math.sin(t * 4.2) : 0.19
    if (studio) rim.intensity = 0.82 + 0.23 * Math.sin(t * 2.7)
  })
}

// Whether anything of the room is to be seen. Its files are far larger than a
// potted plant, which would hang in empty space until they are there.
function standing(node?: T.Object3D): boolean {
  return !!node?.visible && ('isMesh' in node || 'isPoints' in node || node.children.some(standing))
}

// Raking colour from the active appliance and motes lit only inside its cone.
// Keep a stable light count while the actor opens and closes switches.
export default function HouseLight({ scene, live }: { scene: JourneyScene; live: boolean }) {
  const [{ data }] = useSimpleStore(LocalRoomState)
  const target = useRef<T.Group>(null)
  const current = useRef<Kit | null>(null)
  useLayoutEffect(() => {
    if (scene.id === 'none' && data) return
    const k = new Kit(),
      parent = target.current!
    current.current = k
    if (live) stageLighting(k, scene)
    entryPlants(k, scene.id)
    k.finish()
    parent.add(k.root)
    return () => {
      current.current = null
      parent.remove(k.root)
      k.dispose()
    }
  }, [scene, data, live])
  useFrame(({ clock }) => {
    const group = target.current!
    group.visible = scene.id === 'none' || standing(group.parent?.getObjectByName(roomName))
    const phase = director.using.length || director.showing ? 1 : 0
    for (const tick of current.current?.ticks ?? []) tick(clock.elapsedTime, phase)
  })
  return <group ref={target} name="Practical lights" />
}

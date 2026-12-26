import { useGLTF, useTexture } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { FogExp2, type Group } from 'three'
import { director } from '../../../../services/stage'
import { worldAssets, worldFiles } from '../dioramas/worldAssets'
import type { SceneSpec } from '../scenes/sceneSpec'
import { episodes } from './episodes'
import { buildField } from './fieldSet'

export default function Field({ scene }: { scene: SceneSpec }) {
  const id = episodes[scene.id].terrain
  const files = useMemo(() => worldFiles(id), [id])
  const maps = useTexture(files.maps)
  const models = useGLTF(files.models)
  const assets = useMemo(() => worldAssets(id, maps, models), [id, maps, models])
  const target = useRef<Group>(null)
  const field = useRef<ReturnType<typeof buildField> | undefined>(undefined)
  const world = useThree((state) => state.scene)
  useLayoutEffect(() => {
    const fog = world.fog
    world.fog =
      id === 'star-ferry'
        ? null
        : new FogExp2(id === 'aurora-post' ? '#7994ab' : id === 'storm-orchard' ? '#6a7782' : '#293f59', 0.022)
    const group = target.current!
    const set = buildField(scene, assets)
    group.add(set.root)
    field.current = set
    return () => {
      world.fog = fog
      group.remove(set.root)
      field.current = undefined
      set.dispose()
    }
  }, [scene, world, id, assets])
  useFrame(({ clock }) => field.current?.tick(clock.elapsedTime, director.using))
  return <group ref={target} />
}

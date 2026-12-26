import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { levelOf } from '../levels'
import { Air } from './concertStage/Air'
import { Boards } from './concertStage/Boards'
import { makeClock } from './concertStage/clock'
import { Heads } from './concertStage/Heads'
import { makeReach } from './concertStage/plume'
import { Plumes } from './concertStage/Plumes'
import { makeRig } from './concertStage/rig'
import { Sparks } from './concertStage/Sparks'
import { readSwitch, switchOf } from './concertStage/switches'
import type { ShowProps } from './shaderKit'

/**
 * What is drawn in this scene besides the room: the lamps that turn, and four layers that are laid over the picture.
 *
 * The layers are all drawn in one and the same way: seen from their front, with the same blending, and without
 * `discard`. To change over between two ways of drawing can cost more than the layer itself.
 */
export function ConcertStage({ small }: ShowProps) {
  const rig = useMemo(makeRig, [])
  const reach = useMemo(makeReach, [])
  const [show, sparks, smoke, work] = useMemo(() => ['lights', 'sparks', 'smoke', 'work'].map(levelOf), [])
  const clock = useMemo(() => makeClock('lights'), [])
  const [spray, puff] = useMemo(() => ['sparks', 'smoke'].map(switchOf), [])
  // Before the layers, which are drawn by it, and after the levels. One that is a frame behind would take a switch that
  // is turned for the first time as one that has long been on.
  useFrame((_, dt) => {
    readSwitch(spray)
    readSwitch(puff)
    rig.update(clock(dt), show.value, sparks.value, smoke.value)
  }, -0.5)
  return (
    <>
      <Heads small={small} rig={rig} work={work} sparks={sparks} />
      <Boards small={small} rig={rig} reach={reach} />
      <Plumes small={small} rig={rig} reach={reach} puff={puff} level={smoke} work={work} />
      <Air small={small} rig={rig} reach={reach} show={show} smoke={smoke} />
      <Sparks small={small} spray={spray} level={sparks} />
    </>
  )
}

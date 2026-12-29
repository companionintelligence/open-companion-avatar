import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Group, Vector3 } from 'three'
import { director, sight } from '../../../services/stage'
import { machineRoom } from './scenes/machineRoom'

const { things } = machineRoom.stage
const paint = '#126764'
const ivory = '#f4e6c5'

/** A raised winding knob gives the palm a purchase above the reel surface. */
function Hub() {
  return (
    <group position-y={0.045}>
      <mesh>
        <cylinderGeometry args={[0.017, 0.019, 0.041, 28]} />
        <meshStandardMaterial color={paint} roughness={0.41} />
      </mesh>
      <mesh position-y={0.021}>
        <cylinderGeometry args={[0.022, 0.021, 0.005, 28]} />
        <meshStandardMaterial color={ivory} metalness={0.24} roughness={0.32} />
      </mesh>
    </group>
  )
}

function Reel() {
  return (
    <>
      <mesh>
        <cylinderGeometry args={[0.126, 0.126, 0.038, 40]} />
        <meshStandardMaterial color="#432523" />
      </mesh>
      <Hub />
      {[-1, 1].map((side) => (
        <group key={side} position-y={side * 0.021}>
          <mesh>
            <cylinderGeometry args={[0.135, 0.135, 0.005, 48]} />
            <meshStandardMaterial color="#ed823e" metalness={0.24} roughness={0.36} />
          </mesh>
          {[0, 2.094, 4.189].map((angle) => (
            <group key={angle} rotation-y={angle}>
              <mesh position={[0, side * 0.003, 0.084]} scale-x={1.5}>
                <cylinderGeometry args={[0.031, 0.031, 0.001, 20]} />
                <meshStandardMaterial color="#2c211b" />
              </mesh>
            </group>
          ))}
          <mesh position-y={side * 0.003}>
            <cylinderGeometry args={[0.044, 0.044, 0.002, 24]} />
            <meshStandardMaterial color={ivory} />
          </mesh>
          <mesh position-y={side * 0.004}>
            <cylinderGeometry args={[0.02, 0.02, 0.002, 20]} />
            <meshStandardMaterial color={paint} />
          </mesh>
        </group>
      ))}
    </>
  )
}

function Cards() {
  return (
    <>
      <mesh>
        <boxGeometry args={[0.19, 0.049, 0.084]} />
        <meshStandardMaterial color={ivory} />
      </mesh>
      <mesh position-x={0.04}>
        <boxGeometry args={[0.021, 0.05, 0.085]} />
        <meshStandardMaterial color="#d3552d" />
      </mesh>
      {[0, 3, 1, 1, 2, 3, 0, 2, 1, 3, 0, 0].map((row, i) => (
        <mesh key={i} position={[-0.082 + i * 0.009, 0.025, (row - 1.5) * 0.015]}>
          <boxGeometry args={[0.004, 0.001, 0.008]} />
          <meshBasicMaterial color="#433b32" />
        </mesh>
      ))}
    </>
  )
}

export function LooseProp({ id, inventory = things }: { id: string; inventory?: typeof things }) {
  const group = useRef<Group>(null)
  const target = useRef(new Vector3())
  const contact = useRef(0)
  const home = inventory.find((t) => t.id === id)!
  useFrame((_, delta) => {
    const node = group.current
    if (!node) return
    const held = director.carrying === id
    const grip = held && sight.grip
    if (grip) target.current.set(grip.x, grip.y - (home.portable?.gripHeight ?? 0.033), grip.z)
    else target.current.fromArray(director.item(id)?.at ?? home.at)
    // Ease the first contact, then lock to the solved palm. Permanent easing made
    // objects drift out of the hand during a quick turn or a slow frame.
    contact.current = grip ? Math.min(1, contact.current + delta / 0.12) : 0
    node.position.lerp(target.current, grip ? contact.current : 1 - Math.exp(-delta * 20))
    const angle = (held ? director.yaw : 0) - node.rotation.y
    node.rotation.y +=
      Math.atan2(Math.sin(angle), Math.cos(angle)) * (grip ? contact.current : 1 - Math.exp(-delta * 16))
  })
  return (
    <group ref={group} position={home.at} name={home.label}>
      {id === 'spare' ? <Reel /> : <Cards />}
    </group>
  )
}

export function MachineRoomProps() {
  return (
    <>
      {things.map(({ id, slot, portable }) => {
        if (portable) return <LooseProp key={id} id={id} />
        if (!slot || id === 'cp500') return null
        return (
          <group key={id} name={slot.label} position={slot.at}>
            <mesh position={[0, -0.04, -0.085]}>
              <boxGeometry args={[0.39, 0.03, 0.47]} />
              <meshStandardMaterial color={paint} />
            </mesh>
            <mesh position={[0, -0.125, -0.17]}>
              <boxGeometry args={[0.31, 0.14, 0.3]} />
              <meshStandardMaterial color="#354952" />
            </mesh>
          </group>
        )
      })}
    </>
  )
}

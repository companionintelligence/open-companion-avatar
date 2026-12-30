import { useEffect, useMemo } from 'react'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { DESK_TOP, type Focus } from './presenceFraming'

// Canvas maps keep the floor wash, lamp spill, woodgrain and book spines in a
// handful of draw calls. Nothing is rasterised on the conversation clock.
type Paint = (c: CanvasRenderingContext2D) => void
function usePrint(paint: Paint) {
  const map = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 512
    paint(canvas.getContext('2d')!)
    const texture = new CanvasTexture(canvas)
    texture.anisotropy = 4
    texture.colorSpace = SRGBColorSpace
    return texture
  }, [paint])
  useEffect(() => () => map.dispose(), [map])
  return map
}

function glow(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  c.save()
  c.translate(x, y)
  c.scale(w, h)
  const falloff = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  falloff.addColorStop(0, color)
  falloff.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = falloff
  c.fillRect(-1, -1, 2, 2)
  c.restore()
}

function floor(c: CanvasRenderingContext2D) {
  c.scale(2, 1)
  glow(c, 256, 256, 249, 249, '#3bdcd58c')
  glow(c, 256, 250, 195, 150, '#001a2bae')
  for (const x of [207, 305]) glow(c, x, 270, 56, 88, '#011017f2')
  c.shadowBlur = 16
  c.shadowColor = '#23fffa'
  for (const radius of [176, 191, 207]) {
    c.beginPath()
    c.strokeStyle = radius === 191 ? '#92fffbeb' : '#aefff393'
    c.lineWidth = radius === 191 ? 4 : 2
    c.setLineDash(radius === 207 ? [2, (Math.PI * 2 * radius) / 80 - 2] : [])
    c.arc(256, 256, radius, 0, 2 * Math.PI)
    c.stroke()
  }
  for (let i = 0; i < 4; i++) {
    c.translate(256, 256)
    c.rotate(Math.PI / 2)
    c.translate(-256, -256)
    c.fillStyle = '#ffda82'
    c.fillRect(251, 42, 10, 19)
  }
}

export function FloorProjection() {
  const map = usePrint(floor)
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.004} renderOrder={3}>
      <planeGeometry args={[1.14, 1.14]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  )
}

function library(c: CanvasRenderingContext2D) {
  // Reproducible shelf arrangement avoids a texture change on each mode switch.
  let seed = 37
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const cloth = ['#673522', '#365658', '#ae7846', '#492527', '#414634', '#a18a69', '#6a826d', '#402c27']
  c.fillStyle = '#190e0b'
  c.fillRect(0, 0, 1024, 512)
  for (let row = 0; row < 4; row++) {
    const base = row * 128 + 114
    let x = 4
    while (x < 1016) {
      const w = 9 + Math.round(rand() * 24)
      const h = 63 + Math.round(rand() * 40)
      c.fillStyle = cloth[Math.floor(rand() * cloth.length)]
      c.fillRect(x, base - h, w, h)
      c.fillStyle = '#edbd7b98'
      for (const y of [base - h + 7, base - h + 11, base - 12]) c.fillRect(x, y, w, 1)
      if (rand() > 0.55) c.fillRect(x + 3, base - h + 16, w - 6, 9)
      c.fillStyle = '#13090770'
      c.fillRect(x + w - 3, base - h, 3, h)
      x += w + 2
    }
    const shade = c.createLinearGradient(0, base - 116, 0, base)
    shade.addColorStop(0, '#ed9c4f55')
    shade.addColorStop(0.45, '#54250926')
    shade.addColorStop(1, '#0e0504ce')
    c.fillStyle = shade
    c.fillRect(0, base - 116, 1024, 116)
    c.fillStyle = '#412117'
    c.fillRect(0, base, 1024, 12)
    c.fillStyle = '#a66a44'
    c.fillRect(0, base, 1024, 2)
    glow(c, row % 2 ? 380 : 630, base - 125, 660, 119, '#ffa04146')
  }
}

function velvet(c: CanvasRenderingContext2D) {
  c.fillStyle = '#0c1b20'
  c.fillRect(0, 0, 1024, 512)
  glow(c, 503, 256, 565, 364, '#377074')
  for (let i = 0; i < 1024; i += 22) {
    c.fillStyle = '#05090855'
    c.fillRect(i + 2, 0, 3, 512)
    c.fillStyle = '#7ebeaf22'
    c.fillRect(i, 0, 2, 512)
  }
  for (const x of [57, 967]) glow(c, x, 180, 85, 560, '#ffcf6e40')
}

function walnut(c: CanvasRenderingContext2D) {
  c.fillStyle = '#61321e'
  c.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 512; i++) {
    c.fillStyle = i % 3 === 0 ? '#25110832' : '#d7834640'
    c.fillRect(0, i, 512 + Math.sin(i * 0.347) * 512, 1)
  }
  glow(c, 338, 52, 198, 281, '#ffbc52e4')
  glow(c, 351, 103, 52, 128, '#160700eb')
  glow(c, 410, 123, 68, 120, '#100500ff')
  glow(c, 628, 125, 90, 123, '#100500ff')
  glow(c, 517, 167, 101, 170, '#130806ee')
  c.shadowColor = '#1a0b05'
  c.shadowBlur = 10
  c.fillStyle = '#190e0a'
  c.fillRect(380, 101, 62, 80)
  c.fillRect(598, 106, 57, 65)
  c.fillRect(466, 101, 92, 147)
}

function Console() {
  return (
    <group rotation-x={-0.34} position-y={0.064}>
      <mesh position={[0, -0.038, -0.018]} rotation-x={0.34}>
        <boxGeometry args={[0.212, 0.042, 0.119]} />
        <meshStandardMaterial color="#2b2220" />
      </mesh>
      <mesh>
        <boxGeometry args={[0.231, 0.088, 0.136]} />
        <meshStandardMaterial color="#c4a578" roughness={0.49} />
      </mesh>
      <mesh position-z={0.069}>
        <boxGeometry args={[0.216, 0.073, 0.004]} />
        <meshStandardMaterial color="#273237" />
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[-0.088 + i * 0.02, 0.013, 0.071]}>
          <boxGeometry args={[0.015, 0.016, 0.007]} />
          <meshBasicMaterial
            toneMapped={false}
            color={i === 5 ? '#ef7144' : i % 3 === 0 ? '#61eee0' : '#efcf87'}
          />
        </mesh>
      ))}
      {[0.04, 0.083].map((x) => (
        <mesh key={x} position={[x, 0, 0.078]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.017, 0.019, 0.022, 24]} />
          <meshStandardMaterial color="#e0c89e" metalness={0.33} />
        </mesh>
      ))}
    </group>
  )
}

function Tape() {
  return (
    <group position-y={0.151} rotation-x={-0.15}>
      <mesh position={[0, -0.125, 0]} rotation-x={0.15}>
        <boxGeometry args={[0.2, 0.04, 0.106]} />
        <meshStandardMaterial color="#213437" roughness={0.48} metalness={0.38} />
      </mesh>
      <mesh rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.119, 0.119, 0.04, 48]} />
        <meshStandardMaterial color="#39261d" />
      </mesh>
      {[-0.021, 0.021].map((z) => (
        <mesh key={z} position-z={z} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.135, 0.135, 0.004, 48]} />
          <meshStandardMaterial color="#b83d21" roughness={0.31} metalness={0.33} />
        </mesh>
      ))}
      <mesh position-z={0.024} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.048, 0.048, 0.005, 36]} />
        <meshStandardMaterial color="#ffe6b5" />
      </mesh>
      <mesh position-z={0.029} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.021, 0.021, 0.012, 32]} />
        <meshStandardMaterial color="#0c3739" />
      </mesh>
      {[0, 1, 2].map((i) => (
        <group key={i} rotation-z={(i * 2 * Math.PI) / 3}>
          <mesh position={[0, 0.085, 0.024]} scale-x={1.5}>
            <circleGeometry args={[0.028, 28]} />
            <meshStandardMaterial color="#332021" />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function Lamp() {
  return (
    <group position={[-0.555, 0, 0.365]}>
      <mesh position-y={0.015}>
        <cylinderGeometry args={[0.088, 0.103, 0.03, 32]} />
        <meshStandardMaterial color="#8a5632" metalness={0.6} />
      </mesh>
      <mesh position-y={0.201}>
        <cylinderGeometry args={[0.011, 0.017, 0.391, 16]} />
        <meshStandardMaterial color="#e2a760" metalness={0.65} />
      </mesh>
      <mesh position-y={0.394}>
        <sphereGeometry args={[0.169, 40, 15, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#bc6433" roughness={0.28} metalness={0.39} />
      </mesh>
      <mesh position-y={0.39}>
        <cylinderGeometry args={[0.168, 0.164, 0.014, 40]} />
        <meshBasicMaterial color="#ffde95" toneMapped={false} />
      </mesh>
      <pointLight position={[0.044, 0.32, 0.038]} intensity={0.23} distance={1.3} color="#ffbd64" />
    </group>
  )
}

export function Study({ onFocus }: { onFocus?: (focus: Focus) => void }) {
  const desk = usePrint(walnut)
  const shelves = usePrint(library)
  const panel = usePrint(velvet)
  return (
    <group name="Listening room">
      <mesh position={[0, 1.31, -1.04]}>
        <planeGeometry args={[1.33, 2.24]} />
        <meshBasicMaterial map={panel} toneMapped={false} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[0.66 * side, 0, -1]}>
          <mesh position={[1.55 * side, 1.405, 0]}>
            <planeGeometry args={[3.1, 1.55]} />
            <meshBasicMaterial color="#c4ab98" map={shelves} toneMapped={false} />
          </mesh>
          {[0, 1.04, 2.08].map((x) => (
            <mesh key={x} position={[x * side, 1.4, 0.08]}>
              <boxGeometry args={[0.053, 2.7, 0.23]} />
              <meshStandardMaterial color="#613626" />
            </mesh>
          ))}
          <mesh position={[-0.06 * side, 1.45, 0]}>
            <boxGeometry args={[0.014, 1.68, 0.018]} />
            <meshBasicMaterial toneMapped={false} color="#ffcd8a" />
          </mesh>
        </group>
      ))}
      <group position-y={DESK_TOP}>
        <mesh position={[0, -0.028, 0.61]}>
          <boxGeometry args={[3.5, 0.055, 0.66]} />
          <meshStandardMaterial color="#43271e" />
        </mesh>
        <mesh position={[0, 0, 0.61]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[3.5, 0.66]} />
          <meshBasicMaterial map={desk} toneMapped={false} />
        </mesh>
        <Lamp />
        <group
          name="Console"
          position={[-0.354, 0, 0.46]}
          rotation-y={0.45}
          onClick={() => onFocus?.('console')}
        >
          <Console />
        </group>
        <group name="Tape" position={[0.394, 0, 0.447]} rotation-y={-0.53} onClick={() => onFocus?.('tape')}>
          <Tape />
        </group>
        <group position={[0, 0.013, 0.495]} rotation-y={-0.13}>
          <mesh>
            <boxGeometry args={[0.3, 0.025, 0.198]} />
            <meshStandardMaterial color="#f2dfbd" />
          </mesh>
          <mesh position-y={0.014}>
            <boxGeometry args={[0.31, 0.005, 0.205]} />
            <meshStandardMaterial color="#315d58" />
          </mesh>
          <mesh position={[0.06, 0.022, -0.03]} rotation-z={Math.PI / 2} rotation-y={-0.27}>
            <cylinderGeometry args={[0.006, 0.006, 0.163, 14]} />
            <meshStandardMaterial color="#ddb269" metalness={0.65} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

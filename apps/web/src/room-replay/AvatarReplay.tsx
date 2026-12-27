import { useEffect, useRef, useState } from 'react'
import { DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { makeActor, type Asset } from '../../../../packages/core/src/components/scene/environment/dioramas/cast'
import model from '../../../../packages/harbour/assets/Female_Adult_09.hd.glb?url'
import clips from '../../../../packages/harbour/assets/rocketbox-anims-female.glb?url'
import grips from '../../../../packages/harbour/assets/handcraft-grips.glb?url'
import studioVoice from './studio.mp3?url'
import kitchenVoice from './kitchen.mp3?url'
import kitchenEvidence from './kitchen.room.json'
import { parseReplay, sampleReplay, type RoomReplay } from './shared'
import { Review } from './Review'

// One immutable model and animation bank per page. makeActor gives each portrait
// its own skeleton, mixer and face rig. No room observations enter the cast.
let source: Promise<Asset[]> | undefined
function assets() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  return (source ??= Promise.all([model, clips].map((file) => loader.loadAsync(file))).catch((error) => {
    source = undefined
    throw error
  }))
}
function Rose({ speaking }: { speaking: boolean }) {
  const holder = useRef<HTMLDivElement>(null)
  const voice = useRef(speaking)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    voice.current = speaking
  }, [speaking])
  useEffect(() => {
    const container = holder.current!
    let done = false
    let close: (() => void) | undefined
    void assets()
      .then(([body, moves]) => {
        if (done) return
        const renderer = new WebGLRenderer({ alpha: true, antialias: true })
        const stage = new Group()
        const actor = makeActor(stage, body, [moves, moves], 0, { model: 'Female_Adult_09.hd.glb', scale: 1 }, grips)
        const scene = new Scene()
        const light = new DirectionalLight(0xffeee1, 2.2)
        light.position.set(2, 3, 4)
        const rim = new DirectionalLight(0xbee7ff, 2.6)
        rim.position.set(-3, 1, -2)
        scene.add(stage, new HemisphereLight(0xfff8ec, 0xc8e6ff, 1.9), light, rim)
        const camera = new PerspectiveCamera(30, 1, 0.04, 8)
        camera.position.set(0.025, 1.54, 1.03)
        camera.lookAt(0, 1.5, 0)
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
        container.append(renderer.domElement)
        const resize = new ResizeObserver(() => {
          const { clientWidth: w, clientHeight: h } = container
          if (!h || !w) return
          renderer.setSize(w, h, false)
          camera.aspect = w / h
          camera.updateProjectionMatrix()
        })
        resize.observe(container)
        let start: number | undefined,
          last = -1
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
        renderer.setAnimationLoop((ms) => {
          if (done || document.hidden || ms - last < (reduce ? 300 : 36)) return
          last = ms
          const t = reduce ? 1 : ms * 0.001
          if (!voice.current) start = undefined
          else start ??= t
          const a = { x: 0, z: 0, yaw: 0, distance: 0, weight: 0 }
          actor.pose({
            a,
            b: { ...a, z: 1 },
            t,
            ground: 0,
            speaker: start === undefined ? 1 : 0,
            speaking: start === undefined ? 100 : t - start,
            exploring: true,
            live: voice.current,
            fixture: [0, 1.54, 1],
            prop: [0, 1.54, 1],
            line: {},
            effect: 0,
            attention: 0,
            firstGrip: 0,
            secondGrip: 0,
            asideTime: 0
          })
          renderer.render(scene, camera)
        })
        setReady(true)
        close = () => {
          resize.disconnect()
          renderer.setAnimationLoop(null)
          actor.dispose()
          renderer.dispose()
          renderer.domElement.remove()
        }
      })
      .catch(() => {
        if (!done) setReady(false)
      })
    return () => {
      done = true
      close?.()
    }
  }, [])
  return (
    <div ref={holder} className="rr-portrait" aria-label="Rose" role="img">
      {!ready && <span>R</span>}
    </div>
  )
}
const kitchen = parseReplay(kitchenEvidence)
const lines = new Map([
  [JSON.stringify(kitchen), kitchenVoice],
  [JSON.stringify(parseReplay(sampleReplay())), studioVoice]
])
function narration(pair: RoomReplay) {
  return lines.get(JSON.stringify(parseReplay(pair)))
}
export function AvatarReplay({ standalone = false }: { standalone?: boolean }) {
  return <Review Guide={Rose} kitchen={kitchen} narration={narration} standalone={standalone} />
}

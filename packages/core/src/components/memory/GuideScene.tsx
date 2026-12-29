import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

import { portraitOf } from '../../services/characters/roster'
import type { Guide } from '../../services/face/guideSpeech'
import { texturesOf } from '../scene/avatar/avatarTextures'
import { packFaceShapes } from '../scene/avatar/faceShapes'
import { columns, guideFrame, guideFrames, tile } from './guideFrames'
import { GuideSpeech, guideModels, guideMotions, guideRig } from './GuideSceneRig'

type Props = {
  guide: Guide
  speaking: boolean
  speech?: string
  /** Character offset from the native voice's word boundary event, when supplied. */
  wordIndex?: number
  /** Normalized playback level and measured duration in seconds for local synthesis. */
  energy?: () => number
  position?: () => number
  duration?: number
  rate?: number
  listening?: boolean
  thinking?: boolean
  children?: ReactNode
}

function release(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>()
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose()
    node.geometry.dispose()
    for (const material of [node.material].flat()) {
      for (const texture of texturesOf(material)) textures.add(texture)
      material.dispose()
    }
  })
  for (const texture of textures) {
    texture.dispose()
    const bitmap = texture.source.data as Partial<ImageBitmap> | null
    bitmap?.close?.()
  }
}

function showFrames(guide: Guide, host: HTMLDivElement, portrait: HTMLImageElement, speech: GuideSpeech) {
  const sheet = new Image()
  const layer = document.createElement('div')
  const rows = Math.ceil(guideFrames.length / columns)
  const aspect = tile.width / tile.height
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let previous = 0
  function update(now: number) {
    frame = requestAnimationFrame(update)
    if (document.hidden || now - previous < 40) return
    previous = now
    const pose = guideFrame(guide, speech, now, motion.matches)
    if (pose === layer.dataset.frame) return
    const i = guideFrames.indexOf(pose)
    layer.style.backgroundPosition = `${((i % columns) * 100) / (columns - 1)}% ${(Math.floor(i / columns) * 100) / (rows - 1)}%`
    layer.dataset.frame = pose
  }
  sheet.onload = () => {
    layer.dataset.guideRenderer = 'frames'
    layer.style.cssText = `width:min(100cqw,${100 * aspect}cqh);aspect-ratio:${aspect};background:url("${sheet.src}") no-repeat;background-size:${100 * columns}% ${100 * rows}%;mask-image:linear-gradient(#000 86%,transparent)`
    host.appendChild(layer)
    portrait.hidden = true
    update(performance.now())
  }
  sheet.src = '/assets/avatars/guide-frames-01/' + guide + '.webp'
  return () => {
    sheet.onload = null
    cancelAnimationFrame(frame)
    layer.remove()
    portrait.hidden = false
  }
}

// A separate layer keeps the room interactive, with no dependency on the app's active
// conversation, media, camera or avatar state. Only bundled, same-origin assets load.
function showGuide(guide: Guide, host: HTMLDivElement, portrait: HTMLImageElement, speech: GuideSpeech) {
  const fallback = () => showFrames(guide, host, portrait, speech)
  if (!window.WebGL2RenderingContext || !window.ResizeObserver) return fallback()
  const controller = new AbortController()
  const { signal } = controller
  const assets: THREE.Object3D[] = []
  let stopFrames: (() => void) | undefined
  // Keep the mouth responsive while a slow connection downloads the rig.
  const standby = window.setTimeout(() => {
    stopFrames = fallback()
  }, 850)
  let renderer: THREE.WebGLRenderer | undefined
  let frame = 0
  let observer: ResizeObserver | undefined

  function stop() {
    if (signal.aborted) return
    controller.abort()
    clearTimeout(standby)
    cancelAnimationFrame(frame)
    observer?.disconnect()
    if (!stopFrames) portrait.hidden = false
    for (const root of assets) release(root)
    if (renderer) {
      renderer.domElement.remove()
      renderer.dispose()
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
    }
  }

  function unavailable() {
    if (signal.aborted) return
    stop()
    stopFrames ??= fallback()
  }

  async function load(path: string) {
    const response = await fetch(path, {
      signal,
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error'
    })
    if (!response.ok) throw new Error('Guide file unavailable')
    // The navy outfit shares Oscar’s original model buffer next to the outfit GLB.
    const directory = path.slice(0, path.lastIndexOf('/') + 1)
    const file = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(await response.arrayBuffer(), directory)
    if (signal.aborted) {
      release(file.scene)
      throw signal.reason
    }
    assets.push(file.scene)
    return file
  }

  async function start() {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      powerPreference: 'low-power'
    })
    if (!context) return unavailable()
    const gl = new THREE.WebGLRenderer({ canvas, context, alpha: true })
    renderer = gl
    canvas.dataset.guideRenderer = 'webgl'
    canvas.addEventListener('webglcontextlost', unavailable, { signal })
    const [body, clips] = await Promise.all([load(guideModels[guide]), load(guideMotions(guide))])
    signal.throwIfAborted()
    const actor = guideRig(guide, body.scene, clips)
    canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;mask-image:linear-gradient(90deg,#000 90%,transparent)'
    packFaceShapes(gl, body.scene)
    gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let previous = 0
    let sized = false
    let settled = false
    function resize() {
      const { clientWidth: width, clientHeight: height } = host
      sized = width > 0 && height > 0
      if (!sized) return
      gl.setSize(width, height, false)
      actor.resize(width / height)
      previous = 0
      settled = false
    }
    observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()
    function update(now: number) {
      if (signal.aborted) return
      frame = requestAnimationFrame(update)
      if (!sized || document.hidden || now - previous < 1000 / 32) return
      const still = motion.matches && !speech.speaking
      if (still && settled) return
      settled = still
      try {
        const dt = previous ? Math.min(0.1, (now - previous) / 1000) : 0
        previous = now
        actor.pose(now, dt, speech, motion.matches)
        gl.render(actor.scene, actor.camera)
        if (!canvas.parentElement) {
          clearTimeout(standby)
          stopFrames?.()
          stopFrames = undefined
          host.appendChild(canvas)
          portrait.hidden = true
        }
      } catch {
        unavailable()
      }
    }
    frame = requestAnimationFrame(update)
  }
  void start().catch(unavailable)
  return () => {
    stop()
    stopFrames?.()
  }
}

function GuideLayer({
  guide,
  speaking,
  speech = '',
  wordIndex,
  energy,
  position,
  duration,
  rate,
  listening,
  thinking
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const photo = useRef<HTMLImageElement>(null)
  const [voice] = useState(() => new GuideSpeech())
  useLayoutEffect(() => {
    voice.set(speaking, speech, performance.now(), rate, duration)
  }, [voice, speaking, speech, rate, duration])
  useLayoutEffect(() => {
    voice.energy = energy
    voice.position = position
    voice.listening = !!listening
    voice.thinking = !!thinking
  }, [voice, energy, position, listening, thinking])
  useLayoutEffect(() => {
    if (speaking && wordIndex !== undefined) voice.boundary(wordIndex, performance.now())
  }, [voice, speaking, speech, wordIndex])
  useEffect(() => showGuide(guide, host.current!, photo.current!, voice), [guide, voice])
  return (
    <div
      aria-hidden="true"
      ref={host}
      style={{
        position: 'absolute',
        inset: '0 auto 0 0',
        width: '42%',
        pointerEvents: 'none',
        containerType: 'size',
        display: 'grid',
        placeItems: 'center',
        zIndex: 1
      }}
    >
      <img
        ref={photo}
        src={portraitOf(guideModels[guide])}
        alt=""
        style={{
          width: 'min(78cqw, 74cqh)',
          aspectRatio: '1',
          objectFit: 'cover',
          borderRadius: '50%'
        }}
      />
    </div>
  )
}

export function GuideScene({ guide, children, ...speech }: Props) {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {children}
      <GuideLayer key={guide} guide={guide} {...speech} />
    </div>
  )
}

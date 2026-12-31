import { describe, expect, it, vi } from 'vitest'
import { type BufferGeometryEventMap, type EventDispatcher, InstancedMesh, Mesh, Raycaster, PerspectiveCamera, Vector3 } from 'three'
import { sceneFor } from '../scenes'
import { DIORAMAS, isDiorama, type DioramaId } from '../environmentTypes'
import { cycle, renderFoley, sampleRate, stageSound } from './foley'
import { buildStage, stageClock } from './stage'
import { stories } from './stories'
import { centre, dioramaView } from './view'

const ids = Object.keys(DIORAMAS) as DioramaId[]

describe('animated dioramas', () => {
  it('accepts only the five scene keys, without changing the studio fallback', () => {
    expect(ids).toEqual(['cinder-gate', 'tidewatch', 'aurora-post', 'storm-orchard', 'star-ferry'])
    for (const id of ids) {
      expect(isDiorama(id)).toBe(true)
      expect(sceneFor(id).label).toBe(DIORAMAS[id].title)
    }
    for (const other of ['toString', '__proto__', 'none', 'retrofutura', 'datacenter-1970s', null, undefined]) {
      expect(isDiorama(other)).toBe(false)
    }
  })

  it.each(ids)('%s holds the reveal on reduced motion and resumes without catching up', id => {
    const step = stageClock(id)
    const paused = { paused: true, replay: 0 }
    const playing = { ...paused, paused: false }
    const still = DIORAMAS[id].still
    expect(step(20, paused)).toBe(still)
    expect(step(20, paused)).toBe(still)
    expect(step(0.05, playing)).toBeCloseTo(still + 0.05)
    expect(step(20, paused)).toBeCloseTo(still + 0.05)
    expect(step(4, playing)).toBeCloseTo(still + 0.15)
    expect(step(0.01, { ...playing, replay: 1 })).toBe(0)
    expect(step(2, paused, 6)).toBe(6)
  })

  it.each(ids)('%s lets the companion take over the prop, operate either fixture and restart', id => {
    const stage = buildStage(id)
    const { start, things } = sceneFor(id).stage
    const [item, , receiver] = things
    const prop = stage.root.getObjectByName(item.label)!
    const beam = stage.root.getObjectByName('Searchlight beam')!
    try {
      const hand = [-.3, .94, .32] as const
      const moving = { visitor: start, at: hand, installed: false, using: [] }
      stage.update(13, moving)
      expect(prop.position.toArray()).toEqual(hand)
      const placed = { ...moving, at: receiver.slot!.at, installed: true, using: ['receiver'] }
      expect(stage.update(14, placed).effect).toBe(0)
      expect(stage.update(16, placed).effect).toBe(2)
      expect(beam.visible).toBe(false)
      expect(prop.position.toArray()).toEqual(receiver.slot!.at)
      expect(stage.update(17, { ...placed, using: ['searchlight'] }).effect).toBe(0)
      expect(beam.visible).toBe(true)
      expect(stage.update(0).exploring).toBe(false)
      expect(prop.position.toArray()).toEqual(item.at)
      expect(beam.visible).toBe(false)
    } finally {
      stage.dispose()
    }
  })

  it.each(ids)('%s animates its instances, restores the same pose and releases GPU resources', id => {
    const stage = buildStage(id)
    // The stage probes headroom and camera retreat with a ray, without a camera.
    const ray = new Raycaster(new Vector3(0, 1.4, 2), new Vector3(0, 0, -1))
    expect(() => ray.intersectObject(stage.root, true)).not.toThrow()
    const meshes: InstancedMesh[] = []
    const resources = new Set<EventDispatcher<BufferGeometryEventMap>>()
    stage.root.traverse(node => {
      if (node instanceof Mesh) resources.add(node.geometry)
      if (node instanceof InstancedMesh) {
        resources.add(node)
        meshes.push(node)
      }
    })
    stage.update(0)
    stage.root.updateMatrixWorld()
    const initial = meshes.map(mesh => ({
      local: mesh.instanceMatrix.array.slice(),
      world: mesh.matrixWorld.clone()
    }))
    // A flying gull moves its whole parent. Spray moves individual droplets.
    const moved = () => meshes.some((mesh, i) => !initial[i].world.equals(mesh.matrixWorld) ||
      mesh.instanceMatrix.array.some((value, j) => value !== initial[i].local[j]))
    const poses = [1, DIORAMAS[id].still, 8, cycle]
    for (const t of poses) {
      stage.update(t)
      stage.root.updateMatrixWorld()
      expect(meshes.every(mesh => mesh.instanceMatrix.array.every(Number.isFinite))).toBe(true)
      expect(moved()).toBe(true)
      if (t === DIORAMAS[id].still) {
        expect(meshes.some((m, i) => m.instanceMatrix.array.some((v, j) => v !== initial[i].local[j]))).toBe(true)
      }
    }
    stage.update(0)
    stage.root.updateMatrixWorld()
    expect(moved()).toBe(false)
    for (const resource of resources) resource.addEventListener('dispose', () => resources.delete(resource))
    stage.dispose()
    expect(resources.size).toBe(0)
    expect(stage.root.children).toHaveLength(0)
  })

  it.each(ids)('%s has a bounded sound effect with a silent loop boundary', id => {
    const samples = renderFoley(id)
    expect(samples).toHaveLength(cycle * sampleRate)
    expect(samples[0]).toBeCloseTo(0)
    expect(samples.at(-1)).toBeCloseTo(0)
    expect(samples.some(v => Math.abs(v) > 0.05)).toBe(true)
    expect(samples.every(v => Math.abs(v) < 1)).toBe(true)
  })

  it('follows playback, ducks during conversation and releases its sound when the scene closes', () => {
    const page = new EventTarget()
    vi.stubGlobal('document', page)
    try {
      const source = { start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn() }
      const gain = { gain: { setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() }
      const audio = {
        state: 'running', currentTime: 1,
        createBuffer: () => ({ copyToChannel: vi.fn() }),
        createGain: () => gain, createBufferSource: () => source
      }
      const stream = stageSound('tidewatch', audio as unknown as AudioContext)
      stream.sync(3, false, false)
      expect(source.start).toHaveBeenCalledWith(1, 3)
      stream.sync(3.05, false, true)
      const [full, under] = gain.gain.setTargetAtTime.mock.calls
      expect(under[0]).toBeLessThan(full[0])
      stream.sync(3.05, true, true)
      expect(source.stop).toHaveBeenCalledTimes(1)
      audio.currentTime = 4
      stream.sync(3.05, false, false)
      expect(source.start).toHaveBeenLastCalledWith(4, 3.05)
      stream.sync(0, false, false)
      expect(source.start).toHaveBeenLastCalledWith(4, 0)
      stream.dispose()
      expect(source.stop).toHaveBeenCalledTimes(3)
      expect(source.disconnect).toHaveBeenCalledTimes(3)
      expect(gain.disconnect).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([16 / 9, 1, 390 / 844])('frames each performance from eye level at aspect %f', aspect => {
    const camera = new PerspectiveCamera(50, aspect, 0.1, 100)
    for (const heading of [0, 0.7, Math.PI]) {
      const { target, position } = dioramaView(aspect, heading)
      camera.position.set(...position)
      camera.lookAt(...target)
      camera.updateMatrixWorld()
      const points = [new Vector3(), new Vector3(0, 1.85, 0)]
      expect(camera.position.y).toBeCloseTo(1.55)
      for (const { cast } of Object.values(stories)) {
        for (const { route } of cast) for (const [, , x, z] of route) {
          for (const y of [0, 1.66]) {
            const p = new Vector3(...centre).add(new Vector3(x, y, z))
            points.push(p.applyAxisAngle(new Vector3(0, 1, 0), heading))
          }
        }
      }
      for (const p of points) {
        const { x, y, z } = p.project(camera)
        expect(Math.max(Math.abs(x), Math.abs(y), Math.abs(z))).toBeLessThan(1)
      }
    }
  })
})

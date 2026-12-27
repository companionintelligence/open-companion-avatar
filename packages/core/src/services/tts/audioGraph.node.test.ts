import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetAudioGraph, getAudioGraph, setEars, setVoicePosition, trackVoicePosition } from './audioGraph'

describe('shared audio graph', () => {
  it('returns null outside a browser instead of throwing', () => {
    // Imported by node tests transitively; blowing up here would take out
    // unrelated suites.
    __resetAudioGraph()
    expect(getAudioGraph()).toBeNull()
  })

  it('returns null on a device that refuses a context, and tries again the next time', () => {
    __resetAudioGraph()
    const refuse = vi.fn(function () {
      throw new Error('no audio device')
    })
    vi.stubGlobal('window', {})
    vi.stubGlobal('AudioContext', refuse)
    expect(getAudioGraph()).toBeNull()
    expect(getAudioGraph()).toBeNull()
    expect(refuse).toHaveBeenCalledTimes(2)
    vi.unstubAllGlobals()
  })
})

describe('a voice with a place in the room', () => {
  const param = () => ({ value: 0 })
  const place = () => ({ positionX: param(), positionY: param(), positionZ: param() })
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() })
  let contexts: Context[] = []
  class Context {
    state = 'running'
    destination = { name: 'speakers' }
    listener = {
      ...place(),
      forwardX: param(),
      forwardY: param(),
      forwardZ: param(),
      upX: param(),
      upY: param(),
      upZ: param()
    }
    panners: (ReturnType<typeof node> & ReturnType<typeof place> & { refDistance?: number })[] = []
    analyser = node()
    constructor() {
      contexts.push(this)
    }
    createAnalyser = () => this.analyser
    createPanner = () => {
      const panner = { ...node(), ...place() }
      this.panners.push(panner)
      return panner
    }
  }
  beforeEach(() => {
    contexts = []
    __resetAudioGraph()
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('AudioContext', Context)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    __resetAudioGraph()
  })
  const up = { x: 0, y: 1, z: 0 }
  const ahead = { x: 0, y: 0, z: -1 }

  it('keeps silent frames off the device and places the first sound at the latest pose', () => {
    const head: [number, number, number] = [1, 1.7, -1]
    const eye = { x: 1, y: 1.6, z: 2 }
    trackVoicePosition([0, 1, 0])
    for (let i = 0; i < 60; i++) {
      trackVoicePosition(head, 0.05)
      setEars(eye, ahead, up)
    }
    head[0] = 9
    eye.x = 8
    expect(contexts).toEqual([])
    const graph = getAudioGraph()
    expect(contexts).toHaveLength(1)
    const [{ listener, analyser, panners }] = contexts
    expect(listener.positionX.value).toBe(1)
    expect(panners[0]).toMatchObject({
      positionX: { value: 1 },
      refDistance: 1.5,
      panningModel: 'HRTF'
    })
    expect(graph?.panner).toBe(panners[0])
    expect(analyser.connect).toHaveBeenLastCalledWith(panners[0])
    trackVoicePosition([2, 1.7, -1])
    expect(getAudioGraph()?.panner).toBe(panners[0])
    expect(panners[0].positionX.value).toBe(2)
    expect(panners).toHaveLength(1)
  })

  it('cancels a pending room before sound and leaves flat audio connected', () => {
    trackVoicePosition([1, 1, 0])
    setEars({ x: 2, y: 1, z: 3 }, ahead, up)
    trackVoicePosition(null)
    expect(contexts).toEqual([])
    expect(getAudioGraph()?.panner).toBeNull()
    expect(contexts[0].listener.positionX.value).toBe(0)
    expect(contexts[0].analyser.connect).toHaveBeenLastCalledWith(contexts[0].destination)
  })

  it('never reuses a panner from a closed context or opens one on a frame after closure', () => {
    setVoicePosition([1, 0, 1])
    contexts[0].state = 'closed'
    trackVoicePosition([2, 1, 0], 0.05)
    expect(contexts).toHaveLength(1)
    const graph = getAudioGraph()
    expect(contexts).toHaveLength(2)
    expect(graph?.panner).toBe(contexts[1].panners[0])
    expect(contexts[1].panners[0].positionX.value).toBe(2)
    expect(contexts[1].analyser.connect).toHaveBeenLastCalledWith(graph?.panner)
  })

  it('stays audible without retrying an unsupported panner on each step', () => {
    getAudioGraph()
    const [ctx] = contexts
    const fail = vi.spyOn(ctx, 'createPanner').mockImplementation(() => {
      throw new Error('spatial audio unavailable')
    })
    trackVoicePosition([1, 0, 2])
    trackVoicePosition([2, 0, 1])
    expect(getAudioGraph()?.panner).toBeNull()
    expect(fail).toHaveBeenCalledOnce()
    expect(ctx.analyser.connect).toHaveBeenLastCalledWith(ctx.destination)
  })

  it('comes from where the avatar is, and from the speakers again when that is taken back', () => {
    setVoicePosition([1, 1.5, -2])
    const [{ panners, analyser, destination }] = contexts
    expect(panners).toHaveLength(1)
    expect(panners[0]).toMatchObject({ positionX: { value: 1 }, positionY: { value: 1.5 }, positionZ: { value: -2 } })
    expect(analyser.connect).toHaveBeenLastCalledWith(panners[0])
    setVoicePosition(null)
    expect(panners[0].disconnect).toHaveBeenCalled()
    expect(analyser.connect).toHaveBeenLastCalledWith(destination)
  })

  it('leaves out steps too small to hear', () => {
    setVoicePosition([1, 1.5, -2], 0.05)
    const [{ panners }] = contexts
    setVoicePosition([1.02, 1.5, -2], 0.05)
    expect(panners[0].positionX.value).toBe(1)
    setVoicePosition([1.2, 1.5, -2], 0.05)
    expect(panners[0].positionX.value).toBe(1.2)
  })

  it('listens from the visitor, but opens no audio for a scene that makes no sound', () => {
    setEars({ x: 0, y: 1.6, z: 2 }, ahead, up)
    expect(contexts).toEqual([])
    getAudioGraph()
    setEars({ x: 0, y: 1.6, z: 2 }, ahead, up)
    const [{ listener }] = contexts
    expect(listener).toMatchObject({ positionZ: { value: 2 }, forwardZ: { value: -1 }, upY: { value: 1 } })
  })

  it('follows a turn of the head as well as a step', () => {
    getAudioGraph()
    setEars({ x: 0, y: 1.6, z: 2 }, ahead, up)
    const [{ listener }] = contexts
    setEars({ x: 0, y: 1.6, z: 2 }, { x: 1, y: 0, z: 0 }, up)
    expect(listener.forwardX.value).toBe(1)
    expect(listener.forwardZ.value).toBe(0)
  })

  it('keeps the voice at its recorded level at talking distance once somebody listens from a place', () => {
    setVoicePosition([0, 1.5, 0])
    const [{ panners }] = contexts
    expect(panners[0].refDistance).toBe(1)
    setEars({ x: 0, y: 1.6, z: 1.8 }, ahead, up)
    expect(panners[0].refDistance).toBe(1.5)
  })

  // Every avatar on a page without a room says so as it appears, and the audio system takes a while to start.
  it('does not start the audio system for a voice that has no place in the room', () => {
    setVoicePosition(null)
    expect(contexts).toEqual([])
  })

  it('moves the ears through the old setters where a browser has no others', () => {
    setVoicePosition([0, 1.6, 0])
    const old = { setPosition: vi.fn(), setOrientation: vi.fn() }
    Object.assign(contexts[0], { listener: old })
    setEars({ x: 1, y: 2, z: 3 }, ahead, up)
    expect(old.setPosition).toHaveBeenCalledWith(1, 2, 3)
    expect(old.setOrientation).toHaveBeenCalledWith(0, 0, -1, 0, 1, 0)
  })
})

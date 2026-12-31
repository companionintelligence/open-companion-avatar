// Node 26. No GPU, weights, network, microphone or native audio required.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { create } from './renderer.mjs'

// Import this fixture instead of the browser-only SDK for the protocol test.
export const characters = [{ id: 'mara' }, { id: 'leo' }]
export const missing = async () => undefined
export const useAssets = (root, cache) => {
  assert.equal(root, '/pocket-sdk/')
  assert.equal(cache, false)
}
export class Avatar {
  constructor(host) {
    this.host = host
  }
  async change({ character }) {
    this.host.name = character
  }
  follow(samples, at) {
    this.host.motion.push({ samples, at })
  }
  followed() {}
  stop() {}
  destroy() {
    this.host.closed = true
  }
}

test('portrait bridge sends matching 24 kHz audio and motion in order and cancels the remainder', async (t) => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      return name === '/pocket-sdk/pocket-avatar.js'
        ? { url: import.meta.url, shortCircuit: true }
        : next(name, context)
    }
  })
  let surface = {},
    replacement = false
  const repainted = Promise.withResolvers()
  const host = { motion: [], shadowRoot: { querySelector: () => surface } }
  let opened = 0,
    played = 0,
    closed = 0,
    frameCount = 0
  const events = [],
    destinations = []
  const held = Promise.withResolvers()
  const tap = {}
  const speaker = {}
  globalThis.AudioContext = class {
    state = 'running'
    currentTime = 0
    baseLatency = 0
    destination = speaker
    createBuffer(channels, length, rate) {
      assert.deepEqual([channels, length, rate], [1, 3, 24000])
      return {
        copyToChannel(samples) {
          assert.deepEqual([...samples], [-1, 0, 32767 / 32768])
        }
      }
    }
    createBufferSource() {
      return {
        connect(destination) {
          destinations.push(destination)
        },
        disconnect() {},
        start(time) {
          assert.equal(time, 0.2)
          played++
          if (played === 3) held.resolve()
          else queueMicrotask(() => this.onended?.())
        },
        stop() {}
      }
    }
    async close() {
      closed++
    }
  }
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        drawImage(canvas) {
          if (replacement && surface === canvas) repainted.resolve()
        },
        getImageData: () => ({ data: [70, 80, 90, 255] })
      }),
      toDataURL: () => 'data:image/jpeg;base64,abc'
    })
  }
  t.after(() => {
    hooks.deregister()
    delete globalThis.document
    delete globalThis.AudioContext
  })
  const actor = await create(host, {
    frame(data) {
      assert.equal(data, 'abc')
      frameCount++
    },
    audio(id, at) {
      events.push({ id, at })
    },
    output(context) {
      opened++
      tap.context = context
      return tap
    }
  })
  t.after(() => actor.destroy())
  await assert.rejects(actor.select('absent'), /Unknown character/)
  await actor.select('mara')
  assert.equal(host.name, 'mara')
  assert.ok(frameCount)
  surface = {}
  replacement = true
  await Promise.race([
    repainted.promise,
    new Promise((_, reject) => setTimeout(() => reject(Error('Capture stayed on retired canvas')), 1500).unref())
  ])
  const pcm = Buffer.from([0, 128, 0, 0, 255, 127]).toString('base64')
  await assert.rejects(actor.play('AA==', 0), /Incomplete PCM/)
  await assert.rejects(actor.ask(pcm, 'Color?'), /JPEG/)
  await Promise.all([actor.play(pcm, 1), actor.play(pcm, 2)])
  assert.deepEqual(
    events.map((e) => e.id),
    [1, 2]
  )
  assert.equal(opened, 1)
  assert.deepEqual(destinations, [speaker, tap, speaker, tap])
  for (const [i, motion] of host.motion.entries()) {
    assert.deepEqual([...motion.samples], [-1, 0, 32767 / 32768])
    assert.ok(Math.abs(events[i].at - motion.at) < 100)
  }
  const pending = Promise.all([actor.play(pcm, 3), actor.play(pcm, 4)])
  await held.promise
  actor.stop()
  await pending
  assert.equal(played, 3)
  assert.equal(events.length, 2)
  await actor.select('leo')
  assert.equal(host.name, 'leo')
  actor.destroy()
  assert.equal(closed, 1)
  assert.ok(host.closed)
  await assert.rejects(actor.select('mara'), /closed/)
})

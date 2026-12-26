import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Director, distance, hear, type StageEvent } from '@ci-avatar/engine/walk'
import { SCENES, sceneFor } from '.'

const assets = fileURLToPath(new URL('../../../../../../../assets/', import.meta.url))
const fileOf = (address: string) => assets + address.replace('/assets/', '')
const lit = SCENES.filter(({ effects }) => Object.values(effects ?? {}).some(({ glow }) => glow))

/** What `scripts/rooms/build.py` wrote into the room's file about the pictures it made of its light. */
function madeOf(model: string) {
  const bytes = readFileSync(fileOf(model))
  const said = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  const room = said.materials.find((material: { extras?: { layers?: object } }) => material.extras?.layers)
  return { near: room.extras.layers, far: said.scenes[0].extras?.far?.layers ?? {} }
}

/** The names in `light-fire.webp` and `far-fire.webp`. */
const layerIn = (file = '') => /\/(?:light|far)-([\w-]+)\.webp$/.exec(file)?.[1]

describe('the scenes whose things light the room', () => {
  it.each(lit.map((scene) => [scene.id, scene] as const))('%s has each light it names, and names each it has', (id, scene) => {
    const { near, far } = madeOf(scene.baked!.model)
    const effects = Object.values(scene.effects!)
    const files = effects
      .flatMap(({ glow, farGlow, sound, struck }) => [glow, farGlow, sound?.src, struck?.src])
      .filter((file) => file !== undefined)
    expect(files.filter((file) => !existsSync(fileOf(file)))).toEqual([])
    const named = (kind: 'glow' | 'farGlow') => effects.flatMap((effect) => layerIn(effect[kind]) ?? []).sort()
    expect(named('glow')).toEqual(Object.keys(near).sort())
    expect(named('farGlow').filter((layer) => !(layer in far))).toEqual([])
    // A picture that nothing shows would only be downloaded for nothing, or carried by the phone apps.
    const spare = readdirSync(fileOf(`/assets/environments/${id}`))
      .filter((file) => /^(?:light|far-)/.test(file))
      .filter((file) => !files.some((used) => used.endsWith('/' + file)))
    expect(spare).toEqual([])
  })

  it.each(lit.map(({ id, baked }) => [id, baked!.model] as const))('%s weighs less than 4 MB', (id, model) => {
    const folder = fileOf(`/assets/environments/${id}/`)
    const files = [fileOf(model), ...readdirSync(folder).map((file) => folder + file)]
    expect(files.reduce((sum, file) => sum + statSync(file).size, 0)).toBeLessThan(4_000_000)
  })

  it.each(lit.map((scene) => [scene.id, scene] as const))('%s has a tour, and does all that its host is asked', (_, { stage, guide, look }) => {
    const events: StageEvent[] = []
    const director = new Director(stage, { onEvent: (event) => events.push(event) })
    let touched: readonly number[] | undefined
    function run(text: string) {
      const { question, actions } = hear(text, director.vocabulary())
      expect([question, actions.length], text).toEqual(['', 1])
      director.order(actions)
      for (let i = 0; i < 60 * 90; i++) {
        director.tick(1 / 60, { viewer: { x: 0, z: look.cameraDistance }, look: Math.PI })
        if (director.touch) touched = director.touch
        if (!director.busy) return
      }
      throw new Error('Never came to an end: ' + text)
    }
    run('Give me a tour')
    const said = events.flatMap((event) => (event.type === 'say' ? [event.line] : []))
    expect(said.sort()).toEqual(stage.things.map(({ line }) => line).sort())

    for (const { id, use } of stage.things) {
      if (!use) continue
      const turn = (on: boolean) => {
        // Said while it is off, or on, as a visitor would.
        const [way, ways] = on ? [use.on, use.onWords] : [use.off, use.offWords]
        for (const phrase of [way, ...(ways ?? [])])
          for (const text of [phrase, `${phrase}!`])
            expect(hear(text, director.vocabulary()), text).toEqual({ actions: [{ do: 'use', what: id, on }], question: '' })
        touched = undefined
        run(way)
        expect(touched, use.on).toEqual(use.hand)
        expect(director.using.includes(id), use.on).toBe(on)
        // It fills the scene, which is composed for a visitor and a host who stand where they started.
        expect(distance(director.position, stage.start), use.on).toBeLessThan(0.1)
      }
      // What is on when the visitor comes has to go off first.
      expect(director.using.includes(id)).toBe(Boolean(use.running))
      for (const on of use.running ? [false, true] : [true, false]) turn(on)
    }
    expect(events.filter(({ type }) => type === 'refused')).toEqual([])
    expect(guide?.asks).toHaveLength(2)
  })

  // A phone draws no shadows, and a host without this one floats.
  it.each(lit.map(({ id, softShadow }) => [id, softShadow] as const))('%s has a shadow at the feet of its host', (_, softShadow) => {
    expect(softShadow).toBeTruthy()
  })

  it('stops the light show for whoever cannot bear it, in any words', () => {
    const show = new Director(sceneFor('concert-stage').stage)
    show.using = ['lights']
    for (const text of [
      'No flashing lights, please',
      'No strobes!',
      'Stop flashing',
      'Turn off the flashing',
      'Turn the flashing off',
      'Switch off the flashing lights',
      'Stop the strobe',
      'Make the flashing stop',
      'Stop the flickering',
      'No blinking, please',
      'I don’t want flashing lights',
      'I can’t stand flashing lights',
      'No light show, I have epilepsy'
    ])
      expect(hear(text, show.vocabulary('Simon')).actions, text).toEqual([{ do: 'use', what: 'lights', on: false }])
    // Before it has begun, the same words get his answer about flashing lights.
    show.using = []
    expect(hear('I don’t want flashing lights', show.vocabulary('Simon')).actions).toEqual([])
  })

  it('has fires burning at the old gate when the visitor comes', () => {
    expect(new Director(sceneFor('old-gate').stage).using).toEqual(['fire'])
  })
})

import { InstancedMesh, Matrix4, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Director, free } from '@ci-avatar/engine/walk'
import { Kit } from '../dioramas/kit'
import { SCENES } from '../scenes'
import { pollinators } from './pollinators'
import { garden } from './garden'
import { wildlife } from './wildlife'
import { availableBeats, fieldScene, hasJourney, prepareTurn, castFor } from './sceneCast'
import { bedsFor } from './planting'

describe.each(SCENES.filter(hasJourney))('Wildlife in $label', ({ id }) => {
  const animal = wildlife[id]
  const focus = bedsFor(id)[0]

  it('keeps animals near their habitat, animates their wings or fins and releases the batches', () => {
    const k = new Kit()
    try {
      const perches = garden(k, id)
      pollinators(k, id, perches)
      k.finish()
      const root = k.root.getObjectByName('wildlife-' + id)!
      expect(root.userData.species).toBe(animal.label)
      expect(k.root.getObjectByName('Planting · ' + animal.flower)).toBeDefined()
      const body = root.getObjectByName(animal.label) as InstancedMesh
      const wings = root.getObjectByName(animal.kind === 'fish' ? 'Tail fins' : 'Right wings') as InstancedMesh
      expect(body.count).toBeGreaterThan(1)
      const p = new Vector3(),
        m = new Matrix4()
      const rest = wings.instanceMatrix.array.slice()
      for (const t of [0.1, 1.7, 9, 60, 3600]) {
        for (const tick of k.ticks) tick(t, 0)
        for (const mesh of [body, wings]) {
          expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true)
          for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m)
            p.setFromMatrixPosition(m)
            if (animal.kind === 'fish') {
              expect(Math.hypot(p.x, p.z)).toBeLessThan(focus.radius * 0.9)
              expect(p.y).toBeGreaterThan(0.17)
              expect(p.y).toBeLessThan(0.44)
            } else if (i < 3) {
              expect(Math.hypot(p.x - focus.x, p.z - focus.z)).toBeLessThan(0.86)
              expect(p.y).toBeGreaterThanOrEqual(Math.min(0.74, perches[0].tip[1]))
              if (i === 0 && t === 0.1) expect(p.distanceTo(new Vector3(...perches[0].tip))).toBeLessThan(0.06)
            }
          }
        }
      }
      expect(wings.instanceMatrix.array).not.toEqual(rest)
      const release = vi.fn()
      body.addEventListener('dispose', release)
      k.dispose()
      expect(release).toHaveBeenCalledOnce()
      expect(k.ticks).toHaveLength(0)
    } finally {
      if (k.root.children.length) k.dispose()
    }
  })

  it('offers a separate discovery to the cast and walks to it without advancing the plot', () => {
    const scene = fieldScene(id)
    const t = scene.stage.things.find((o) => o.id === 'wildlife')!
    expect(t.label).toBe(animal.label)
    expect(t.line).toBe(animal.line)
    expect(free(t.stand!, scene.stage.floor)).toBe(true)
    const state = {
      using: [],
      carrying: undefined,
      placements: new Map<string, string>(),
      busy: false,
      gesturing: false,
      seated: false
    }
    const cue = availableBeats(scene, state).find((b) => b.key === 'show-wildlife')!
    const request = prepareTurn(
      scene,
      castFor(id)!,
      state,
      { turns: [], notes: ['', ''] },
      'What lives here?',
      'visitor',
      false,
      '',
      0,
      { step: 0, away: true }
    )
    expect(request.context).toContain(animal.label)
    let saw = false
    const d = new Director(scene.stage, {
      onEvent(e) {
        if (e.type === 'refused') throw Error('Cannot reach ' + animal.label)
        if (e.type === 'done' && e.action.do === 'show' && e.action.what === 'wildlife') saw = true
      }
    })
    const frame = { viewer: { x: scene.stage.start.x, z: scene.stage.start.z + 3 }, look: Math.PI }
    d.tick(0, frame)
    d.order(cue.actions)
    for (let i = 0; i < 1800 && d.busy; i++) d.tick(1 / 60, frame)
    expect(saw).toBe(true)
    expect(Math.hypot(d.position.x - t.stand!.x, d.position.z - t.stand!.z)).toBeLessThan(0.28)
  })
})
it('keeps reduced-motion wildlife visible without flight or swimming loops', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  try {
    for (const id of ['star-ferry', 'kitchen'] as const) {
      const k = new Kit()
      const perches = garden(k, id)
      pollinators(k, id, perches)
      const body = k.root.getObjectByName(wildlife[id].label) as InstancedMesh
      const start = body.instanceMatrix.array.slice()
      for (const tick of k.ticks) tick(6, 0)
      expect(body.instanceMatrix.array).toEqual(start)
      expect(start.some((x) => x !== 0)).toBe(true)
      k.dispose()
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

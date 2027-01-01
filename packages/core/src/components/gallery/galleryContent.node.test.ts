import { Director, hear, MOVES } from '@ci-avatar/engine/walk'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { CAST } from '../../services/characters'
import { guideReply } from '../../services/llm/config/guide'
import { findGroup, type DirectedConfig } from '../../services/llm/config/scriptedReply'
import { stories } from '../scene/environment/locus/stories'
import { SCENES, sceneFor } from '../scene/environment/scenes'
import { FACES, SMALL_TALK, addressOf, lineOf, movesFor, ordersFor, questionsFor } from './galleryContent'
import { SECTIONS, galleryInUrl } from './galleryState'
import { LOCUS_SCENES } from './locusScenes'
import { recordingsOf } from './playVoice'

const scenes = SCENES.map((scene) => [scene.label, scene] as const)
const atRest = { seated: false, following: false, away: false, using: [] }
const replies: DirectedConfig = JSON.parse(
  readFileSync(
    new URL('../../../../../apps/web/public/assets/directed-responses.json', import.meta.url),
    'utf8'
  )
)

describe.each(scenes)('the gallery in %s', (_, scene) => {
  const { stage, guide } = scene
  const heard = (text: string) => hear(text, new Director(stage).vocabulary('June'))

  it('has only orders among the orders to say', () => {
    const phrases = ordersFor(scene).flatMap((group) => group.phrases)
    expect(phrases.filter((phrase) => !heard(phrase).actions.length)).toEqual([])
    expect(new Set(phrases).size).toBe(phrases.length)
  })

  it('has buttons for every gesture, each doing what its words do', () => {
    const { gestures } = movesFor(stage, atRest)
    expect(new Set(gestures.map(({ id }) => id))).toEqual(new Set(MOVES))
    for (const { say, actions } of [...gestures, ...FACES])
      expect(heard(say), say).toEqual({ actions, question: '' })
  })

  it('asks its host only what they can answer or do', () => {
    const questions = questionsFor(scene).flatMap((group) => group.phrases)
    expect(questions.length > 0).toBe(Boolean(guide))
    for (const question of guide ? [...questions, ...SMALL_TALK[0].phrases] : [])
      if (!heard(question).actions.length)
        expect(guideReply(scene, question)?.response, question).not.toBe(guide!.otherwise)
  })

  it('has a card with a picture', () => {
    const card = new URL(`../../../../../assets/environments/${scene.id}/card.webp`, import.meta.url)
    expect(readFileSync(card).byteLength).toBeLessThan(40 * 1024)
  })

  it('is still open at its address', () => {
    for (const section of SECTIONS) {
      const address = new URLSearchParams(addressOf(scene, section))
      expect([address.get('env'), galleryInUrl(address.toString())]).toEqual([scene.id, section])
    }
  })
})

it('writes the names of things as a sentence does', () => {
  const phrases = ordersFor(sceneFor('datacenter-1970s')).flatMap((group) => group.phrases)
  expect(phrases).toEqual(expect.arrayContaining(['Show me the Xerox Alto', 'Show me the disk storage']))
})

it('has an answer for all its small talk but the awkward', () => {
  for (const { title, phrases } of SMALL_TALK)
    for (const phrase of phrases) {
      expect(hear(phrase, { name: 'June' }).actions, phrase).toEqual([])
      if (title !== 'Awkward ones') expect(findGroup(phrase, replies), phrase).toBeDefined()
    }
})

it('lets each of the cast introduce themselves', () => {
  for (const character of CAST) {
    expect(lineOf(character)).toContain(character.name)
    expect(lineOf(character)).not.toMatch(/[{}]/)
  }
})

it('can play the recorded introduction of every featured guide, including Oscar in his other blazer', () => {
  for (const id of ['oscar', 'june', 'iris']) {
    const guide = CAST.find((character) => character.id === id)!
    const intro = lineOf(guide)
    expect(recordingsOf(id, intro), intro).toBeDefined()
    if (id === 'oscar') expect(intro).toContain('I drew this lounge')
  }
})

it('opens where an address says', () => {
  expect(['', '?env=kitchen', '?gallery', '?gallery=voices', '?gallery=locus', '?gallery=nowhere'].map(galleryInUrl)).toEqual([
    undefined,
    undefined,
    'people',
    'voices',
    'scenes',
    'people'
  ])
})

it('keeps a small local illustration for every featured Locus preset', () => {
  expect(LOCUS_SCENES).toHaveLength(17)
  expect(new Set(LOCUS_SCENES.map(({ id }) => id)).size).toBe(LOCUS_SCENES.length)
  for (const { id } of LOCUS_SCENES) {
    expect(id).toMatch(/^[a-z0-9-]+$/)
    const card = readFileSync(new URL(`../../../../../assets/environments/locus/${id}.webp`, import.meta.url))
    expect(card.toString('ascii', 8, 12)).toBe('WEBP')
    expect(card.byteLength).toBeLessThan(40 * 1024)
  }
})

it('lists each scene once and pairs each companion visit with its original preset and prompts', () => {
  const review = readFileSync(new URL('../../../../../docs/SCENE-AUDIT.md', import.meta.url), 'utf8')
  const rows = review.split('\n').filter((row) => row.startsWith('| [') && /\?(env|locus|scene)=/.test(row))
  expect(rows).toHaveLength(SCENES.length + LOCUS_SCENES.length)
  for (const { id } of SCENES) {
    const link = `(https://opencompanion.org/?env=${id})`
    expect(rows.filter((row) => row.includes(link)), id).toHaveLength(1)
  }
  const visits = rows.filter((row) => row.includes('?locus=') || row.includes('?scene='))
  expect(visits.map((row) => row.split(' | ').slice(0, 2))).toEqual(
    LOCUS_SCENES.map(({ id, title }) => [
      `| [${title}](https://opencompanion.org/?locus=${id}) · [Original](https://web.enterlocus.com/?scene=${id})`,
      `“Show me the ${stories[id].sight}” · “${stories[id].question}”`
    ])
  )
})

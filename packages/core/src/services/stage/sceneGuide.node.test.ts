import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { museumScenes } from '../../components/scene/environment/scenes/museum'
import type { SceneCompany } from './sceneInteraction'
import { createSceneGuide } from './sceneGuide'
import { aimAt, director, enterStage, leaveStage, setStageStatus } from './stageService'

const guest = { name: 'Alma', id: 'wages-clerk', at: { x: 0, z: -1 }, pronoun: 'her' as const }
let people: SceneCompany
let guide: ReturnType<typeof createSceneGuide>
const gallery = museumScenes[0]
function run() {
  for (let i = 0; i < 500 && director.busy; i++) {
    director.tick(0.05, { viewer: { x: 0, z: 3 }, look: Math.PI })
    setStageStatus({ busy: director.busy, using: director.using })
  }
  expect(director.busy).toBe(false)
}

beforeEach(() => {
  people = { actor: { name: 'June', id: 'museum:guide', body: 'june' }, guests: [guest], permits: () => true }
  enterStage(gallery.stage)
  setStageStatus({ ready: true })
  guide = createSceneGuide(
    () => gallery.id,
    () => people
  )
})
afterEach(() => {
  leaveStage()
  vi.restoreAllMocks()
})

test.each([
  'June, show her how this works.',
  'Show Alma how to start the tape drive',
  'Demonstrate the IBM 2401 to Alma'
])('confirmed explanation and attributed memory for %s', async (text) => {
  aimAt({ x: 1, z: -2, thing: 'tape' })
  const response = guide.respond(text)
  expect(director.using).toEqual([])
  expect((await guide.respond('Alma, what did you see?'))?.line).toMatch(/didn’t see/)
  run()
  const result = await response
  expect(result?.receipt).toMatchObject({
    status: 'completed',
    command: 'use-tape',
    recipient: guest.id,
    witnesses: [guest.id]
  })
  expect(result?.line).toContain('Watch the reels.')
  expect(await guide.respond('Alma, what did you see?')).toMatchObject({
    speaker: 'Alma',
    line: 'I saw it. June started the tape drive.'
  })
  expect((await guide.respond(text))?.line).toContain('already running')
  expect(director.using).toEqual(['tape'])
  guide.forget()
  expect((await guide.respond('Alma, what did you see?'))?.line).toMatch(/didn’t see/)
})

test('before contact, a negated command cancels the pending demonstration and leaves no credit', async () => {
  const response = guide.respond('Show her how the tape drive works')
  expect(director.busy).toBe(true)
  expect((await guide.respond('June, don’t start it!'))?.line).toContain('alone')
  run()
  expect(await response).toBeUndefined()
  expect(director.using).toEqual([])
  expect((await guide.respond('What did you do?'))?.line).toContain('haven’t')
})
test('ambiguity, a missing guest and stale pointing require a fresh selection', async () => {
  const timer = vi.spyOn(performance, 'now').mockReturnValue(30)
  aimAt({ x: 1, z: -2, thing: 'tape' })
  timer.mockReturnValue(8100)
  expect((await guide.respond('Show her how this works'))?.line).toContain('Which exhibit')
  people.guests = [guest, { ...guest, id: 'manager', name: 'Jane' }]
  expect((await guide.respond('Show her how the tape drive works'))?.line).toContain('Who should')
  people.guests = []
  expect((await guide.respond('Show Alma how the tape drive works'))?.line).toContain('Invite')
  expect(director.busy).toBe(false)
})
test('a missing grant blocks both direct commands and natural demonstrations', async () => {
  people.permits = () => false
  for (const text of ['Show Alma how the tape drive works', 'Wind the reels', 'Start the tape drive']) {
    expect((await guide.respond(text))?.line, text).toContain('can’t do')
  }
  expect(director.busy).toBe(false)
})
test('an utterance that asks for history or another topic stays on the existing provider path', () => {
  for (const text of [
    'Who invented the tape drive?',
    'I don’t know how to start the tape drive',
    'What is a CPU?',
    'Stop'
  ]) {
    expect(guide.respond(text), text).toBeUndefined()
  }
})
test.each(museumScenes)(
  '$id accepts the console’s current selection and checks effect before explaining',
  async (scene) => {
    enterStage(scene.stage)
    const exhibit = scene.stage.things.find((t) => t.use)!
    const viaMenu = createSceneGuide(
      () => scene.id,
      () => people,
      () => exhibit.id
    )
    const response = viaMenu.respond('Show Alma how this works')
    run()
    expect((await response)?.receipt).toMatchObject({
      status: 'completed',
      target: exhibit.id,
      sceneId: scene.id
    })
  }
)

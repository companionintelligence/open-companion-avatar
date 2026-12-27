import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { distance, free } from '@ci-avatar/engine/walk'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import { stories } from '../dioramas/stories'
import { isDiorama } from '../environmentTypes'
import { SCENES } from '../scenes'
import { fieldScene, hasJourney } from './episodes'
import { companionWalk, speakerAt, type Performance } from './performance'
import { castFor } from './sceneCast'
import { visitRoutes, visitStop } from './visits'
import { visitorModel } from './visitorModel'
import { meetingView, visitorMotion } from './visitorMotion'

const rooms = SCENES.filter(hasJourney)
describe.each(rooms)('visiting $id', (room) => {
  it('keeps the other world’s partner and substitutes a distinct model if already in use', () => {
    const local = castFor(room.id)!.people[1].model!
    for (const source of visitRoutes(room.id))
      for (const index of [0, 1, 2, 3]) {
        const { host, visitor, away } = visitStop(source, index)
        if (host !== room.id) continue
        const other = castFor(visitor)!.people[1]
        const file =
          AvatarOptions[
            isDiorama(visitor) ? stories[visitor].cast[1].model : (other.model as keyof typeof AvatarOptions)
          ]
        expect(file).toMatch(/rocketbox\/.+\.glb/)
        expect(visitorModel(visitor, room.id, away, '', local)).toBe(file)
        const second = visitorModel(visitor, room.id, away, file, local)
        expect(second).toBeTruthy()
        expect(second).not.toBe(file)
      }
  })

  for (const away of [false, true]) {
    it('walks a clear aisle, greets and responds in the ' + (away ? 'field' : 'home'), () => {
      const scene = away ? fieldScene(room.id) : room
      const { floor, start } = scene.stage
      const scale = scene.look.figureScale ?? 1
      const move = companionWalk(floor, start, 1)!
      const walk = visitorMotion(floor)
      const show: Performance = { since: 0 }
      if (away) {
        const [x, , z] = scene.stage.things.find((t) => t.id === 'guest')!.at
        show.guestAt = { x, z: z - 1 }
      }
      if (isDiorama(scene.id)) show.firstAt = companionWalk(floor, start, -1)!(start, 0.04)
      expect(walk(show, start, 0.04, 0)).toBeUndefined()
      let frame: ReturnType<typeof walk>
      let gap = Infinity
      let minimum = Infinity
      for (let i = 0; i < 115; i++) {
        show.listeningTo = move(
          start,
          0.04,
          show.firstAt,
          undefined,
          undefined,
          show.guestAt,
          undefined,
          undefined,
          show.visitorAt
        )
        frame = walk(show, start, 0.04, i * 40)!
        show.visitorAt = frame.mark
        if (!free(frame.mark, floor)) throw Error('Visitor entered an obstacle')
        for (const peer of [start, show.firstAt, show.listeningTo, show.guestAt])
          if (peer) minimum = Math.min(minimum, distance(peer, frame.mark))
        gap = distance(show.listeningTo, frame.mark)
      }
      expect(minimum).toBeGreaterThan(0.66)
      expect(gap).toBeLessThan(1.7)
      expect(frame!.mark.distance).toBeGreaterThan(0.4)
      expect(frame!.mark.weight).toBeLessThan(0.03)
      expect(frame!.gesture?.kind).toBe('wave')
      for (const aspect of [390 / 844, 1180 / 820, 16 / 9]) {
        const { host, mark, destination } = frame!
        const view = meetingView(host, destination, scene.floorHeight?.(host.x, host.z) ?? 0, scale, aspect, 50, start)
        const camera = new PerspectiveCamera(50, aspect, 0.1, 100)
        camera.position.set(...view.eye)
        camera.lookAt(...view.target)
        camera.updateMatrixWorld()
        for (const actor of [host, mark]) {
          const head = new Vector3(
            actor.x,
            (scene.floorHeight?.(actor.x, actor.z) ?? 0) + 1.65 * scale,
            actor.z
          ).project(camera)
          expect(Math.abs(head.x)).toBeLessThan(0.89)
          expect(Math.abs(head.y)).toBeLessThan(0.65)
        }
      }
      show.visitorSpeaking = true
      expect(speakerAt(show, 1, start)).toBe(show.visitorAt)
      show.visitorMood = 'cooperate'
      expect(walk(show, start, 0.04, 5000)?.gesture?.kind).toBe('nod')
      show.visitorMood = 'contest'
      expect(walk(show, start, 0.04, 8000)?.gesture?.kind).toBe('inspect')
    })
  }
})

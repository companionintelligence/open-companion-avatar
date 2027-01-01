import { describe, expect, it } from 'vitest'

import { PerspectiveCamera, Vector3 } from 'three'
import type { Action, Point } from '@ci-avatar/engine/walk'

import { LOCUS_SCENES } from '../../gallery/locusScenes'
import { dioramaView } from '../environment/dioramas/view'
import { locusVisit } from '../environment/locus/visit'
import { worlds } from '../environment/scenes/worlds'
import {
  Onlooker, carry, conversationView, fitConversation, lookAngles, wasDrag, type Anchor, type Lens, type Subject
} from './onlooker'

const half = Math.tan((25 * Math.PI) / 180)
const lens = { half, wide: half * 1.6, near: 2.9, far: 4.2 }
/** A phone held upright, with a bar across the top of the picture. */
const phone = { half, wide: half * 0.46, top: 0.72, near: 3.2, far: 4.6 }
const standing = { x: 0, z: 0, head: 1.6, size: 1, active: false }

describe('the flat-screen camera', () => {
  it.each([30, 60, 120])('keeps a held stick on course when taking control of another actor at %i fps', (fps) => {
    const eye = new Onlooker()
    const camera = new Vector3(0, 1.6, 3)
    const target = new Vector3(0, 1, 0)
    const actor = { ...standing, active: true, x: 3 }
    eye.goTo([3, 2.4, 3.65], [3, 0.76, 0], actor)
    for (let i = 0; i <= fps; i++) {
      actor.x = 3 + i / fps
      eye.update(1 / fps, actor, camera, target, { ...phone, track: true })
      expect(camera.x).toBeCloseTo(target.x, 6)
      if (i >= fps / 2) expect(Math.abs(target.x - actor.x)).toBeLessThan(0.03)
    }
    expect(eye.managing).toBe(false)
    expect(camera.z).toBeCloseTo(3.65, 2)
  })

  it('leaves the actor within reach after interrupting an incoming view with a pinch', () => {
    const eye = new Onlooker()
    const camera = new Vector3(0, 1.6, 3)
    const target = new Vector3(0, 1, 0)
    const actor = { ...standing, x: 3 }
    eye.goTo([3, 2.4, 3.65], [3, 0.76, 0], actor)
    eye.update(1 / 60, actor, camera, target, { ...phone, track: true })
    eye.grasp()
    camera.y += 2
    target.y += 2
    eye.update(1 / 60, actor, camera, target, { ...phone, track: true })
    const visible = seen({ camera, target }, { x: 3, y: 1.2, z: 0 }, phone)
    expect(Math.abs(visible.x)).toBeLessThan(0.55)
    expect(Math.abs(visible.y)).toBeLessThan(0.48)
    expect(eye.managing).toBe(false)
  })

  it('centres the selected walker immediately when motion is reduced', () => {
    const eye = new Onlooker()
    const camera = new Vector3(0, 1.6, 3)
    const target = new Vector3(0, 1, 0)
    const actor = { ...standing, x: 3, z: -2 }
    eye.goTo([3, 2.4, 1.65], [3, 0.76, -2], actor)
    eye.update(1 / 60, actor, camera, target, { ...phone, track: true, jump: true })
    expect(target.toArray()).toEqual([3, 0.76, -2])
    expect(eye.managing).toBe(false)
  })

  it('keeps the hairline below the phone header on a close pinch and restores framing on zoom out', () => {
    const eye = new Onlooker()
    const picture = { camera: { x: 0, y: 2.4, z: 3.65 }, target: { x: 0, y: 0.76, z: 0 } }
    const orbit = { ...phone, track: true }
    run(eye, picture, 0.1, standing, orbit)
    const framed = structuredClone(picture)
    const zoom = (factor: number) => {
      const { camera, target } = picture
      camera.y = target.y + factor * (camera.y - target.y)
      camera.z = target.z + factor * (camera.z - target.z)
      run(eye, picture, 0.1, standing, orbit)
    }
    zoom(0.48)
    expect(seen(picture, { x: 0, y: 1.81, z: 0.04 }, phone).y).toBeLessThan(0.68)
    zoom(1 / 0.48)
    expect(picture.target.y).toBeCloseTo(framed.target.y)
    expect(picture.camera.y).toBeCloseTo(framed.camera.y)
  })

  it('tilts under the kitchen rafters on a short phone and restores the view when the header closes', () => {
    const eye = new Onlooker()
    const picture = { camera: { x: 0, y: 2.2, z: 3.65 }, target: { x: 0, y: 0.76, z: 0 } }
    const limited = { ...phone, track: true, eyeHeight: 2.2, top: 0.42 }
    run(eye, picture, 1, standing, limited)
    expect(picture.camera.y).toBeLessThanOrEqual(2.2)
    expect(seen(picture, { x: 0, y: 1.81, z: 0 }, phone).y).toBeLessThan(0.42)
    run(eye, picture, 1, standing, { ...limited, top: 0.84 })
    expect(picture.camera.y).toBeCloseTo(2.2)
    expect(picture.target.y).toBeCloseTo(0.76)
  })

  it('preserves the chosen orbit during a long manual walk, including after a drag', () => {
    const eye = new Onlooker()
    const camera = new Vector3(0, 2, 3)
    const target = new Vector3(0, 1, 0)
    for (let i = 0; i <= 240; i++) {
      if (i === 120) {
        eye.grasp()
        camera.set(target.x + 3, 2, target.z)
      }
      const x = i / 30
      eye.update(1/60, { ...standing, active: true, x }, camera, target, { ...lens, track: true })
      expect(camera.x - x).toBeCloseTo(i < 120 ? 0 : 3)
      expect(target.x).toBeCloseTo(x)
    }
  })
  it('keeps its eye level and the full figure when the trail climbs to the aqueduct', () => {
    const follower = new Onlooker()
    const camera = new Vector3(0, 1.6, 4)
    const target = new Vector3(0, 1.3, 0)
    for (const ground of [0, .34, .66, 1.16]) {
      follower.update(1 / 60, { ...standing, head: 1.6 + ground, ground }, camera, target, lens)
      expect(camera.y - ground).toBeCloseTo(1.6)
      expect(target.y - ground).toBeCloseTo(1.3)
    }
  })

  const view = () => ({ camera: { x: 0, y: 1.6, z: 2.27 }, target: { x: -0.24, y: 1.4, z: 0 } })
  type View = ReturnType<typeof view>
  const run = (
    eye: Onlooker,
    { camera, target }: View,
    seconds: number,
    at: Subject = standing,
    through: Lens = lens
  ) => {
    for (let i = 0; i < seconds * 60; i++) eye.update(1 / 60, at, camera, target, through)
  }
  /** An order, in a room with this much floor behind the camera. */
  const hear = (eye: Onlooker, { camera, target }: View, order: Action | 'steer', room = 4) =>
    eye.heed(order, camera, target, () => room)
  const go: Action = { do: 'stroll' }
  /** The avatar walks from one place to another at its usual pace, and the picture with it. */
  const walk = (
    eye: Onlooker,
    picture: View,
    from: Point,
    to: Point,
    through: Lens = lens,
    seen = () => {}
  ) => {
    const seconds = Math.hypot(to.x - from.x, to.z - from.z) / 1.1
    for (let i = 0; i <= seconds * 60; i++) {
      const t = Math.min(1, i / 60 / seconds)
      const at = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }
      eye.update(1 / 60, { ...standing, ...at, active: true }, picture.camera, picture.target, through)
      seen()
    }
  }
  const apart = ({ camera, target }: View) => Math.hypot(camera.x - target.x, camera.z - target.z)
  const from = ({ camera }: View, at: Point) => Math.hypot(camera.x - at.x, camera.z - at.z)
  /** How much of the picture above its middle the top of the head takes up: 1 is the top edge. */
  const crown = (picture: View, head: number) => {
    const rise = (height: number) => Math.atan2(height - picture.camera.y, apart(picture))
    return Math.tan(rise(head * 1.12) - rise(picture.target.y)) / half
  }

  it.each(worlds)('frames the first action after the opening cast shot in $id on a phone', ({ stage, look }) => {
    const aspect = 390 / 844
    const opening = dioramaView(aspect, 0)
    const { start } = stage
    const place = ([x, y, z]: number[]) => ({ x: start.x + x, y, z: start.z + z })
    const picture = { camera: place(opening.position), target: place(opening.target) }
    const through = { ...phone, wide: half * aspect, landmark: look.landmark }
    const eye = new Onlooker()
    run(eye, picture, 1, { ...standing, ...start }, phone)
    const [parcel, , receiver] = stage.things
    hear(eye, picture, { do: 'fetch', what: parcel.id, to: receiver.id })
    walk(eye, picture, start, parcel.stand!, through)
    walk(eye, picture, parcel.stand!, receiver.stand!, through)
    hear(eye, picture, { do: 'use', what: receiver.id, on: true })
    const [x, y, z] = receiver.at
    const actor = { ...standing, ...receiver.stand!, shows: { x, y, z, size: receiver.size } }
    run(eye, picture, 1, actor, through)
    for (const side of [-0.28, 0.28]) {
      expect(Math.abs(seen(picture, { ...actor, x: actor.x + side, y: 1.25 }, through).x)).toBeLessThan(0.95)
    }
    const edge = receiver.size![0] / 2
    for (const side of [-edge, edge]) {
      expect(Math.abs(seen(picture, { x: x + side, y, z }, through).x)).toBeLessThan(1)
    }
  })

  it.each(LOCUS_SCENES)('keeps the guide and signal in the portrait frame in $title', ({ id }) => {
    const { stage, look } = locusVisit(id)
    const picture = {
      camera: { x: 0, y: standing.head, z: look.portraitCameraDistance },
      target: { x: 0, y: standing.head - look.portraitCameraTargetDrop, z: 0 }
    }
    const eye = new Onlooker()
    const [viewpoint, lamp] = stage.things
    run(eye, picture, 1, standing, phone)
    hear(eye, picture, { do: 'show', what: viewpoint.id })
    walk(eye, picture, stage.start, viewpoint.stand!, phone)
    hear(eye, picture, { do: 'use', what: lamp.id, on: true })
    walk(eye, picture, viewpoint.stand!, lamp.stand!, phone)
    const [x, y, z] = lamp.at
    const guide = { ...standing, ...lamp.stand!, shows: { x, y, z, size: lamp.size } }
    run(eye, picture, 1, guide, phone)
    expect(Math.abs(seen(picture, { ...guide, y: guide.head }, phone).x)).toBeLessThan(0.8)
    expect(Math.abs(seen(picture, guide.shows, phone).x)).toBeLessThan(0.95)
  })

  it('leaves a portrait orbit alone when the visitor takes over during a world action', () => {
    const eye = new Onlooker()
    const picture = view()
    const through = { ...phone, landmark: worlds[0].look.landmark }
    hear(eye, picture, go)
    run(eye, picture, 1, standing, through)
    eye.grasp()
    picture.target.x = 0.24
    run(eye, picture, 1, standing, through)
    expect(picture.target.x).toBeCloseTo(0.24)
  })

  it('keeps the mill blades and the visitor’s feet in view at the end of a trail', () => {
    const eye = new Onlooker()
    const picture = view()
    const landmark = { x: 6.8, y: 4.52, z: -19, height: 7.1 }
    const through = { ...lens, landmark }
    const place = { ...standing, x: 5.62, z: -16.4, head: 2.76, ground: 1.16 }
    run(eye, picture, 1)
    hear(eye, picture, go)
    walk(eye, picture, standing, place, through)
    run(eye, picture, 3, place, through)
    const camera = new PerspectiveCamera(50, 1.6, .01, 100)
    camera.position.copy(picture.camera)
    camera.lookAt(new Vector3().copy(picture.target))
    camera.updateMatrixWorld()
    for (const p of [new Vector3(6.8, 8.07, -17), new Vector3(place.x, place.ground, place.z)]) {
      const screen = p.project(camera)
      expect(Math.abs(screen.y)).toBeLessThan(.91)
      expect(Math.abs(screen.x)).toBeLessThan(.9)
    }
  })

  it('does not move while the avatar stands still', () => {
    const picture = view()
    run(new Onlooker(), picture, 2)
    expect(picture).toEqual(view())
  })

  it('stands where it is and turns with a short walk', () => {
    const { camera, target } = view()
    const eye = new Onlooker()
    for (let i = 0; i <= 60; i++)
      eye.update(1 / 60, { ...standing, x: i / 60, active: true }, camera, target, lens)
    expect(camera).toEqual(view().camera)
    // The room's framing keeps the avatar off centre, and still does.
    expect(target.x).toBeCloseTo(0.76, 6)
    expect(target.y).toBe(1.4)
  })

  it('comes along when it is left behind, without catching up', () => {
    const picture = view()
    walk(new Onlooker(), picture, standing, { x: 0, z: -6 })
    expect(from(picture, { x: 0, z: -6 })).toBeCloseTo(4.7, 0)
    expect(picture.camera.y).toBe(1.6)
  })

  it('stands back from a close-up to show the whole body', () => {
    const picture = view()
    picture.camera.z = 0.73
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 5)
    expect(from(picture, standing)).toBeCloseTo(2.9, 2)
    expect(picture.target.y).toBeCloseTo(0.96, 2)
  })

  it('stands no nearer than it did', () => {
    const picture = view()
    picture.camera.z = 3.6
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 4)
    expect(picture.camera.z).toBeCloseTo(3.6, 6)
  })

  it('stops before the wall behind it', () => {
    const picture = view()
    picture.camera.z = 1.5
    const eye = new Onlooker()
    hear(eye, picture, go, 0.6)
    run(eye, picture, 5)
    expect(from(picture, { x: 0, z: 1.5 })).toBeCloseTo(0.6, 2)
  })

  it('has the whole avatar in the picture wherever it goes, and is in its place again when it comes back', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 4)
    const place = { ...picture.camera }
    const [far, close] = [
      { x: -2, z: -3 },
      { x: 0.4, z: 1.2 }
    ]
    walk(eye, picture, standing, far)
    run(eye, picture, 2, { ...standing, ...far })
    hear(eye, picture, { do: 'show', what: 'mouse' })
    walk(eye, picture, far, close)
    run(eye, picture, 3, { ...standing, ...close })
    expect(from(picture, close)).toBeGreaterThan(2.85)
    hear(eye, picture, { do: 'home' })
    walk(eye, picture, close, standing)
    run(eye, picture, 4)
    expect(from(picture, place)).toBeLessThan(0.01)
  })

  it('sets off, walks and stops as a person does, without a jerk', () => {
    const picture = view()
    const eye = new Onlooker()
    run(eye, picture, 0.1)
    let last = { ...picture.camera }
    let speed = 0
    const seen = () => {
      const now = Math.hypot(picture.camera.x - last.x, picture.camera.z - last.z) * 60
      expect(Math.abs(now - speed)).toBeLessThan(0.25)
      expect(now).toBeLessThan(1.8)
      ;[last, speed] = [{ ...picture.camera }, now]
    }
    let at: Point = standing
    for (const to of [
      { x: -1, z: -5 },
      { x: 1.5, z: 1.6 },
      { x: 3, z: -4 },
      { x: 0, z: 0 }
    ]) {
      hear(eye, picture, go)
      walk(eye, picture, at, to, lens, seen)
      at = to
    }
  })

  it('waits where it is for an avatar that has been called', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    walk(eye, picture, standing, { x: 0, z: -1.5 })
    run(eye, picture, 2, { ...standing, z: -1.5 })
    const { z } = picture.camera
    hear(eye, picture, { do: 'come' })
    walk(eye, picture, { x: 0, z: -1.5 }, { x: 0, z: 1 })
    run(eye, picture, 2, { ...standing, z: 1 })
    expect(picture.camera.z).toBeCloseTo(z, 1)
    // All of that is near, and its face is still in the picture.
    expect(crown(picture, 1.6)).toBeLessThan(0.9)
  })

  it('stands back for a dance, and returns to the close-up it was in', () => {
    const picture = view()
    picture.camera.z = 0.73
    const eye = new Onlooker()
    run(eye, picture, 0.1)
    const before = structuredClone(picture)
    hear(eye, picture, { do: 'perform', move: 'dance' })
    run(eye, picture, 4, { ...standing, busy: true })
    expect(from(picture, standing)).toBeGreaterThan(2.8)
    run(eye, picture, 6)
    expect(picture.camera.z).toBeCloseTo(before.camera.z, 2)
    expect(picture.target.y).toBeCloseTo(before.target.y, 2)
    expect(eye.managing).toBe(false)
  })

  it('stays in a close-up for a gesture that fits one', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, { do: 'perform', move: 'wave' })
    run(eye, picture, 2, { ...standing, busy: true })
    expect(picture).toEqual(view())
  })

  it('walks back to the view it is sent to, and along with an avatar that has not stopped yet', () => {
    const picture = view()
    const eye = new Onlooker()
    run(eye, picture, 0.1, { ...standing, x: 2 })
    eye.goTo([2, 1.6, 1.5], [2, 1.5, 0], { x: 2, z: 0 })
    walk(eye, picture, { x: 2, z: 0 }, { x: 2.5, z: 0 })
    run(eye, picture, 5, { ...standing, x: 2.5 })
    const { camera, target } = picture
    ;[camera.x, camera.y, camera.z].forEach((v, i) => expect(v).toBeCloseTo([2.5, 1.6, 1.5][i], 2))
    ;[target.x, target.y, target.z].forEach((v, i) => expect(v).toBeCloseTo([2.5, 1.5, 0][i], 2))
    expect(eye.managing).toBe(false)
  })

  describe('ahead of an avatar that is on its way back', () => {
    const start = { x: 0, z: 0 }
    const away = { ...standing, x: -2, z: -1, busy: true, same: true }
    /** It has done something over there, and the view is told to go back first. */
    const ahead = () => {
      const picture = view()
      const eye = new Onlooker()
      run(eye, picture, 0.1)
      hear(eye, picture, go)
      walk(eye, picture, standing, away)
      eye.goTo([0, 1.6, 2.9], [0, 1.4, 0], start, true)
      return { picture, eye }
    }
    const places = ({ camera, target }: View) => [camera.x, camera.y, camera.z, target.x, target.y, target.z]
    const isBack = (picture: View) =>
      places(picture).forEach((value, i) => expect(value).toBeCloseTo([0, 1.6, 2.9, 0, 1.4, 0][i], 2))

    it('waits for it there, and is the visitor’s own again once it has come', () => {
      const { picture, eye } = ahead()
      run(eye, picture, 3, away)
      isBack(picture)
      expect(eye.leading).toBe(true)
      for (let i = 0; i <= 120; i++) {
        const left = 1 - i / 120
        run(eye, picture, 1 / 60, { ...away, x: away.x * left, z: away.z * left, active: true })
        isBack(picture)
      }
      run(eye, picture, 1, { ...standing, same: false })
      isBack(picture)
      expect([eye.leading, eye.managing]).toEqual([false, false])
    })

    it('turns to it where it is when something has come between', () => {
      const { picture, eye } = ahead()
      run(eye, picture, 3, away)
      const [before, half] = [places(picture), { ...standing, x: -1.4, z: -0.7 }]
      run(eye, picture, 1 / 60, { ...half, same: false })
      places(picture).forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThan(0.02))
      run(eye, picture, 3, half)
      expect(picture.target.x).toBeCloseTo(half.x, 2)
      expect(eye.watching).toBe(true)
    })

    it.each([
      ['comes', standing, 0],
      ['stops on the way', { ...standing, x: -1.4, z: -0.7 }, -1.4]
    ])('is not thrown about by a visitor who takes hold of it before the avatar %s', (_, end, x) => {
      const { picture, eye } = ahead()
      run(eye, picture, 3, away)
      eye.grasp()
      let before = places(picture)
      for (const at of [away, { ...away, x: -1.6 }, { ...end, same: false }, end]) {
        run(eye, picture, 1 / 60, at)
        const now = places(picture)
        now.forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThan(0.02))
        before = now
      }
      run(eye, picture, 3, end)
      expect(picture.target.x).toBeCloseTo(x, 2)
    })
  })

  it('keeps the face in the picture as the avatar comes close', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go, 0)
    run(eye, picture, 4)
    walk(eye, picture, standing, { x: 0, z: 1.6 })
    run(eye, picture, 2, { ...standing, z: 1.6 })
    expect(crown(picture, 1.6)).toBeLessThan(0.9)
  })

  it('looks up when the avatar grows out of a close-up', () => {
    const picture = view()
    picture.camera.z = 1
    const eye = new Onlooker()
    run(eye, picture, 1)
    run(eye, picture, 3, { ...standing, size: 1.4, head: 2.24 })
    expect(crown(picture, 2.24)).toBeLessThan(0.9)
  })

  /** Where a point is in the picture: 1 is the right edge, and the top one. */
  const seen = ({ camera, target }: View, at: { x: number; y: number; z: number }, { half, wide }: Lens) => {
    const eye = new PerspectiveCamera((Math.atan(half) * 360) / Math.PI, wide / half)
    eye.position.set(camera.x, camera.y, camera.z)
    eye.lookAt(target.x, target.y, target.z)
    eye.updateMatrixWorld()
    return new Vector3(at.x, at.y, at.z).project(eye)
  }
  const face = { x: 0, y: 1.6, z: 0 }

  it('turns around the observatory wall before centring a pair on a phone', () => {
    const iris = { x: 1.932, z: 0.898 }
    const finn = { x: 0.397, z: -0.382 }
    const orbit = { x: -0.45, z: 0.893 }
    const pair = fitConversation(iris, finn, orbit, phone.wide, 1, (way) => way.z > 0.5 ? 2.8 : 5)
    expect(pair).toBeDefined()
    const { way, back } = pair!
    const aim = { x: (iris.x + finn.x) / 2, y: 0.76, z: (iris.z + finn.z) / 2 }
    const camera = { x: aim.x + way.x * back, y: 2.4, z: aim.z + way.z * back }
    for (const actor of [iris, finn]) {
      expect(Math.abs(seen({ camera, target: aim }, { ...actor, y: 1.62 }, phone).x)).toBeLessThan(0.8)
    }
  })

  it.each([
    ['Star Ferry airlock', -1.099, 16.262, -1.404, 15.205, 16.85],
    ['Tidewatch boathouse', .436, 17.335, -.185, 15.603, 17.5]
  ] as const)('steps to the side of the %s when both diagonals look through a wall', (_, x, z, bx, bz, wall) => {
    const mid = (z + bz) / 2
    const pair = fitConversation({ x, z }, { x: bx, z: bz }, { x: 0, z: 1 }, phone.wide, .82,
      (way, wanted) => way.z > 0 ? Math.min(wanted, (wall - mid) / way.z) : wanted)
    expect(pair).toBeDefined()
    const { back, way } = pair!
    expect(mid + back * way.z).toBeLessThanOrEqual(wall)
    const target = { x: (x + bx) / 2, y: .62, z: mid }
    const camera = { x: target.x + back * way.x, y: 1.968, z: mid + back * way.z }
    for (const actor of [{ x, z }, { x: bx, z: bz }]) {
      expect(Math.abs(seen({ camera, target }, { ...actor, y: 1.33 }, phone).x)).toBeLessThan(.84)
    }
  })

  it('keeps June as the subject when there is no room for both actors', () => {
    const june = { x: -0.594, z: -0.402 }
    const sol = { x: 1.144, z: -0.183 }
    const pair = fitConversation(june, sol, { x: 0, z: 1 }, phone.wide, 1, () => 1.8)
    expect(pair).toBeUndefined()
  })

  it.each([
    ['Aurora Post', -1.007, -0.508],
    ['Storm Orchard', -1.383, -0.4],
    ['one behind the other', 0, 1.8],
    ['two metres apart', 2, 0]
  ] as const)('keeps both people in a phone shot (%s)', (_, x, z) => {
    const other = { x, z }
    const aim = { x: x / 2, y: 0.65, z: z / 2 }
    const { way, back } = conversationView(standing, other, { x: 0, z: 1 }, phone.wide, 0.82)
    const camera = { x: aim.x + way.x * back, y: 1.968, z: aim.z + way.z * back }
    const eyes = [standing, other].map((p) => seen({ camera, target: aim }, { ...p, y: 1.33 }, phone))
    expect(Math.abs(eyes[0].x - eyes[1].x)).toBeGreaterThan(0.62)
    for (const eye of eyes) {
      expect(Math.abs(eye.x)).toBeLessThan(0.8)
      expect(eye.y).toBeLessThan(0.6)
    }
  })

  it('keeps the brow of a tall avatar in the picture too, which is nearer than the crown', () => {
    const picture = { camera: { x: 0, y: 1.6, z: 1 }, target: { x: 0, y: 1.6, z: 0 } }
    const tall = { ...standing, head: 2.56, active: true }
    run(new Onlooker(), picture, 2, tall, { ...lens, top: 0.78 })
    const brow = Math.atan2(2.75 - 1.6, 1 - 0.23)
    const look = Math.atan2(picture.target.y - 1.6, 1)
    expect(Math.tan(brow - look) / half).toBeLessThan(0.78)
  })

  it('keeps looking at the same part of an avatar that grows or shrinks, from where it is', () => {
    const picture = view()
    const eye = new Onlooker()
    run(eye, picture, 1)
    for (const size of [1.2, 1.6, 0.5, 1]) {
      run(eye, picture, 4, { ...standing, size, head: 1.6 * size })
      expect(picture.target.y).toBeCloseTo(1.4 * size, 2)
      expect(picture.camera).toEqual(view().camera)
      expect(eye.managing).toBe(false)
    }
  })

  it('returns to the same part of an avatar that got smaller as it danced', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, { do: 'perform', move: 'dance' })
    run(eye, picture, 2, { ...standing, busy: true })
    const small = { ...standing, size: 0.5, head: 0.8 }
    run(eye, picture, 2, { ...small, busy: true })
    run(eye, picture, 6, small)
    expect(eye.managing).toBe(false)
    expect(picture.target.y).toBeCloseTo(0.7, 2)
    expect(from(picture, view().camera)).toBeLessThan(0.01)
  })

  it('turns to what it is shown beside the avatar, and back again', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 4, standing, phone)
    const before = { ...picture.target }
    const jars = { x: 0.95, y: 1.5, z: -0.4 }
    expect(seen(picture, jars, phone).x).toBeGreaterThan(1)
    run(eye, picture, 4, { ...standing, shows: jars }, phone)
    expect(seen(picture, jars, phone).x).toBeLessThan(0.9)
    expect(seen(picture, face, phone).x).toBeGreaterThan(-0.75)
    run(eye, picture, 6, standing, phone)
    expect(picture.target.x).toBeCloseTo(before.x, 3)
    expect(picture.target.y).toBeCloseTo(before.y, 3)
    expect(picture.target.z).toBeCloseTo(before.z, 3)
  })

  it('has all of a wide thing in the picture, with the avatar beside it', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    const sign = { x: 0.45, y: 1.7, z: -1.2, size: [1.2, 0.7, 0.1] as const }
    run(eye, picture, 6, { ...standing, shows: sign }, phone)
    const [left, right] = [-0.6, 0.6].map((off) => seen(picture, { ...sign, x: sign.x + off }, phone).x)
    expect(right).toBeLessThan(1)
    expect(left).toBeGreaterThan(-1)
    expect(seen(picture, { ...face, x: -0.25 }, phone).x).toBeGreaterThan(-1)
  })

  it('turns further where the chat stands over that side of the picture', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    const thing = { x: 1, y: 1.4, z: -0.5 }
    run(eye, picture, 6, { ...standing, shows: thing }, { ...lens, right: 0.34 })
    expect(seen(picture, thing, lens).x).toBeLessThan(0.34)
  })

  it('keeps the face below a chat that hangs from the top of a phone', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    const under = { ...phone, top: 0.3 }
    run(eye, picture, 6, standing, under)
    expect(seen(picture, { ...face, y: 1.6 * 1.12 }, under).y).toBeLessThan(0.32)
  })

  it.each([
    ['a computer', lens, 0.88],
    ['a phone', phone, 0.72]
  ])('looks up to a sign above the avatar on %s', (_, through, top) => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 4, standing, through)
    const sign = { x: 0, y: 2.8, z: -1.3 }
    expect(seen(picture, sign, through).y).toBeGreaterThan(top)
    run(eye, picture, 4, { ...standing, shows: sign }, through)
    expect(seen(picture, sign, through).y).toBeLessThan(top)
    expect(seen(picture, face, through).y).toBeGreaterThan(-0.3)
  })

  it('keeps the avatar in the picture when what it shows is on the far side of the room', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 6, { ...standing, shows: { x: 5, y: 1, z: 1 } }, phone)
    expect(seen(picture, { ...face, x: -0.25 }, phone).x).toBeGreaterThan(-1)
  })

  it('leaves a visitor who takes hold of the view where they are, with the avatar in the middle again', () => {
    const [shows, plain] = [view(), view()]
    const eyes = [new Onlooker(), new Onlooker()]
    const thing = { ...standing, shows: { x: 3, y: 2.6, z: 0 } }
    hear(eyes[0], shows, go)
    hear(eyes[1], plain, go)
    run(eyes[0], shows, 1, thing)
    run(eyes[1], plain, 1)
    expect(shows.target.x - plain.target.x).toBeGreaterThan(0.3)
    eyes[0].grasp()
    const held = structuredClone(shows.camera)
    run(eyes[0], shows, 3, thing)
    expect(shows.camera).toEqual(held)
    expect(shows.target.x).toBeCloseTo(plain.target.x, 2)
  })

  it('takes what it was turned aside for as no part of the visitor’s own view', () => {
    const picture = view()
    const eye = new Onlooker()
    run(eye, picture, 0.1)
    hear(eye, picture, go)
    run(eye, picture, 1, { ...standing, busy: true, shows: { x: 3, y: 2.6, z: 0 } })
    // A drag, and before the view has turned back the next order.
    eye.grasp()
    hear(eye, picture, { do: 'perform', move: 'dance' })
    run(eye, picture, 1, { ...standing, busy: true })
    run(eye, picture, 8)
    expect(eye.managing).toBe(false)
    expect(picture.target.x).toBeCloseTo(view().target.x, 2)
  })

  it('leaves room for the bar over the top of a phone’s picture', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 4, standing, phone)
    expect(seen(picture, { ...face, y: 1.6 * 1.12 }, phone).y).toBeLessThan(0.73)
    // The feet are clear of the buttons at the foot of it.
    expect(seen(picture, { ...face, y: 0 }, phone).y).toBeGreaterThan(-0.5)
  })

  it('looks at a voice without a body, and not at the floor under it', () => {
    const picture = view()
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 4, { ...standing, floats: true })
    expect(picture.target.y).toBeCloseTo(1.6, 2)
  })

  it('jumps where motion is to be reduced', () => {
    const picture = view()
    picture.camera.z = 0.73
    const eye = new Onlooker()
    hear(eye, picture, go)
    eye.update(1 / 60, standing, picture.camera, picture.target, { ...lens, jump: true })
    expect(from(picture, standing)).toBeCloseTo(2.9, 6)
  })

  it('gives way to the visitor’s hand', () => {
    const picture = view()
    picture.camera.z = 0.73
    const eye = new Onlooker()
    hear(eye, picture, go)
    eye.grasp()
    run(eye, picture, 1)
    expect(picture.camera.z).toBe(0.73)
    expect(picture.target.y).toBe(1.4)
  })

  it('keeps the avatar in the picture when two fingers push the view along', () => {
    const picture = view()
    const eye = new Onlooker()
    const push = (x: number, y: number) => {
      for (const place of [picture.camera, picture.target]) [place.x, place.y] = [place.x + x, place.y + y]
      run(eye, picture, 0.1)
    }
    // Where the head is in the picture, counted from its middle: 1 is an edge.
    const seen = () => {
      const { camera, target } = picture
      const away = Math.hypot(camera.x - target.x, camera.y - target.y, camera.z - target.z)
      return [(standing.x - target.x) / away / lens.wide, (standing.head - target.y) / away / half]
    }
    push(0.5, 0.2)
    expect(picture.target.x).toBeCloseTo(0.26)
    expect(picture.target.y).toBeCloseTo(1.6)
    for (let i = 0; i < 9; i++) push(0.5, 0.3)
    expect(seen()[0]).toBeCloseTo(-1)
    expect(seen()[1]).toBeCloseTo(-0.8)
    // The way from which it is seen stays as it was.
    expect(picture.camera.x - picture.target.x).toBeCloseTo(0.24)
    expect(picture.camera.y - picture.target.y).toBeCloseTo(0.2)
  })

  describe('over a floor that it has to stay over', () => {
    // It ends a step behind the avatar, and goes on for a long way before it.
    const edge = 0.7
    const floor = (from: Point, way: Point) => (way.z < 0 ? (from.z + edge) / (-way.z / Math.hypot(way.x, way.z)) : 9)
    const indoors = { ...lens, floor }
    /** The visitor turns the view round the avatar, as a drag does. */
    const turn = ({ camera, target }: View, angle: number) => {
      const off = Math.hypot(camera.x - target.x, camera.z - target.z)
      camera.x = target.x + Math.sin(angle) * off
      camera.z = target.z + Math.cos(angle) * off
    }

    it('comes in to the face behind the avatar, and goes back out', () => {
      const eye = new Onlooker()
      const picture = { camera: { x: 0, y: 1.5, z: 3 }, target: { x: 0, y: 1, z: 0 } }
      const before = structuredClone(picture)
      run(eye, picture, 1, standing, indoors)
      expect(picture).toEqual(before)

      turn(picture, Math.PI)
      run(eye, picture, 1, standing, indoors)
      expect(picture.camera.z).toBeCloseTo(-edge)
      expect(picture.target.y).toBeCloseTo(standing.head)
      expect(picture.camera.y).toBeGreaterThan(standing.head)
      expect(eye.held?.near).toBeLessThan(1)

      turn(picture, 0)
      run(eye, picture, 1, standing, indoors)
      expect(picture.camera.z).toBeCloseTo(3)
      expect(picture.target.y).toBeCloseTo(1)
    })

    it('sets off from there without a jump when there is something to watch', () => {
      const eye = new Onlooker()
      const picture = { camera: { x: 0, y: 1.5, z: 3 }, target: { x: 0, y: 1, z: 0 } }
      run(eye, picture, 1, standing, indoors)
      turn(picture, Math.PI)
      run(eye, picture, 1, standing, indoors)
      const { camera, target } = structuredClone(picture)
      hear(eye, picture, go)
      run(eye, picture, 1 / 60, { ...standing, active: true }, indoors)
      expect(Math.abs(picture.camera.y - camera.y)).toBeLessThan(0.02)
      expect(Math.abs(picture.target.y - target.y)).toBeLessThan(0.02)
      expect(eye.held).toBeUndefined()
    })

    it('keeps a fitted conversation steady over a low exhibit between the actors', () => {
      const eye = new Onlooker()
      const picture = { camera: { x: 0, y: 2.26, z: 3.65 }, target: { x: 0, y: .76, z: 0 } }
      const pair = { ...indoors, track: true, pairHeight: 2.26 }
      for (let i = 0; i < 8; i++) {
        run(eye, picture, 0.25, standing, { ...pair, over: i % 2 ? 2 : 0.15 })
        expect(picture.camera.z).toBeCloseTo(3.65)
      }
      turn(picture, Math.PI)
      run(eye, picture, 1, standing, pair)
      expect(picture.camera.z).toBeCloseTo(-edge)
    })

    it('stays under the ceiling when the visitor raises the view and then goes back', () => {
      const eye = new Onlooker()
      const picture = { camera: { x: 0, y: 2.2, z: 1.2 }, target: { x: 0, y: 1, z: 0 } }
      const low = { ...indoors, over: 1.5 }
      run(eye, picture, 1, standing, low)
      expect(picture.camera.y).toBeCloseTo(2.2)
      picture.camera = { x: 0, y: 5, z: 4 }
      run(eye, picture, 1, standing, low)
      expect(picture.camera.y).toBeCloseTo(2.5)
      expect(eye.held?.far).toBeCloseTo(1.5 * Math.SQRT2)
    })

    it('does not look past the end of it when the view is pushed along', () => {
      const eye = new Onlooker()
      const picture = { camera: { x: 0, y: 1.5, z: 3 }, target: { x: 0, y: 1, z: 0 } }
      run(eye, picture, 1, standing, indoors)
      picture.camera.z -= 2
      picture.target.z -= 2
      run(eye, picture, 1, standing, indoors)
      expect(picture.target.z).toBeCloseTo(-edge)
    })
  })

  it('takes up where it is after a minute in another tab', () => {
    const picture = view()
    picture.camera.z = 0.73
    const eye = new Onlooker()
    hear(eye, picture, go)
    run(eye, picture, 0.3)
    eye.update(60, standing, picture.camera, picture.target, lens)
    run(eye, picture, 4)
    expect(from(picture, standing)).toBeCloseTo(2.9, 1)
  })
})

describe('a view that goes with the avatar', () => {
  const start: Anchor = { x: 0, y: 0, z: 0, yaw: 0, size: 1 }
  it('is the very same while nothing has moved', () => {
    expect(carry([0.123, 1.638, 0.5], start, { ...start })).toEqual([0.123, 1.638, 0.5])
  })

  it('is in front of it wherever it stands, and comes back the same', () => {
    // Facing the avatar's left, which is +X at yaw 0, from a metre away.
    const there: Anchor = { x: 2, y: -0.4, z: -3, yaw: Math.PI / 2, size: 1 }
    const moved = carry([0, 1.6, 1], start, there)
    ;[3, 1.2, -3].forEach((value, i) => expect(moved[i]).toBeCloseTo(value))
    carry(moved, there, start).forEach((value, i) => expect(value).toBeCloseTo([0, 1.6, 1][i]))
  })

  it('stands further off for a bigger avatar', () => {
    carry([0, 1.6, 1], start, { ...start, size: 1.5 }).forEach((value, i) =>
      expect(value).toBeCloseTo([0, 2.4, 1.5][i])
    )
  })
})

describe('where the eyes go', () => {
  const eye = { x: 0, y: 1.6, z: 0 }
  it('is straight ahead for a visitor in front at eye height', () => {
    expect(lookAngles(eye, 0, { x: 0, y: 1.6, z: 2 })).toEqual({ yaw: 0, pitch: 0, distance: 2 })
  })
  it('is to the left and up for something there', () => {
    const { yaw, pitch } = lookAngles(eye, 0, { x: 1, y: 2.6, z: 1 })
    expect(yaw).toBeCloseTo(Math.PI / 4)
    expect(pitch).toBeGreaterThan(0.5)
  })
  it('counts from the way the body faces, the short way round', () => {
    expect(lookAngles(eye, Math.PI, { x: 0, y: 1.6, z: -2 }).yaw).toBeCloseTo(0)
    expect(lookAngles(eye, 3, { x: Math.sin(-3), y: 1.6, z: Math.cos(-3) }).yaw).toBeCloseTo(0.283, 2)
  })
})

describe('telling a click from a drag', () => {
  it('counts the pixels a mouse or a finger has moved', () => {
    expect(wasDrag({ delta: 2 })).toBe(false)
    expect(wasDrag({ delta: 40 })).toBe(true)
  })
  it("takes a headset's ray, which has no pixels and throws when it is asked, as a click", () => {
    const ray = {
      get delta(): number {
        throw new Error('not supported')
      }
    }
    expect(wasDrag(ray)).toBe(false)
  })
})

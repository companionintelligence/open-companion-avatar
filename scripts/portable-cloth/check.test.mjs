import { expect, it } from 'vitest'
import { verifyBind } from './check.mjs'

// A one-metre hip is bound before Workshop applies height to the armature.
// Scaling both the joint basis and its translation must leave no offset.
function hip(height, scale) {
  const world = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 0, scale, 0, 1]
  const inverse = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1]
  const model = {
    document: { scenes: [{ extras: { avatarWorkshop: { height } } }] },
    skins: [{ joints: [0], inverse }]
  }
  return { model, world }
}

it.each([[20, 1.03], [-40, 0.94], [0, 1]])('keeps Workshop height %i in the skin palette', (height, scale) => {
  const { model, world } = hip(height, scale)
  verifyBind(model, world)
  world[13] += 0.001
  expect(() => verifyBind(model, world)).toThrow(/Bind pose/)
})

it('rejects lost height, nonuniform scale and unrequested changes to ordinary rigs', () => {
  const { model, world } = hip(20, 1)
  expect(() => verifyBind(model, world)).toThrow(/Bind pose/)
  world[0] = 1.03
  expect(() => verifyBind(model, world)).toThrow(/Bind pose/)
  model.document.scenes[0].extras = {}
  expect(() => verifyBind(model, world)).toThrow(/Bind pose/)
})

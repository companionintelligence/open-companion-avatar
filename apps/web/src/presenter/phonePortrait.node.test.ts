import { setImmediate as settle } from 'node:timers/promises'
import { expect, test } from 'vitest'
import { PhonePortrait } from './phonePortrait'

function fixture() {
  const drawn: number[] = []
  const open = new Set<number>()
  const portrait = new PhonePortrait(
    async (jpeg) => {
      const index = typeof jpeg === 'string' ? Number(jpeg) : jpeg[0]
      open.add(index)
      return { width: 384, height: 384, index, close: () => open.delete(index) }
    },
    (image) => drawn.push((image as ImageBitmap & { index: number }).index)
  )
  return { portrait, drawn, open }
}

test('a confirmed FlashHead opening holds frame zero until the headset plays sample zero', async () => {
  const { portrait, drawn, open } = fixture()
  // 230 ms waiting for confirmation, 25 ms to start audio and 200 ms
  // of device latency at 25 fps, plus the two FlashHead lookahead frames.
  for (let index = 0; index < 14; index++) {
    const header = JSON.stringify({ id: 'turn', sample: 960 * index, source: 'flash' })
    const bytes = new TextEncoder().encode(header + '\n' + String.fromCharCode(index))
    portrait.binary(bytes.buffer, 'turn', 0.2)
  }
  await settle()
  portrait.paint(-1, 0)
  expect(drawn).toEqual([])
  portrait.paint(0, 0)
  expect(drawn).toEqual([0])
  for (let index = 1; index < 14; index++) portrait.paint(index * 960, 0)
  expect(drawn).toEqual(Array.from({ length: 14 }, (_, index) => index))
  expect(open.size).toBe(0)
})

test('Pocket preserves a full preview at maximum device delay and shrinks after a stall', async () => {
  const { portrait, open, drawn } = fixture()
  // Eight buffered preview frames plus up to 19 captures in the next
  // 525 ms, spaced at least 28 ms apart by PortraitClock.
  for (let i = 0; i < 27; i++) portrait.push(String(i), i * 672, 0.5)
  await settle()
  portrait.paint(0, 0)
  expect(drawn).toEqual([0])
  for (let i = 27; i < 90; i++) portrait.push(String(i), i * 672, 0.5)
  await settle()
  expect(open.size).toBeLessThanOrEqual(28)
  portrait.push('90', 90 * 672, 0)
  await settle()
  expect(open.size).toBe(12)
  portrait.paint(90 * 672, 89 * 672)
  expect(drawn).toEqual([0, 90])
  expect(open.size).toBe(0)
})

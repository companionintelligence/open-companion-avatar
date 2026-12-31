import { it } from 'vitest'
import { syncStrands } from './sync-strands.mjs'

it('embeds the creator strand solver verbatim after type removal', async () => {
  await syncStrands(true)
})

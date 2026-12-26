import type { IUniform } from 'three'
import { director } from '../../../../../services/stage'
import { ageOf, settled } from '../../levels'

/** What a level cannot say: whether a thing is on its way up or down. Grains that fly need it, and smoke that ends. */
export interface Switch {
  id: string
  /** 1 while the thing is in use. */
  on: IUniform<number>
  /** Seconds since that changed. */
  since: IUniform<number>
  /** 1 where nothing shall move, or the change is long past: then only the level counts. */
  calm: IUniform<number>
  /** It has changed in this frame. */
  turned: boolean
}

export const switchOf = (id: string): Switch => ({
  id,
  on: { value: 0 },
  since: ageOf(id),
  calm: { value: 1 },
  turned: false
})

export function readSwitch(one: Switch): void {
  const on = director.using.includes(one.id) ? 1 : 0
  one.turned = on !== one.on.value
  one.on.value = on
  one.calm.value = one.since.value >= settled ? 1 : 0
}

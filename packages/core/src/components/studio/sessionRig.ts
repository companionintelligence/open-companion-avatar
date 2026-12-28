import type { Face } from './design'

// A settings preview can be cancelled. Retain the applied file until another
// model is committed and allow one other file to be auditioned at a time.
const rigs = new Map<string, { file: File; face: Face }>()
let applied: string | undefined
export const isLocalRig = (source: string) => source.startsWith('local-rig:')
export const localRig = (source: string) => rigs.get(source)

export function rememberRig(file: File, face: Face) {
  for (const id of rigs.keys()) discardPreview(id)
  const id =
    'local-rig:' +
    Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')
  rigs.set(id, { file, face })
  return id
}

export function discardPreview(source: string) {
  if (source !== applied) rigs.delete(source)
}

export function commitRigSelection(source: string) {
  applied = rigs.has(source) ? source : undefined
  for (const id of rigs.keys()) discardPreview(id)
}

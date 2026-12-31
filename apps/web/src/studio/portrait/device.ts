import { claimFiles, restoreAtLaunch, validateSelection } from './read'
export { directPortrait, forgetPortrait, hasPortrait, pinPortrait, portraitLink, restoreAtLaunch, validateSelection } from './read'

async function restore() {
  // The storage module can start before React. Use the same parser and
  // limits even though this particular pack lives on the device.
  performance.mark?.('studio:portrait-restore')
  const [files, { loadPack }] = await Promise.all([claimFiles(), import('./pack')])
  validateSelection(files)
  performance.mark?.('studio:portrait-files')
  const pack = await loadPack(files, 'light')
  performance.mark?.('studio:portrait-decoded')
  if (!pack.prepared) {
    pack.dispose()
    throw Error('The saved portrait is no longer compatible.')
  }
  return pack
}

// Start once per document. StrictMode replays effects, so only a mounted
// consumer may claim an import. Discard abandoned results after startup.
let pending = restoreAtLaunch ? restore().catch(() => null) : undefined
if (pending) {
  // A visit that never reaches Studio must not retain a decoded private mesh.
  window.addEventListener('pagehide', () => {
    void takePortrait()?.then(pack => pack?.dispose())
  }, { once: true })
}

export function awaitingPortrait() {
  return !!pending
}

export function takePortrait() {
  const pack = pending
  pending = undefined
  return pack
}

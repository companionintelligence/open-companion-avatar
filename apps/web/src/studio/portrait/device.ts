// A single, user-pinned Mobile / XR pack. Keep the files out of guide exports,
// URL parameters, localStorage and service-worker caches. Only the marker is
// synchronous so the app can start opening IndexedDB before React mounts.
import { wasOnboarded } from '../../lib/onboardingFlag'

const store = 'portraits'
const key = 'june'
const marker = 'ci.studio.portrait.pinned.v1'
export const portraitLink = '?studio=1&portrait=1'

export function hasPortrait(): boolean {
  try {
    return localStorage.getItem(marker) === '1'
  } catch {
    return false
  }
}

export function directPortrait(search: string) {
  const params = new URLSearchParams(search)
  return params.get('studio') === '1' && params.get('portrait') === '1' &&
    [...params.keys()].every(k => k === 'studio' || k === 'portrait' || k === 'qa')
}

function transact<T>(mode: IDBTransactionMode, run: (slot: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    let blocked = false
    const request = indexedDB.open('ci.studio.local', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store)
    request.onblocked = () => {
      blocked = true
      reject(Error('Close other Studio tabs and try again.'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        if (blocked) return
        const tx = db.transaction(store, mode)
        const action = run(tx.objectStore(store))
        tx.oncomplete = () => resolve(action.result)
        tx.onabort = () => reject(tx.error || Error('Local storage unavailable.'))
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

export function validateSelection(files: unknown): asserts files is File[] {
  if (!Array.isArray(files) || !files.length || files.length > 4 ||
    files.some(f => !(f instanceof File) || f.size === 0) ||
    files.reduce((bytes, file) => bytes + file.size, 0) > 24 * 1024 * 1024) {
    throw Error('Use a prepared XR pack up to 24 MiB.')
  }
}

export async function pinPortrait(files: File[]) {
  validateSelection(files)
  // Only explicitly chosen, validated pack members get here. Materialize bytes
  // so later changes to a user-selected path cannot replace the stored face.
  const copy = await Promise.all(files.map(async f => new File([await f.arrayBuffer()], f.name, {type: f.type})))
  const prior = hasPortrait()
  localStorage.setItem(marker, '1')
  try {
    await transact('readwrite', slot => slot.put(copy, key))
  } catch (err) {
    if (!prior) localStorage.removeItem(marker)
    throw err
  }
}

export async function forgetPortrait() {
  await transact('readwrite', slot => slot.delete(key))
  localStorage.removeItem(marker)
}

async function restore() {
  // Start the decoder and IDB requests in parallel. Use the normal parser and
  // limits even though this particular pack lives on the device.
  performance.mark?.('studio:portrait-restore')
  const [files, { loadPack }] = await Promise.all([
    transact<unknown>('readonly', slot => slot.get(key)),
    import('./pack')
  ])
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

export const restoreAtLaunch = typeof window !== 'undefined' && window.self === window.top &&
  ['/', '/index.html'].includes(window.location?.pathname) &&
  directPortrait(window.location.search) && wasOnboarded() && hasPortrait()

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

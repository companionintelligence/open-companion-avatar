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

export const restoreAtLaunch = typeof window !== 'undefined' && window.self === window.top &&
  ['/', '/index.html'].includes(window.location?.pathname) &&
  directPortrait(window.location.search) && wasOnboarded() && hasPortrait()

// The guarded HTML request and the application share this module instance.
// Leave no file references on window. No parser or rendering dependencies
// belong in this chunk. A failed early read uses the normal recovery UI.
let read = restoreAtLaunch
  ? transact<unknown>('readonly', slot => slot.get(key)).catch(() => null)
  : undefined
if (read) {
  performance.mark?.('studio:portrait-read')
  window.addEventListener('pagehide', () => { read = undefined }, { once: true })
}

export function claimFiles() {
  const files = read
  read = undefined
  return files
}

// A single, user-pinned Mobile / XR pack. Keep the files out of guide exports,
// URL parameters, localStorage and service-worker caches. Only the marker is
// synchronous so the app can start opening IndexedDB before React mounts.
import { wasOnboarded } from '../../lib/onboardingFlag'

const database = 'ci.studio.local'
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

function transact<T>(mode: IDBTransactionMode, run: (slot: IDBObjectStore) => IDBRequest<T>, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    let blocked = false
    const request = indexedDB.open(database, 1)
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
        // An IndexedDB open cannot be cancelled. Close a late connection
        // without issuing requests if the launch was abandoned.
        if (signal?.aborted) return reject(signal.reason)
        const tx = db.transaction(store, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
        let action: IDBRequest<T>
        try {
          action = run(tx.objectStore(store))
        } catch (error) {
          // A later request may throw synchronously after an earlier write was queued.
          tx.abort()
          throw error
        }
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
    // WebView may acknowledge localStorage several seconds before it reaches
    // disk. Record the explicit permission alongside the selected files.
    await transact('readwrite', slot => {
      slot.put(true, marker)
      return slot.put(copy, key)
    })
  } catch (err) {
    if (!prior) localStorage.removeItem(marker)
    throw err
  }
}

export async function forgetPortrait() {
  await transact('readwrite', slot => {
    slot.delete(marker)
    return slot.delete(key)
  })
  clearHint()
}

function clearHint() {
  // Deletion already committed. A stale fast-path hint cannot restore a file.
  try { localStorage.removeItem(marker) } catch { /* storage was disabled */ }
}

function onboardedProfile() {
  return typeof window !== 'undefined' && window.self === window.top &&
    ['/', '/index.html'].includes(window.location?.pathname) && wasOnboarded()
}

function eligible() {
  return onboardedProfile() && directPortrait(window.location.search)
}

// Never hold the page or the picker open indefinitely for a stalled database.
// Only reads can be abandoned. A user-initiated write still waits for commit.
function boundedRead<T>(ms: number, run: (signal: AbortSignal) => Promise<T>) {
  return new Promise<T | null>(resolve => {
    const controller = new AbortController()
    const { signal } = controller
    const cancel = () => finish(null)
    const timer = setTimeout(cancel, ms)
    window.addEventListener('pagehide', cancel, { once: true, signal })
    function finish(value: T | null) {
      clearTimeout(timer)
      controller.abort()
      resolve(value)
    }
    run(signal).then(finish, cancel)
  })
}

export let restoreAtLaunch = eligible() && hasPortrait()

// The guarded HTML request and the application share this module instance.
// Leave no file references on window. No parser or rendering dependencies
// belong in this chunk. A failed early read uses the normal recovery UI.
function startRead() {
  performance.mark?.('studio:portrait-read')
  window.addEventListener('pagehide', () => { read = undefined }, { once: true })
  return boundedRead(5000, async signal => {
    const files = await transact<unknown>('readonly', slot => slot.get(key), signal)
    if (!signal.aborted && files === undefined) clearHint()
    return files
  })
}
let read = restoreAtLaunch ? startRead() : undefined

// Foundry also needs to offer Forget after the hint was lost. This query
// checks only the permission and never loads or attaches a user's files.
export function storedPermission() {
  return boundedRead(500, async signal => {
    if (!onboardedProfile() || localStorage.getItem(marker) !== null) return false
    const databases = await indexedDB.databases()
    if (signal.aborted || !databases.some(db => db.name === database)) return false
    return await transact<unknown>('readonly', slot => slot.get(marker), signal) === true
  })
}

async function recoverShortcut() {
  if (!await storedPermission() || !eligible() || localStorage.getItem(marker) !== null) return
  localStorage.setItem(marker, '1')
  restoreAtLaunch = true
  read = startRead()
}
export const recoveringShortcut = !restoreAtLaunch && eligible()
  ? recoverShortcut().catch(() => undefined)
  : undefined

export function claimFiles() {
  const files = read
  read = undefined
  return files
}

/** Where downloaded files stay on this device, under their SHA-256. */
export interface FileStore {
  get(sha: string): Promise<ArrayBuffer | undefined>
  has(sha: string): Promise<boolean>
  put(sha: string, bytes: ArrayBuffer): Promise<void>
  /** Lets go of every file that is not in this list, such as those of an earlier version. */
  keep(shas: string[]): Promise<void>
}

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Without storage, as in a private window, files are fetched again each time. */
export function fileStore(name = 'ci-avatar-downloads'): FileStore {
  let opening: Promise<IDBDatabase> | undefined
  const open = () =>
    (opening ??= (async () => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('files')
      return settle(request)
    })().catch((error) => {
      opening = undefined
      throw error
    }))
  const files = async (mode: IDBTransactionMode) => (await open()).transaction('files', mode).objectStore('files')
  return {
    get: async (sha) => {
      try {
        return (await settle((await files('readonly')).get(sha))) as ArrayBuffer | undefined
      } catch {
        return undefined
      }
    },
    has: async (sha) => {
      try {
        return (await settle((await files('readonly')).count(sha))) > 0
      } catch {
        return false
      }
    },
    put: async (sha, bytes) => {
      const store = await files('readwrite')
      // A full disk fails the transaction, after the request itself went through.
      const written = new Promise<void>((resolve, reject) => {
        store.transaction.oncomplete = () => resolve()
        store.transaction.onabort = store.transaction.onerror = () => reject(store.transaction.error)
      })
      store.put(bytes, sha)
      await written
    },
    keep: async (shas) => {
      try {
        const wanted = new Set(shas)
        const store = await files('readwrite')
        for (const key of await settle(store.getAllKeys())) if (!wanted.has(String(key))) store.delete(key)
      } catch {
        // Nothing was kept.
      }
    }
  }
}

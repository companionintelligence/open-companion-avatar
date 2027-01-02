/**
 * Files the phone apps fetch on first use instead of carrying them.
 *
 * apps/mobile/scripts/trim-phone.mjs leaves the large models out of a phone build and lists them in index.html, with the
 * SHA-256 each must have. A request for one of them is answered from this device, or else from the website, which keeps
 * every file under the same address (scripts/phone-files.test.mjs). Only data is fetched: programs stay in the app.
 *
 * Every other build has no list, and then nothing here runs.
 */
import { createSimpleStore, type SimpleStore } from '@hexafield/simple-store'

import { fileStore, type FileStore } from './fileStore'

export const MANIFEST_ID = 'phone-downloads'

export interface Group {
  /** What is being downloaded, as the notice says it. */
  label: string
  /** All of its files are needed together, so the question is about their total. */
  together?: boolean
  /** It is asked for again and again without anybody's doing, so "Not now" holds for a minute. */
  recurring?: boolean
}

export interface Manifest {
  origin: string
  groups: Record<string, Group>
  /** Path in the app → [SHA-256 in base64, bytes, group]. */
  files: Record<string, [sha: string, bytes: number, group: string]>
}

export interface DownloadState {
  /** What is on its way. */
  active: { path: string; label: string; loaded: number; total: number }[]
  /** Whether to start a large download. */
  question?: { label: string; bytes: number }
  /** A download that stopped. It waits for an answer. */
  trouble?: { label: string; offline: boolean }
}

export const Downloads: SimpleStore<DownloadState> = createSimpleStore<DownloadState>({ active: [] })

/** More than this is not fetched over what may be mobile data without asking. */
export const ASK_ABOVE = 20_000_000
const QUIET_FOR = 30_000
const PAUSES = [500, 2000]

const set = (change: Partial<DownloadState>) => Downloads.set((now) => ({ ...now, ...change }))

/** One person answers one question at a time, in the order they came. */
function desk(show: (now: boolean) => void) {
  let answer: ((yes: boolean) => void) | undefined
  return {
    ask: () =>
      new Promise<boolean>((resolve) => {
        answer = resolve
        show(true)
      }),
    answer(yes: boolean) {
      const settle = answer
      answer = undefined
      show(false)
      settle?.(yes)
    }
  }
}

let asked = { label: '', bytes: 0 }
let stopped = { label: '', offline: false }
const consent = desk((now) => set({ question: now ? asked : undefined }))
const retry = desk((now) => set({ trouble: now ? stopped : undefined }))
export const answerDownload = consent.answer
export const retryDownload = retry.answer

let line: Promise<unknown> = Promise.resolve()
const inTurn = <T>(next: () => Promise<T>): Promise<T> => {
  const turn = line.then(next)
  line = turn.catch(() => {})
  return turn
}

/** Only a phone that says it is on Wi-Fi is taken at its word. iPhones do not say. */
function onWifi(): boolean {
  const { connection } = navigator as Navigator & { connection?: { type?: string } }
  return connection?.type === 'wifi' || connection?.type === 'ethernet'
}

async function digest(bytes: ArrayBuffer): Promise<string> {
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))))
}

const types: Record<string, string> = { glb: 'model/gltf-binary', json: 'application/json' }

export function createDownloads(manifest: Manifest, request: typeof fetch, files: FileStore) {
  const running = new Map<string, Promise<ArrayBuffer>>()
  const allowed = new Map<string, Promise<boolean>>()
  const stuck = new Map<string, Promise<boolean>>()
  void files.keep(Object.values(manifest.files).map(([sha]) => sha))

  async function receive(path: string, progress: (loaded: number) => void): Promise<ArrayBuffer> {
    const [sha, bytes] = manifest.files[path]
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(timer)
      timer = setTimeout(() => controller.abort(), QUIET_FOR)
    }
    alive()
    try {
      const response = await request(manifest.origin + path, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        // It is kept below, and once is enough.
        cache: 'no-store',
        signal: controller.signal
      })
      if (!response.ok || !response.body) throw new Error('No file at ' + path)
      const whole = new Uint8Array(bytes)
      let loaded = 0
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (loaded + value.length > bytes) {
          controller.abort()
          throw new Error('Too long: ' + path)
        }
        whole.set(value, loaded)
        loaded += value.length
        alive()
        progress(loaded)
      }
      if (loaded !== bytes || (await digest(whole.buffer)) !== sha) throw new Error('Not the file of this version: ' + path)
      return whole.buffer
    } finally {
      clearTimeout(timer)
    }
  }

  async function mayStart(path: string): Promise<boolean> {
    const [, bytes, name] = manifest.files[path]
    const group = manifest.groups[name]
    const parts = group.together ? Object.values(manifest.files).filter((file) => file[2] === name) : [manifest.files[path]]
    const key = group.together ? name : path
    let answer = allowed.get(key)
    if (!answer) {
      answer = (async () => {
        const here = await Promise.all(parts.map(([sha]) => files.has(sha)))
        const missing = group.together ? parts.reduce((sum, part, i) => sum + (here[i] ? 0 : part[1]), 0) : bytes
        if (missing <= ASK_ABOVE || onWifi()) return true
        return inTurn(() => {
          asked = { label: group.label, bytes: missing }
          return consent.ask()
        })
      })()
      allowed.set(key, answer)
      const forget = () => allowed.delete(key)
      void answer.then((yes) => yes || (group.recurring ? setTimeout(forget, 60_000) : forget()))
    }
    return answer
  }

  async function bring(path: string): Promise<ArrayBuffer> {
    const [sha, total, name] = manifest.files[path]
    const { label } = manifest.groups[name]
    const kept = await files.get(sha)
    if (kept?.byteLength === total) return kept
    if (!(await mayStart(path))) throw new Error('Not downloaded: ' + path)
    const report = (loaded?: number) =>
      Downloads.set((now) => {
        const others = now.active.filter((item) => item.path !== path)
        return { ...now, active: loaded === undefined ? others : [...others, { path, label, loaded, total }] }
      })
    for (let attempt = 0; ; attempt++) {
      report(0)
      try {
        const bytes = await receive(path, report)
        // A full phone still gets to see it this once.
        await files.put(sha, bytes).catch(() => {})
        report()
        return bytes
      } catch (error) {
        report()
        const offline = navigator.onLine === false
        if (!offline && attempt < PAUSES.length) {
          await new Promise((resolve) => setTimeout(resolve, PAUSES[attempt]))
          continue
        }
        // The parts of one model fail together, and are one question.
        let answer = stuck.get(name)
        if (!answer) {
          answer = inTurn(() => {
            stopped = { label, offline: navigator.onLine === false }
            return retry.ask()
          }).finally(() => stuck.delete(name))
          stuck.set(name, answer)
        }
        if (!(await answer)) throw error
        attempt = -1
      }
    }
  }

  /** The file, or undefined when it is one the app carries itself. */
  function read(path: string): Promise<ArrayBuffer> | undefined {
    if (!Object.hasOwn(manifest.files, path)) return undefined
    let file = running.get(path)
    if (!file) {
      file = bring(path).finally(() => running.delete(path))
      running.set(path, file)
    }
    return file
  }

  const respond: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const address = new URL(url, location.href)
    const path = address.pathname
    const ours = address.host === location.host && address.protocol === location.protocol && method === 'GET'
    const file = ours ? read(path) : undefined
    if (!file) return request(input, init)
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    signal?.throwIfAborted()
    const bytes = await (signal
      ? Promise.race([
          file,
          new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
        ])
      : file)
    return new Response(bytes, {
      headers: {
        'Content-Type': types[path.slice(path.lastIndexOf('.') + 1)] ?? 'application/octet-stream',
        'Content-Length': String(bytes.byteLength)
      }
    })
  }

  return { read, fetch: respond, origin: manifest.origin }
}

let installed: ReturnType<typeof createDownloads> | undefined

/** Answers the page's own requests for files this build left out. It has to run before anything is requested. */
export function installDownloads(): void {
  if (installed || typeof document === 'undefined') return
  const list = document.getElementById(MANIFEST_ID)?.textContent
  if (!list) return
  installed = createDownloads(JSON.parse(list) as Manifest, window.fetch.bind(window), fileStore())
  window.fetch = installed.fetch
}

/** Whether this build leaves files out. */
export const hasDownloads = (): boolean => !!installed

/** The website of a build that leaves files out. */
export const downloadOrigin = (): string | undefined => installed?.origin

/**
 * Files for a worker, which has neither the list nor anywhere to ask. Undefined when the app carries them, and then the
 * worker reads them itself.
 */
export function forWorker(paths: string[]): Promise<ArrayBuffer[]> | undefined {
  const files = paths.map((path) => installed?.read(path))
  if (files.some((file) => !file)) return undefined
  return Promise.all(files as Promise<ArrayBuffer>[])
}

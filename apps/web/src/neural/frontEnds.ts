import { CATALOG, detectBrowser, findBuild, suggest, type Fit } from '@ci-avatar/neural'
import { openHosted, type Head, type HostStatus, type Renderer } from './hosted'
import { picture } from './camera'
import { pocketSDK, type Face } from './pocket'
import { voicesByHead, type Speech } from './voice'

export interface Portrait {
  id: string
  name: string
  /** A build in the catalog of @ci-avatar/neural. */
  build: string
  /** The Gaussian head the page draws for it. Alone, or whenever its own picture is missing. */
  head?: Head
}

export interface OpenOptions {
  portrait: Portrait
  renderer?(state: Renderer): void
  photo?: HTMLCanvasElement
  signal: AbortSignal
  status(text: string): void
  animate(speech: Speech | null): void
}

/** What a neural front end provides. The window knows nothing else about it. */
export interface FrontEnd {
  label: string
  /** Where speech and pictures are made. The window shows it beside the shield. */
  where: 'On device' | 'Your render host'
  /** Loads a portrait into an element that is not on the page yet. Leave it out to draw only `head`. */
  open?(element: HTMLElement, options: OpenOptions): Promise<Face>
  /** Shown when `open` fails for a reason the front end didn't explain. */
  problem?: string
}

const percent = (n: number) => Math.min(100, Math.round(n * 100)) + '%'

const hosted: Omit<FrontEnd, 'label'> = {
  where: 'Your render host',
  open: (element, { portrait, signal, status, animate, renderer }) =>
    openHosted(element, { build: portrait.build, head: portrait.head!, status, animate, renderer }, signal),
  problem: 'The render host couldn’t show this portrait. Its terminal says why.'
}

const pocket: FrontEnd = {
  label: 'Pocket Avatar',
  where: 'On device',
  async open(element, { photo, signal, status }) {
    const sdk = await pocketSDK()
    signal.throwIfAborted()
    const file = photo && (await picture(photo))
    signal.throwIfAborted()
    status('Loading Pocket Avatar…')
    return sdk.createAvatar(element, {
      ...(file ? { photo: file } : { character: 'mara' }),
      thrifty: true,
      voice: 'af_heart',
      progress: (what, fraction) => status('Loading ' + what + ' · ' + percent(fraction))
    })
  },
  problem: 'This portrait couldn’t load. For a photo, try a single face in brighter light.'
}

const inPage: Record<string, FrontEnd> = {
  'gaussian-webgl2': { label: 'Gaussian', where: 'On device' },
  'pocket-webgpu': pocket
}

/** Everything that runs elsewhere speaks the one protocol of scripts/neural-host. */
export const frontEnd = (build: string): FrontEnd =>
  inPage[build] ?? { ...hosted, label: findBuild(CATALOG, build)?.plugin.name ?? 'Render host' }

const named = (head: Head) => head[0].toUpperCase() + head.slice(1)
export const GAUSSIAN: readonly Portrait[] = (Object.keys(voicesByHead) as Head[]).map((head) => ({
  id: head,
  name: named(head),
  build: 'gaussian-webgl2',
  head
}))
export const MARA: Portrait = { id: 'mara', name: 'Mara', build: 'pocket-webgpu' }
export const PHOTO: Portrait = { id: 'photo', name: 'My portrait', build: 'pocket-webgpu' }

export const hostPortraits = ({ installed }: HostStatus): Portrait[] =>
  installed.map(({ id, head }) => ({ id: 'host:' + id, name: named(head), build: id, head }))

export interface Advice {
  pocket?: Fit
  /** Set up on the host already, best first. */
  ready: { portrait: Portrait; fit: Fit }[]
  /** Better than anything on the host now, and worth installing. */
  install?: Fit
}

/** What this browser can draw and, once a host has answered, what that can draw for it. */
export async function advise(host?: HostStatus): Promise<Advice> {
  const { all, best } = suggest(CATALOG, { browser: await detectBrowser(), host: host?.hardware })
  const portraits = host ? hostPortraits(host) : []
  const ready = all.flatMap((fit) => {
    const portrait = portraits.find(({ build }) => build === fit.build.id)
    return portrait ? [{ portrait, fit }] : []
  })
  const top = best.live
  return {
    pocket: all.find((fit) => fit.build.id === 'pocket-webgpu'),
    ready,
    install: top?.build.runs === 'host' && ready[0]?.fit !== top ? top : undefined
  }
}


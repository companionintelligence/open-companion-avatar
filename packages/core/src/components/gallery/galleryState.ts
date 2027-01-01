import { createSimpleStore } from '@hexafield/simple-store'
import { locusInUrl } from './locusScenes'

/** The gallery's sections, in the order of its tabs, as an address spells them. */
export const SECTIONS = ['people', 'moves', 'voices', 'scenes', 'say'] as const
export type Section = (typeof SECTIONS)[number]

function galleryPage(search: string): { section?: Section; locus: boolean } {
  const asked = new URLSearchParams(search).get('gallery')
  if (asked === null) return { locus: false }
  if (asked === 'locus') return { section: 'scenes', locus: true }
  return { section: SECTIONS.find((key) => key === asked) ?? SECTIONS[0], locus: false }
}

/** The section an address opens the gallery at, or the first one for a bare `?gallery`. */
export function galleryInUrl(search: string): Section | undefined {
  return galleryPage(search).section
}

const search = typeof location === 'undefined' ? '' : location.search
const initial = galleryPage(search)

export const GalleryState = createSimpleStore({
  /** Whether this page has a place for the gallery. The settings are shared with apps that have none. */
  here: false,
  open: initial.section !== undefined,
  /** Whether a press opened it, and not the address. Only then does it take the focus. */
  pressed: false,
  /** Locus is a collection inside Scenes, with its own shareable ?gallery=locus address. */
  locus: initial.locus || (!initial.section && !!locusInUrl(search)),
  section: initial.section ?? SECTIONS[0]
})

/** The address of this page with the gallery at a section, or without the gallery. */
function addressWith(section?: Section, locus = GalleryState.get().locus): URL {
  const address = new URL(location.href)
  if (section) address.searchParams.set('gallery', section === 'scenes' && locus ? 'locus' : section)
  else address.searchParams.delete('gallery')
  return address
}

/** The browser's Back button closes it again. On a phone it covers half of the page. */
export function openGallery(): void {
  const { open, section } = GalleryState.get()
  if (!open) history.pushState({ gallery: true }, '', addressWith(section))
  GalleryState.set((prev) => ({ ...prev, open: true, pressed: true }))
}

export function closeGallery(): void {
  if (!GalleryState.get().open) return
  GalleryState.set((prev) => ({ ...prev, open: false }))
  if (history.state?.gallery) history.back()
  else history.replaceState(history.state, '', addressWith())
}

/** The address goes along, so that a reload, or Back from another scene, opens the gallery where it was. */
export function showSection(section: Section, locus = GalleryState.get().locus): void {
  history.replaceState(history.state, '', addressWith(section, locus))
  GalleryState.set((prev) => ({ ...prev, section, locus }))
}

if (typeof window !== 'undefined')
  window.addEventListener('popstate', () => {
    const { section, locus } = galleryPage(location.search)
    GalleryState.set((prev) => ({
      ...prev,
      open: section !== undefined,
      pressed: false,
      locus: section === 'scenes' ? locus : prev.locus,
      section: section ?? prev.section
    }))
  })

/** The share of one half of the picture, from its middle out, that is left. There is always some to look at. */
const share = (left: number, half: number) => Math.min(1, Math.max(0.2, left / half))

/**
 * How much of the picture the page leaves free above its middle and to the right of it, 0 to 1. The logo hangs
 * from the top in a scene without a host, and the host's own bar does on a phone held upright. So does the open
 * chat there. Elsewhere it stands at the right.
 */
export function uncovered(picture: Element, guideRoom = false, animal = false) {
  const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect()
  const page = picture.getBoundingClientRect()
  const [x, y] = [page.width / 2, page.height / 2]
  /** Where something ends that lies across the picture, and not in a corner of it. */
  const across = (over?: DOMRect) => (over && over.width > page.width * 0.7 ? over.bottom : 0)
  const chat = box('.chat-panel[data-open="true"]:not([data-docked])')
  const logo = box('.logo-overlay > *')?.bottom ?? 0
  // A personal guide can show the same lower chat sheet as the room host
  // without the host's data-docked marker. Measure the actual occlusion.
  const sheet = animal && chat && across(chat) && chat.top > page.top + page.height * 0.18 ? chat : undefined
  const lowest = Math.max(page.top, logo, across(box('.bay-console')), across(sheet ? undefined : chat))
  // In a portrait tour the transcript instead rises from the bottom. Use the
  // actual gap so safe areas, wrapping and a short reply all leave the face space.
  const dock = sheet ?? (guideRoom && page.height > page.width
    ? box('.chat-panel[data-open="true"][data-docked]')
    : undefined)
  // A guide can walk to either edge of the room. Reserve the cast button
  // below the console before they move so the shot never jumps sideways.
  const invite = dock && box('.cast-pill')
  const guideTop = dock && invite && invite.bottom < dock.top ? Math.max(lowest, invite.bottom) : lowest
  const bottom = dock && across(dock) && dock.top > lowest && dock.top < page.bottom
    ? dock.top : animal ? box('.chat-composer')?.top : undefined
  const guideY = bottom && bottom > guideTop && page.height > 0
    ? ((guideTop + bottom) / 2 - page.top) / page.height
    : undefined
  return {
    guideY,
    guideSpan: animal && dock && guideY !== undefined && bottom ? (bottom - guideTop) / page.height : undefined,
    top: share(page.top + y - lowest, y),
    right: chat && !across(chat) ? share(chat.left - page.left - x, x) : 1
  }
}

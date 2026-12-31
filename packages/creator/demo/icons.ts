// Small original stroke icons use a shared 24 unit grid.
const art: Record<string, string> = {
  mark: '<path d="M3 9 5 3l5 4h4l5-4 2 6-1 8-8 5-8-5zM5 11l4 2 3 6 3-6 4-2M11 17h2"/>',
  open: '<path d="M3 20V5a1 1 0 0 1 1-1h5l3 3h7a1 1 0 0 1 1 1v3M3 20l3-9h16l-3 9z"/>',
  save: '<path d="M4 4h13l3 3v13H4zM8 20v-7h8v7M8 4v5h7V4"/>',
  export: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  undo: '<path d="m8 5-5 5 5 5M3 10h10a7 7 0 0 1 7 7v1"/>',
  redo: '<path d="m16 5 5 5-5 5m5-5H11a7 7 0 0 0-7 7v1"/>',
  dice: '<g transform="rotate(-12 12 12)"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path stroke-width="3" d="M8 8h.1M16 8h.1M8 16h.1M16 16h.1M12 12h.1"/></g>',
  portrait: '<path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M7 17c1-4 9-4 10 0"/><circle cx="12" cy="9" r="3"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  center: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  orbit: '<path d="M6 15C-5 9 9 6 12 7s12 2 9 6c-2 2-6 3-11 3m3-3-3 3 3 3"/>',
  pause: '<path d="M8.5 5v14m7-14v14" stroke-width="3.5"/>',
  play: '<path d="m7 4 12 8-12 8z" fill="currentColor"/>',
  reset: '<path d="M4 9a8.5 8.5 0 1 1 0 6M4 4v5h5"/>',
  shirt: '<path d="M6 12H2L3 6l6-2q3 4 6 0l6 2 1 6h-4v8H6z"/>',
  face: '<circle cx="12" cy="12" r="9"/><path d="M9 10v1m6-1v1m-6 4q3 3 6 0M4 8q4 0 7-4 3 4 9 4"/>',
  freckles: '<path stroke-width="2.7" d="M4 11h.1M8 9h.1M7 14h.1M17 14h.1M16 9h.1M20 11h.1"/>',
  pack: '<path d="M4 10a8 8 0 0 1 16 0v9q0 2-2 2H6q-2 0-2-2zM8 21v-7h8v7M10 7h4M8 16h8"/>',
  wing: '<path d="M3 18c0-8 5-10 11-11q5-1 7-4-1 6-6 8h4q-2 4-8 4h4q-4 5-12 3Z"/>',
  chair: '<circle cx="10" cy="4" r="2"/><path d="m10 6 1 7h6l2 6h2M11 9h5M7 10a6 6 0 1 0 8 7"/>',
  sliders: '<path d="M3 7h5m5 0h8M3 17h9m5 0h4"/><circle cx="10.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/>',
  swatch: '<path d="M4 4h6v13a3 3 0 0 1-6 0zM10 11l6-6 4 4-11 10m6-5h5v6H7"/><circle cx="7" cy="17" r=".5"/>',
  glasses:
    '<circle cx="6" cy="14" r="4.2"/><circle cx="18" cy="14" r="4.2"/><path d="M10 13q2-2 4 0M2 13l2-6h2m16 6-2-6h-2"/>',
  hoodie: '<path d="M6 9q6 2 12 0c0-9-12-9-12 0zM6 9l-3 3v7h4m10 0h4v-7l-3-3M7 14v7h10v-7M11 11v3m3-3v2"/>',
  tunic: '<path d="m8 4 4 3 4-3 5 3-2 6-2-1 2 9H5l2-9-2 1-2-6zm-1 10h10M9 4l3 7 3-7"/>',
  flight: '<path d="m7 4 5 3 5-3 4 4v9h-4m-10 0H3V8l4-4M7 11v10h10V11m-5-4v14m2-10h2M7 16h10"/>',
  jacket: '<path d="m7 4h10l4 5v10h-4v2H7v-2H3V9zm0 0 5 10 5-10m-5 10v7M7 11v8m10-8v8"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m5 12 3-4h5l-2 6 5 4v4M5 21l6-7m2-6 4 4h3"/>',
  picture:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1"/><path d="m4 18 4-4 2 2 6-6 5 5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>'
}

export function icon(name: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.innerHTML = art[name]
  return svg
}

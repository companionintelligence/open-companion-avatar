/** Literal paths let pack-assets check all eight files before any client is built. */
export const headFiles = new Map<string, string[]>([
  ['orb:jack', ['/assets/avatars/drawn/gaussian-01/jack.splat', '/assets/avatars/drawn/gaussian-02/jack.face']],
  ['orb:jane', ['/assets/avatars/drawn/gaussian-01/jane.splat', '/assets/avatars/drawn/gaussian-02/jane.face']],
  ['orb:john', ['/assets/avatars/drawn/gaussian-01/john.splat', '/assets/avatars/drawn/gaussian-02/john.face']],
  ['orb:sasha', ['/assets/avatars/drawn/gaussian-01/sasha.splat', '/assets/avatars/drawn/gaussian-02/sasha.face']]
])

// The static asset directory is immutable for a year. Version the trained
// portrait without changing the offline paths pack-assets and the fitter use.
// Use the same URLs for loading and clearing the React Three Fiber cache.
export const headRequests = new Map(headFiles)
const john = headFiles.get('orb:john')!
headRequests.set('orb:john', [john[0] + '?v=67f139025896', john[1]])

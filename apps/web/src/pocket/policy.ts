// Only explicit, self-contained packs include the studio in store builds.
// Text packs keep local chat available without rendering a 3D scene.
const full = import.meta.env.VITE_POCKET_PACKED === 'true'
const mobileStore = import.meta.env.VITE_MOBILE_STORE_BUILD === 'true'
export const textOnly = !full && import.meta.env.VITE_POCKET_TEXT_PACKED === 'true'
export const packed = full || textOnly
export const studioEnabled = !mobileStore || packed
export const canCapture = !mobileStore && !packed
export const mirrored = packed || import.meta.env.VITE_POCKET_SELF_HOSTED === 'true'

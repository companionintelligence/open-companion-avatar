// Store builds require an explicit full pack to include the studio.
// A text-only mobile build uses the main chat instead.
const full = import.meta.env.VITE_POCKET_PACKED === 'true'
const mobileStore = import.meta.env.VITE_MOBILE_STORE_BUILD === 'true'
export const textOnly = !full && import.meta.env.VITE_POCKET_TEXT_PACKED === 'true'
export const packed = full || textOnly
export const studioEnabled = !mobileStore || full
export const canCapture = !mobileStore && !packed
export const mirrored = packed || import.meta.env.VITE_POCKET_SELF_HOSTED === 'true'

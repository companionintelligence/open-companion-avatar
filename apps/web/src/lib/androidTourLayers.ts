type Shell = Window & { Capacitor?: { getPlatform?: () => string } }

// Android WebView can repeat the tour controls over the avatar in lower raster tiles.
// Composite just these two panels separately. A will-change hint alone still tiled
// on WebView 157. Keep the normal web, desktop and iOS rendering paths unchanged.
export function installAndroidTourLayers() {
  if (import.meta.env.VITE_MOBILE_STORE_BUILD !== 'true') return
  if ((window as Shell).Capacitor?.getPlatform?.() !== 'android') return
  if (document.getElementById('android-tour-layers')) return

  const style = document.createElement('style')
  style.id = 'android-tour-layers'
  style.textContent = `
    .viewport-container > .bay-console,
    .viewport-container > .cast-invite {
      transform: translateZ(0);
    }
  `
  document.head.append(style)
}

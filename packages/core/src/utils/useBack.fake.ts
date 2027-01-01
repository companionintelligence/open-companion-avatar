/**
 * The Android app around a page, as @capacitor/core sees it, with its Back button. Call this before anything imports
 * that package. It does what BackButtonPlugin.java does in apps/mobile.
 */
export function fakeAndroid() {
  const heard: Array<() => void> = []
  const told: boolean[] = []
  Object.assign(window, {
    androidBridge: {},
    Capacitor: {
      PluginHeaders: [
        {
          name: 'BackButton',
          methods: [{ name: 'setOpen', rtype: 'promise' }, { name: 'addListener' }, { name: 'removeListener' }]
        }
      ],
      nativePromise: async (_plugin: string, _method: string, { open }: { open: boolean }) => {
        told.push(open)
      },
      nativeCallback: async (_plugin: string, _method: string, _options: object, callback: () => void) => {
        heard.push(callback)
        return String(heard.length)
      }
    }
  })
  return {
    /** What the page has said, each time that it changed: whether something is open. */
    told,
    /** Presses Back. False if the page did not want it, and Android left the app. */
    back(): boolean {
      if (!told.at(-1)) return false
      for (const callback of heard) callback()
      return true
    }
  }
}

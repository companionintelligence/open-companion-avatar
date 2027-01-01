import {
  createXRStore,
  isAppleVisionPro,
  type XRState,
  type XRStore,
  type XRStoreOptions
} from '@react-three/xr'
import { useSyncExternalStore } from 'react'
import { Controller, Hand } from './Inputs'
import { press } from './press'
import { manageSessions } from './sessionStart'

/** On Apple's headset asking for hands shows a permission sheet, and a pinch works without it. */
const always = () => ['layers', ...(isAppleVisionPro() ? [] : ['hand-tracking'])]

/** A scene of ours. It never asks to know the visitor's room. */
const virtual = (): XRSessionInit => ({ requiredFeatures: ['local-floor'], optionalFeatures: always() })

/**
 * The visitor's own room. What it is asked for stays on the device: it is read here, frame by frame, and
 * nowhere else.
 */
const augmented = (): XRSessionInit => ({
  requiredFeatures: ['local-floor'],
  optionalFeatures: [
    ...always(),
    'hit-test',
    'plane-detection',
    'mesh-detection',
    'anchors',
    'depth-sensing',
    // A phone shows the page's own buttons over its camera.
    'dom-overlay'
  ],
  depthSensing: {
    usagePreference: ['cpu-optimized'],
    dataFormatPreference: ['float32', 'luminance-alpha']
  },
  domOverlay: { root: document.body }
})

/** Only the web entry that ships the input pack opts in. The loader resolves
 * nested profiles against an absolute directory. Never take a host from markup. */
export function localInputAssets(doc: Document): Pick<XRStoreOptions, 'baseAssetPath'> {
  const path = doc.querySelector<HTMLMetaElement>('meta[name="ci-avatar-xr-input"]')?.content
  if (path !== '/xr-input/' || !/^https?:$/.test(doc.location.protocol)) return {}
  return { baseAssetPath: new URL(path, doc.location.href).href }
}

/** The headset's store. A session starts only from a press, at the speed the device chooses for itself. */
export function createHeadsetStore(emulate: boolean) {
  const options: XRStoreOptions = {
    ...localInputAssets(document),
    // The library starts its emulated headset at localhost, and at Alt+Meta+E on any address. A build does neither.
    ...(emulate && import.meta.env.DEV ? {} : { emulate: false }),
    enterGrantedSession: false,
    frameRate: false,
    offerSession: false,
    controller: Controller,
    hand: Hand,
    transientPointer: press,
    gaze: press,
    screenInput: press
  }
  const store = createXRStore(options)
  const releaseSession = manageSessions(store, (mode) => {
    if (!navigator.xr) throw new Error('WebXR not supported')
    return navigator.xr.requestSession(mode, mode === 'immersive-ar' ? augmented() : virtual())
  })
  return Object.assign(store, { releaseSession })
}

/** What the store says about the session, for the parts of the page that are outside the scene. */
export function useHeadset<T>(store: XRStore, pick: (state: XRState) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.getState()))
}

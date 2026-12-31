import { Capacitor, registerPlugin } from '@capacitor/core'
import { useEffect, useRef } from 'react'

/** The Android app's own plugin, BackButtonPlugin.java in apps/mobile. No other app has one. */
interface BackButtonPlugin {
  /** Whether Back comes to the page. If not, Android leaves the app, as it does with every other app. */
  setOpen(options: { open: boolean }): Promise<void>
  addListener(event: 'back', heard: () => void): Promise<unknown>
}

const BackButton = registerPlugin<BackButtonPlugin>('BackButton')

/** How to close what is open on the page: the panels, and after them the cards that lie over the page. */
const layers: Array<{ close: () => void; card: boolean }> = []
let listening = false
let told = false

function tell(): void {
  const open = layers.length > 0
  if (open === told || !Capacitor.isPluginAvailable('BackButton')) return
  if (!listening) void BackButton.addListener('back', () => layers.at(-1)?.close())
  listening = true
  told = open
  void BackButton.setOpen({ open })
}

/**
 * On Android the next Back calls `close` instead of leaving the app, until the returned function is called. A card goes
 * before the panels behind it: the chat comes back there when a phone's keyboard goes, after the card was opened.
 */
export function onBack(close: () => void, card = false): () => void {
  const layer = { close, card }
  const firstCard = card ? -1 : layers.findIndex((other) => other.card)
  layers.splice(firstCard < 0 ? layers.length : firstCard, 0, layer)
  tell()
  return () => {
    const at = layers.indexOf(layer)
    if (at >= 0) layers.splice(at, 1)
    tell()
  }
}

/** While `open`, Android's Back closes this, unless something was opened after it. A `card` lies over the page. */
export function useBack(open: boolean, close: () => void, card = false): void {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })
  useEffect(() => (open ? onBack(() => latest.current(), card) : undefined), [open, card])
}

// Not from the whole package: the single page of packages/room-replay/offline.cjs bundles this too.
import { isAndroidShell, isIOSShell, isMacShell } from '../../../../packages/core/src/config/nativeShell'

/**
 * Whether a download comes to nothing here: the web views of the phone apps and of the macOS app drop it, and tell
 * nobody. The iOS app has a way of its own for the files of Avatar Studio (studio/iosExport.ts).
 */
export const dropsDownloads = () => isAndroidShell() || isIOSShell() || isMacShell()

export const CANNOT_SAVE = 'This app can’t save files. Open Companion Avatar in a web browser to do that.'

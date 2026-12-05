import { preferenceStorage } from '../preferenceStorage'
import type { InstallationMarker } from './sessionTokenHolder'

/**
 * A flag in the app's own storage, which an uninstall deletes together with the biometric lock flag. Nothing secret:
 * it only says that this installation has run before.
 */
export const INSTALLATION_MARKER_KEY = 'steuereule.installed'

export const installationMarker: InstallationMarker = {
  isFirstRun: () => {
    try {
      return preferenceStorage.getItem(INSTALLATION_MARKER_KEY) !== 'true'
    } catch {
      // Unreadable storage cannot prove an earlier run of this installation: treated as the first.
      return true
    }
  },
  markInstalled: () => {
    try {
      preferenceStorage.setItem(INSTALLATION_MARKER_KEY, 'true')
    } catch {
      // storage disabled: the next run counts as a first run again and starts signed out, the safe side
    }
  },
}

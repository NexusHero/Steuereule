import Storage from 'expo-sqlite/kv-store'
import type { PreferenceStorage } from './preferenceStorageTypes'

/**
 * Native preferences (ADR-0122): the key-value store of expo-sqlite, in the app's own sandbox and synchronous
 * like `localStorage`, so the preference modules read the same way on both targets. It holds preferences only.
 * The session token goes to the secure store, tax data to the server (ADR-0008); `preferenceStorage.test.tsx`
 * guards that nothing token-like is written here.
 */
export const preferenceStorage: PreferenceStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
}

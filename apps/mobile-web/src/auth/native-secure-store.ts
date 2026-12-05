import * as SecureStore from 'expo-secure-store'
import { createSecureStoreSessionTokenStorage, SESSION_TOKEN_KEY, type SessionTokenStorage } from './session-token-storage'

export { SESSION_TOKEN_KEY }

/**
 * iOS: readable only while the device is unlocked, and never part of a backup or a move to a new device, so the
 * token stays on the device that signed in. Android's keystore is bound to the device anyway.
 */
const TOKEN_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

export function createNativeSessionTokenStorage(): SessionTokenStorage {
  return createSecureStoreSessionTokenStorage({
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, TOKEN_OPTIONS),
    getItemAsync: (key) => SecureStore.getItemAsync(key),
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
  })
}

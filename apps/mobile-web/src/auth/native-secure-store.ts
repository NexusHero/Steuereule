import * as SecureStore from 'expo-secure-store'
import { createSecureStoreSessionTokenStorage, SESSION_TOKEN_KEY, type SessionTokenStorage } from './session-token-storage'

export { SESSION_TOKEN_KEY }

export function createNativeSessionTokenStorage(): SessionTokenStorage {
  return createSecureStoreSessionTokenStorage({
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
    getItemAsync: (key) => SecureStore.getItemAsync(key),
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
  })
}

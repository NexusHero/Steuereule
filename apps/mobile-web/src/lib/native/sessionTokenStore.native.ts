import { createNativeSessionTokenStorage } from '../../auth/native-secure-store'
import { createSessionTokenHolder, type SessionTokenHolder } from './sessionTokenHolder'

/** The one holder of the session token: the fetch of the app reads it, a sign-in through the system browser writes it. */
export const sessionTokenStore: SessionTokenHolder | null = createSessionTokenHolder(createNativeSessionTokenStorage())

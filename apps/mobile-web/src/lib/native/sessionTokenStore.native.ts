import { createNativeSessionTokenStorage } from '../../auth/native-secure-store'
import { installationMarker } from './installationMarker'
import { createSessionTokenHolder, type SessionTokenHolder } from './sessionTokenHolder'

/**
 * The one holder of the session token: the fetch of the app reads it, a sign-in through the system browser writes it.
 * A token the keychain kept from an earlier installation is dropped at the first run of this one (ADR-0122 rule 5).
 */
export const sessionTokenStore: SessionTokenHolder | null = createSessionTokenHolder(createNativeSessionTokenStorage(), installationMarker)

import type { SessionTokenHolder } from './sessionTokenHolder'

/** The session token of the app lives in the secure store of the device. A browser keeps the session in its cookie. */
export const sessionTokenStore: SessionTokenHolder | null = null

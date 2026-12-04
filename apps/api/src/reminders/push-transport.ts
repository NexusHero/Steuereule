import type { NativePlatform } from '@steuereule/core'

export const PUSH_TRANSPORTS = Symbol('PUSH_TRANSPORTS')

/**
 * What a push carries (ADR-0122 rule 11): a title and a line of text and nothing else. There is no field for an
 * amount, a tax ID, a name or a deep link with a year in it, so a transport cannot put any of them on a lock screen.
 */
export interface PushMessage {
  readonly title: string
  readonly body: string
}

/** `invalid-token`: Apple or Google says the token will never work again (app removed, token rotated): delete it. */
export type PushResult = 'sent' | 'invalid-token'

/** The provider could not be reached or refused for a reason that may pass: the delivery is tried again later. */
export class PushTransportError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'PushTransportError'
  }
}

/** One way to reach a platform's devices: APNs for iOS, FCM for Android. A transport that fails throws, never returns. */
export interface PushTransport {
  send(token: string, message: PushMessage): Promise<PushResult>
}

/** The transports that are configured; a platform without one is not served (its devices are left alone). */
export type PushTransports = Readonly<Partial<Record<NativePlatform, PushTransport>>>

/** Test replacement: records what it was asked to send and answers per token. */
export class FakePushTransport implements PushTransport {
  readonly sent: Array<{ token: string; message: PushMessage }> = []
  /** Tokens this fake reports as invalid; any other token is delivered, except those in `failing`. */
  readonly invalidTokens = new Set<string>()
  readonly failing = new Set<string>()

  async send(token: string, message: PushMessage): Promise<PushResult> {
    if (this.failing.has(token)) throw new PushTransportError('fake transport failure')
    this.sent.push({ token, message })
    return this.invalidTokens.has(token) ? 'invalid-token' : 'sent'
  }
}

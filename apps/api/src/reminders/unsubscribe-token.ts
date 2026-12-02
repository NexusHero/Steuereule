import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto'
import { isReminderChannel, isReminderKind, type ReminderChannel, type ReminderKind } from '@steuereule/core'

export interface UnsubscribeTarget {
  readonly userId: string
  readonly kind: ReminderKind
  readonly channel: ReminderChannel
}

const KEY_INFO = Buffer.from('steuereule-reminder-unsubscribe-v1')
const BASE64URL = /^[A-Za-z0-9_-]+$/

/**
 * ADR-0118 §7: the token of the one-click unsubscribe. It names the account, the kind and the channel and carries an
 * HMAC-SHA256 under a key derived from BETTER_AUTH_SECRET (HKDF with its own label), so no second secret is needed
 * and no one can make a token for another account. It only ever turns a reminder off, so it does not expire.
 */
export class UnsubscribeTokens {
  private readonly key: Buffer

  constructor(secret: string) {
    this.key = Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), KEY_INFO, 32))
  }

  sign(target: UnsubscribeTarget): string {
    return this.signRaw(Buffer.from(JSON.stringify([target.userId, target.kind, target.channel])).toString('base64url'))
  }

  /** @internal The signature over an encoded payload; `sign` is the way to make a token. */
  signRaw(payload: string): string {
    return `${payload}.${this.mac(payload).toString('base64url')}`
  }

  verify(token: string): UnsubscribeTarget | null {
    const parts = token.split('.')
    if (parts.length !== 2 || !parts.every((part) => BASE64URL.test(part))) return null
    const [payload, mac] = parts as [string, string]
    const given = Buffer.from(mac, 'base64url')
    const expected = this.mac(payload)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
    let value: unknown
    try {
      value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    } catch {
      return null
    }
    if (!Array.isArray(value) || value.length !== 3) return null
    const [userId, kind, channel] = value as unknown[]
    if (typeof userId !== 'string' || userId === '' || typeof kind !== 'string' || !isReminderKind(kind) || typeof channel !== 'string' || !isReminderChannel(channel)) return null
    return { userId, kind, channel }
  }

  private mac(payload: string): Buffer {
    return createHmac('sha256', this.key).update(payload).digest()
  }
}

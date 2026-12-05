import { createCipheriv, createECDH, createPrivateKey, createSign, hkdfSync, randomBytes } from 'node:crypto'
import { PushTransportError, type PushMessage, type PushResult } from './push-transport.js'
import type { WebPushSubscriptionRecord } from './web-push-subscription.repository.js'

export const WEB_PUSH_TRANSPORT = Symbol('WEB_PUSH_TRANSPORT')

/** The web-push counterpart of `PushTransport`: the target is a subscription (address and keys), not a token. */
export interface WebPushTransport {
  /** The VAPID public key the browser subscribes with (`applicationServerKey`). */
  readonly publicKey: string
  send(subscription: WebPushSubscriptionRecord, message: PushMessage): Promise<PushResult>
}

export class FakeWebPushTransport implements WebPushTransport {
  readonly publicKey = 'fake-vapid-public-key'
  readonly sent: Array<{ subscription: WebPushSubscriptionRecord; message: PushMessage }> = []
  readonly goneEndpoints = new Set<string>()
  readonly failing = new Set<string>()

  async send(subscription: WebPushSubscriptionRecord, message: PushMessage): Promise<PushResult> {
    if (this.failing.has(subscription.endpoint)) throw new PushTransportError('fake web-push failure')
    this.sent.push({ subscription, message })
    return this.goneEndpoints.has(subscription.endpoint) ? 'invalid-token' : 'sent'
  }
}

/**
 * The hosts of the browsers' push services. The endpoint comes from the client and the server posts to it, so it is
 * checked against these (an allowlist, not "no private addresses"): a subscription pointing anywhere else is refused
 * and the server never makes a request an attacker chose.
 */
const PUSH_SERVICE_HOSTS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
]

/** @pure-helper — whether the endpoint is an https address on a known push service. */
export function isKnownPushServiceEndpoint(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  return url.protocol === 'https:' && url.port === '' && url.username === '' && PUSH_SERVICE_HOSTS.some((host) => host.test(url.hostname))
}

export interface VapidConfig {
  /** Uncompressed P-256 public key, base64url (65 bytes). */
  readonly publicKey: string
  /** The private scalar, base64url (32 bytes). */
  readonly privateKey: string
  /** `mailto:` or https contact the push services may use. */
  readonly subject: string
}

type Fetch = typeof fetch

/**
 * Web push with VAPID (RFC 8292) and the aes128gcm content encoding (RFC 8291, RFC 8188), on node:crypto alone: no
 * library, no further processor. The browser's service worker shows the notification from the JSON it decrypts.
 */
export class VapidWebPushTransport implements WebPushTransport {
  private readonly signingKey

  constructor(
    private readonly config: VapidConfig,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    const point = Buffer.from(config.publicKey, 'base64url')
    this.signingKey = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33, 65).toString('base64url'), d: config.privateKey }, format: 'jwk' })
  }

  get publicKey(): string {
    return this.config.publicKey
  }

  private vapidHeader(endpoint: string): string {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({ aud: new URL(endpoint).origin, exp: Math.floor(this.now() / 1000) + 12 * 3600, sub: this.config.subject })}`
    const signature = createSign('SHA256').update(unsigned).sign({ key: this.signingKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    return `vapid t=${unsigned}.${signature}, k=${this.config.publicKey}`
  }

  async send(subscription: WebPushSubscriptionRecord, message: PushMessage): Promise<PushResult> {
    if (!isKnownPushServiceEndpoint(subscription.endpoint)) return 'invalid-token'
    let response: Response
    try {
      response = await this.fetchImpl(subscription.endpoint, {
        method: 'POST',
        headers: { authorization: this.vapidHeader(subscription.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'normal' },
        body: new Uint8Array(encryptWebPushPayload(Buffer.from(JSON.stringify(message)), subscription.p256dh, subscription.auth)),
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      })
    } catch (error) {
      throw new PushTransportError('The push service could not be reached.', { cause: error })
    }
    if (response.status === 404 || response.status === 410) return 'invalid-token'
    if (response.ok) return 'sent'
    throw new PushTransportError(`The push service answered ${response.status}.`)
  }
}

/** RFC 8291 §3.4 with one record (a notification is far below 4 KiB): header, then the AES-128-GCM record. */
export function encryptWebPushPayload(plaintext: Buffer, userPublicKey: string, authSecret: string, salt = randomBytes(16)): Buffer {
  const ephemeral = createECDH('prime256v1')
  ephemeral.generateKeys()
  const uaPublic = Buffer.from(userPublicKey, 'base64url')
  const asPublic = ephemeral.getPublicKey()
  const shared = ephemeral.computeSecret(uaPublic)
  const key = Buffer.from(hkdfSync('sha256', shared, Buffer.from(authSecret, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32))
  const cek = Buffer.from(hkdfSync('sha256', key, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', key, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const record = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const recordSize = Buffer.alloc(4)
  recordSize.writeUInt32BE(4096)
  return Buffer.concat([salt, recordSize, Buffer.from([asPublic.length]), asPublic, record])
}

/** VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT, all three or the channel is off. */
export function resolveWebPushTransport(env: NodeJS.ProcessEnv = process.env): WebPushTransport | undefined {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim()
  const privateKey = env.VAPID_PRIVATE_KEY?.trim()
  const subject = env.VAPID_SUBJECT?.trim()
  if (!publicKey || !privateKey || !subject) return undefined
  return new VapidWebPushTransport({ publicKey, privateKey, subject })
}

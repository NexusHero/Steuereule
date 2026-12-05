import { createSign } from 'node:crypto'
import { connect, constants, type ClientHttp2Session } from 'node:http2'
import { isPushTokenOf } from './push-token.js'
import { PushTransportError, type PushMessage, type PushResult, type PushTransport } from './push-transport.js'

export interface ApnsConfig {
  readonly keyId: string
  readonly teamId: string
  /** The .p8 key (PKCS#8 PEM). */
  readonly privateKey: string
  /** The app's bundle id: the `apns-topic`. */
  readonly bundleId: string
  readonly sandbox: boolean
}

/** One HTTP/2 request to APNs; a seam so the transport is tested without a socket. */
export type ApnsRequest = (host: string, path: string, headers: Record<string, string>, body: string) => Promise<{ status: number; body: string }>

/** Opens the HTTP/2 session to `https://<host>`; a seam so a test can reach a local server instead. */
export type ApnsConnect = (authority: string) => ClientHttp2Session

/** A new request session each time: reminders are sent hourly in small numbers, a pool would only add state. */
export const apnsHttp2RequestVia =
  (open: ApnsConnect): ApnsRequest =>
  (host, path, headers, body) =>
  new Promise((resolve, reject) => {
    const session: ClientHttp2Session = open(`https://${host}`)
    const done = (outcome: () => void) => {
      session.close()
      outcome()
    }
    session.setTimeout(10_000, () => done(() => reject(new Error('APNs timed out.'))))
    session.on('error', (error) => done(() => reject(error)))
    const request = session.request({ [constants.HTTP2_HEADER_METHOD]: 'POST', [constants.HTTP2_HEADER_PATH]: path, ...headers })
    let status = 0
    let text = ''
    request.setEncoding('utf8')
    request.on('response', (responseHeaders) => {
      status = Number(responseHeaders[constants.HTTP2_HEADER_STATUS])
    })
    request.on('data', (chunk: string) => {
      text += chunk
    })
    request.on('end', () => done(() => resolve({ status, body: text })))
    request.on('error', (error) => done(() => reject(error)))
    request.end(body)
  })

export const apnsHttp2Request: ApnsRequest = apnsHttp2RequestVia((authority) => connect(authority))

/** Token-based APNs (a .p8 key signs an ES256 JWT, valid up to an hour; renewed after 40 minutes) for the iOS app. */
export class ApnsPushTransport implements PushTransport {
  private jwt: { value: string; issuedAt: number } | undefined

  constructor(
    private readonly config: ApnsConfig,
    private readonly request: ApnsRequest = apnsHttp2Request,
    private readonly now: () => number = Date.now,
  ) {}

  private authorization(): string {
    if (this.jwt === undefined || this.now() - this.jwt.issuedAt > 40 * 60_000) {
      const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
      const unsigned = `${encode({ alg: 'ES256', kid: this.config.keyId })}.${encode({ iss: this.config.teamId, iat: Math.floor(this.now() / 1000) })}`
      const signature = createSign('SHA256').update(unsigned).sign({ key: this.config.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
      this.jwt = { value: `${unsigned}.${signature}`, issuedAt: this.now() }
    }
    return `bearer ${this.jwt.value}`
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    // The token goes into the request path: anything but an APNs hex token never reaches APNs (a row stored before the
    // registration checked the shape is dropped like a token Apple refused).
    if (!isPushTokenOf('ios', token)) return 'invalid-token'
    const host = this.config.sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com'
    let answer: { status: number; body: string }
    try {
      answer = await this.request(
        host,
        `/3/device/${encodeURIComponent(token)}`,
        { authorization: this.authorization(), 'apns-topic': this.config.bundleId, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' },
        JSON.stringify({ aps: { alert: { title: message.title, body: message.body }, sound: 'default' } }),
      )
    } catch (error) {
      throw new PushTransportError('APNs could not be reached.', { cause: error })
    }
    if (answer.status === 200) return 'sent'
    let reason = ''
    try {
      reason = (JSON.parse(answer.body) as { reason?: string }).reason ?? ''
    } catch {
      // No JSON body: the status decides.
    }
    if (answer.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered' || reason === 'DeviceTokenNotForTopic') return 'invalid-token'
    throw new PushTransportError(`APNs answered ${answer.status} ${reason}`.trim())
  }
}

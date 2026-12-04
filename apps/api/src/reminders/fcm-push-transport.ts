import { GoogleAccessTokens, type GoogleServiceAccount } from '../common/google-service-account.js'
import { PushTransportError, type PushMessage, type PushResult, type PushTransport } from './push-transport.js'

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'

/** Firebase Cloud Messaging HTTP v1 for the Android app (ADR-0122 rule 11). */
export class FcmPushTransport implements PushTransport {
  private readonly tokens: GoogleAccessTokens

  constructor(
    private readonly projectId: string,
    account: GoogleServiceAccount,
    private readonly fetchImpl: typeof fetch = fetch,
    tokens?: GoogleAccessTokens,
  ) {
    this.tokens = tokens ?? new GoogleAccessTokens(account, FCM_SCOPE, fetchImpl)
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    let response: Response
    try {
      response = await this.fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await this.tokens.token()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message: { token, notification: { title: message.title, body: message.body }, android: { priority: 'HIGH' } } }),
        signal: AbortSignal.timeout(10_000),
      })
    } catch (error) {
      throw new PushTransportError('FCM could not be reached.', { cause: error })
    }
    if (response.ok) return 'sent'
    const body = (await response.json().catch(() => ({}))) as { error?: { status?: string; details?: Array<{ errorCode?: string }> } }
    const code = body.error?.details?.find((detail) => detail.errorCode !== undefined)?.errorCode
    // UNREGISTERED: the app was removed or the token rotated. INVALID_ARGUMENT on a send: the token is malformed.
    if (code === 'UNREGISTERED' || response.status === 404 || (response.status === 400 && body.error?.status === 'INVALID_ARGUMENT')) return 'invalid-token'
    throw new PushTransportError(`FCM answered ${response.status}.`)
  }
}

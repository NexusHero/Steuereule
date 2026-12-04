export const WEB_PUSH_SUBSCRIPTION_REPOSITORY = Symbol('WEB_PUSH_SUBSCRIPTION_REPOSITORY')

/** What the browser's `PushSubscription.toJSON()` gives: the push service's address and the two keys of the message encryption. */
export interface WebPushSubscriptionRecord {
  readonly endpoint: string
  readonly p256dh: string
  readonly auth: string
}

/** The browsers of an account that take web push (ADR-0118 amendment 2026-12-04). One endpoint is one browser is one account. */
export interface WebPushSubscriptionRepository {
  /** Idempotent per endpoint; an endpoint another account held is taken over. */
  register(userId: string, subscription: WebPushSubscriptionRecord, at: Date): Promise<void>
  /** Sign-out of this browser. */
  remove(userId: string, endpoint: string): Promise<void>
  listForUser(userId: string): Promise<WebPushSubscriptionRecord[]>
  /** The push service reported the subscription gone (404, 410). */
  removeEndpoint(endpoint: string): Promise<void>
}

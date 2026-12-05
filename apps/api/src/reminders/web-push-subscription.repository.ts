export const WEB_PUSH_SUBSCRIPTION_REPOSITORY = Symbol('WEB_PUSH_SUBSCRIPTION_REPOSITORY')

/** What the browser's `PushSubscription.toJSON()` gives: the push service's address and the two keys of the message encryption. */
export interface WebPushSubscriptionRecord {
  readonly endpoint: string
  readonly p256dh: string
  readonly auth: string
}

/**
 * The browsers of an account that take web push (ADR-0118 amendment 2026-12-04). Like the push devices: one row per
 * endpoint and account, bound to the registering session, never touched by another account's registration.
 */
export interface WebPushSubscriptionRepository {
  /** Idempotent per endpoint and account; binds the row to `sessionId`. */
  register(userId: string, sessionId: string, subscription: WebPushSubscriptionRecord, at: Date): Promise<void>
  /** Sign-out of this browser. */
  remove(userId: string, endpoint: string): Promise<void>
  /** The subscriptions of the account whose session is alive at `now`; the others are removed. */
  listForUser(userId: string, now: Date): Promise<WebPushSubscriptionRecord[]>
  /** The push service reported the subscription gone (404, 410). */
  removeEndpoint(endpoint: string): Promise<void>
}

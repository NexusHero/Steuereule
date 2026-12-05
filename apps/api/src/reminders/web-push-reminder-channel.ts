import { Inject, Injectable } from '@nestjs/common'
import { renderPushMessage } from './push-message.js'
import type { ReminderChannelAdapter, ReminderDispatch } from './reminder-channel.js'
import { WEB_PUSH_SUBSCRIPTION_REPOSITORY, type WebPushSubscriptionRepository } from './web-push-subscription.repository.js'
import { WEB_PUSH_TRANSPORT, type WebPushTransport } from './web-push-transport.js'

/** The web-push channel (ADR-0118 amendment 2026-12-04): every subscribed browser whose registering session is alive, the same neutral text as the app. */
@Injectable()
export class WebPushReminderChannel implements ReminderChannelAdapter {
  readonly channel = 'web-push' as const

  constructor(
    @Inject(WEB_PUSH_SUBSCRIPTION_REPOSITORY) private readonly subscriptions: WebPushSubscriptionRepository,
    @Inject(WEB_PUSH_TRANSPORT) private readonly transport: WebPushTransport,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async deliver(dispatch: ReminderDispatch): Promise<void> {
    const message = renderPushMessage(dispatch.reminder)
    let reached = 0
    let failed = 0
    for (const subscription of await this.subscriptions.listForUser(dispatch.userId, this.now())) {
      try {
        if ((await this.transport.send(subscription, message)) === 'invalid-token') await this.subscriptions.removeEndpoint(subscription.endpoint)
        else reached += 1
      } catch {
        failed += 1
      }
    }
    if (reached === 0 && failed > 0) throw new Error('No web push could be delivered.')
  }
}

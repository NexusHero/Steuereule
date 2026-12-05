import { Inject, Injectable } from '@nestjs/common'
import { PUSH_DEVICE_REPOSITORY, type PushDeviceRepository } from './push-device.repository.js'
import { renderPushMessage } from './push-message.js'
import { PUSH_TRANSPORTS, type PushTransports } from './push-transport.js'
import type { ReminderChannelAdapter, ReminderDispatch } from './reminder-channel.js'

/**
 * The push channel of the reminders (ADR-0122 rule 11): every device of the account whose registering session is
 * still alive, over APNs or FCM, with a neutral text. A device whose token the provider calls invalid is deleted. The delivery fails (and its claim is
 * given back for a later run) only when no device could be reached although some were tried; an account without
 * a device has nothing to deliver to.
 */
@Injectable()
export class PushReminderChannel implements ReminderChannelAdapter {
  readonly channel = 'push' as const

  constructor(
    @Inject(PUSH_DEVICE_REPOSITORY) private readonly devices: PushDeviceRepository,
    @Inject(PUSH_TRANSPORTS) private readonly transports: PushTransports,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async deliver(dispatch: ReminderDispatch): Promise<void> {
    const message = renderPushMessage(dispatch.reminder)
    let reached = 0
    let failed = 0
    for (const device of await this.devices.listForUser(dispatch.userId, this.now())) {
      const transport = this.transports[device.platform]
      if (transport === undefined) continue
      try {
        if ((await transport.send(device.token, message)) === 'invalid-token') await this.devices.removeToken(device.token)
        else reached += 1
      } catch {
        // Neither the token nor the provider's answer is logged.
        failed += 1
      }
    }
    if (reached === 0 && failed > 0) throw new Error('No push could be delivered.')
  }
}

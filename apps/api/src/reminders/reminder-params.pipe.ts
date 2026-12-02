import { Injectable, type PipeTransform } from '@nestjs/common'
import { isReminderChannel, isReminderKind, type ReminderChannel, type ReminderKind } from '@steuereule/core'
import { InvalidInputError } from '../common/domain-error.js'

/** A kind from the path, one of the closed set (ADR-0118 §1). */
@Injectable()
export class ParseReminderKindPipe implements PipeTransform<unknown, ReminderKind> {
  transform(value: unknown): ReminderKind {
    if (typeof value === 'string' && isReminderKind(value)) return value
    throw new InvalidInputError('REMINDER_KIND_UNKNOWN', 'kind must be objection-deadline or filing-deadline.')
  }
}

/** A channel from the path, one of the closed set (ADR-0118 §6). */
@Injectable()
export class ParseReminderChannelPipe implements PipeTransform<unknown, ReminderChannel> {
  transform(value: unknown): ReminderChannel {
    if (typeof value === 'string' && isReminderChannel(value)) return value
    throw new InvalidInputError('REMINDER_CHANNEL_UNKNOWN', 'channel must be email.')
  }
}

import { ApiProperty } from '@nestjs/swagger'
import { IsBoolean, IsNotEmpty } from 'class-validator'
import { REMINDER_CHANNELS, REMINDER_KINDS, type ReminderChannel, type ReminderKind } from '@steuereule/core'

export class SetReminderDto {
  @ApiProperty({ type: Boolean, example: true })
  @IsNotEmpty()
  @IsBoolean()
  enabled!: boolean
}

export class ReminderSettingDto {
  @ApiProperty({ enum: REMINDER_KINDS, example: 'objection-deadline' })
  kind!: ReminderKind

  @ApiProperty({ enum: REMINDER_CHANNELS, example: 'email' })
  channel!: ReminderChannel

  @ApiProperty({ type: Boolean, description: 'True while a consent stands (ADR-0118 §4).' })
  enabled!: boolean
}

export class ReminderSettingsResponseDto {
  @ApiProperty({ type: [ReminderSettingDto], description: 'Every kind on every channel, in a fixed order; off unless switched on.' })
  settings!: ReminderSettingDto[]
}

export class UnsubscribeResponseDto {
  @ApiProperty({ enum: REMINDER_KINDS, description: 'The kind whose e-mail reminder is now off.' })
  kind!: ReminderKind
}

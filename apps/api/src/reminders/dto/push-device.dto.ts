import { ApiProperty } from '@nestjs/swagger'
import { NATIVE_PLATFORMS, type NativePlatform } from '@steuereule/core'
import { IsIn, IsString, Matches, MaxLength } from 'class-validator'

/** A push token: printable ASCII without spaces (APNs: hex, FCM: letters, digits and `:_-`), bounded. */
const TOKEN_SHAPE = /^[\x21-\x7E]+$/

export class RegisterPushDeviceDto {
  @ApiProperty({ type: String, description: 'The APNs device token (iOS) or the FCM registration token (Android).', maxLength: 4096 })
  @IsString()
  @MaxLength(4096)
  @Matches(TOKEN_SHAPE)
  token!: string

  @ApiProperty({ enum: NATIVE_PLATFORMS, example: 'ios' })
  @IsIn(NATIVE_PLATFORMS)
  platform!: NativePlatform
}

export class UnregisterPushDeviceDto {
  @ApiProperty({ type: String, description: 'The token this device registered; sent on sign-out.', maxLength: 4096 })
  @IsString()
  @MaxLength(4096)
  @Matches(TOKEN_SHAPE)
  token!: string
}

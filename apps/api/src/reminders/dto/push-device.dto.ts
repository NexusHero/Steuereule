import { ApiProperty } from '@nestjs/swagger'
import { NATIVE_PLATFORMS, isNativePlatform, type NativePlatform } from '@steuereule/core'
import { IsIn, IsString, MaxLength, registerDecorator, type ValidationArguments, type ValidationOptions } from 'class-validator'
import { isPushToken, isPushTokenOf } from '../push-token.js'

/** The token has the shape of its platform's tokens (`push-token.ts`): APNs hex on iOS, the FCM alphabet on Android. */
function IsPushTokenOfPlatform(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isPushTokenOfPlatform',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'token must be an APNs device token (iOS) or an FCM registration token (Android).', ...options },
      validator: {
        validate: (value: unknown, args: ValidationArguments) => {
          const platform = (args.object as { platform?: unknown }).platform
          return typeof platform === 'string' && isNativePlatform(platform) && isPushTokenOf(platform, value)
        },
      },
    })
}

/** A token of either platform: sign-out names the token only. */
function IsPushToken(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isPushToken',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'token must be an APNs device token or an FCM registration token.', ...options },
      validator: { validate: (value: unknown) => isPushToken(value) },
    })
}

export class RegisterPushDeviceDto {
  @ApiProperty({ type: String, description: 'The APNs device token (iOS, hex) or the FCM registration token (Android).', maxLength: 4096 })
  @IsString()
  @MaxLength(4096)
  @IsPushTokenOfPlatform()
  token!: string

  @ApiProperty({ enum: NATIVE_PLATFORMS, example: 'ios' })
  @IsIn(NATIVE_PLATFORMS)
  platform!: NativePlatform
}

export class UnregisterPushDeviceDto {
  @ApiProperty({ type: String, description: 'The token this device registered; sent on sign-out.', maxLength: 4096 })
  @IsString()
  @MaxLength(4096)
  @IsPushToken()
  token!: string
}

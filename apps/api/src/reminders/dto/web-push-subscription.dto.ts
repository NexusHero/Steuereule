import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsObject, IsString, Matches, MaxLength, ValidateNested } from 'class-validator'
import { isKnownPushServiceEndpoint } from '../web-push-transport.js'
import { registerDecorator, type ValidationOptions } from 'class-validator'

const BASE64URL = /^[A-Za-z0-9_-]+$/

function IsKnownPushServiceEndpoint(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isKnownPushServiceEndpoint',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'endpoint must be an https address of a browser push service.', ...options },
      validator: { validate: (value: unknown) => typeof value === 'string' && isKnownPushServiceEndpoint(value) },
    })
}

export class WebPushKeysDto {
  @ApiProperty({ type: String, description: 'The browser’s public key (base64url).' })
  @IsString()
  @MaxLength(256)
  @Matches(BASE64URL)
  p256dh!: string

  @ApiProperty({ type: String, description: 'The subscription’s auth secret (base64url).' })
  @IsString()
  @MaxLength(64)
  @Matches(BASE64URL)
  auth!: string
}

/** The browser's `PushSubscription.toJSON()`. */
export class RegisterWebPushSubscriptionDto {
  @ApiProperty({ type: String, maxLength: 2048 })
  @IsString()
  @MaxLength(2048)
  @IsKnownPushServiceEndpoint()
  endpoint!: string

  @ApiProperty({ type: WebPushKeysDto })
  @IsObject()
  @ValidateNested()
  @Type(() => WebPushKeysDto)
  keys!: WebPushKeysDto
}

export class UnregisterWebPushSubscriptionDto {
  @ApiProperty({ type: String, maxLength: 2048 })
  @IsString()
  @MaxLength(2048)
  endpoint!: string
}

export class WebPushPublicKeyDto {
  @ApiProperty({ type: String, nullable: true, description: 'The VAPID public key to subscribe with; null while web push is not configured.' })
  publicKey!: string | null
}

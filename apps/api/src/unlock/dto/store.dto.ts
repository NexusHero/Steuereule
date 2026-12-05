import { ApiProperty } from '@nestjs/swagger'
import { NATIVE_PLATFORMS, type NativePlatform, type StoreUnlockTier } from '@steuereule/core'
import { IsIn, IsInt, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator'

const TIERS: readonly StoreUnlockTier[] = ['standard', 'selbststaendig']

export class StoreIntentDto {
  @ApiProperty({ type: Number, example: 2025 })
  @IsInt()
  @Min(2000)
  @Max(2100)
  taxYear!: number

  @ApiProperty({ enum: TIERS, description: 'The tier the year needs; the server refuses another one.' })
  @IsIn(TIERS)
  tier!: StoreUnlockTier
}

export class StoreIntentResponseDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'Hand it to the store as the account token: StoreKit 2 `appAccountToken` (iOS), `obfuscatedAccountId` (Android).' })
  intentId!: string

  @ApiProperty({ type: String, example: 'de.steuereule.unlock.standard', description: 'The store product to buy.' })
  productId!: string
}

export class StorePurchaseDto {
  @ApiProperty({ enum: NATIVE_PLATFORMS })
  @IsIn(NATIVE_PLATFORMS)
  platform!: NativePlatform

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  intentId!: string

  @ApiProperty({ type: String, description: 'iOS: the StoreKit 2 signed transaction (JWS). Android: the Play purchase token.' })
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  transaction!: string
}

export class StorePurchaseResponseDto {
  @ApiProperty({ enum: ['freigeschaltet'], description: 'The year is unlocked, exactly as after a paid Stripe checkout.' })
  status!: 'freigeschaltet'
}

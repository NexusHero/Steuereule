import { ApiProperty } from '@nestjs/swagger'

/** ADR-0117: what the setup screen needs to know about the account's second factor. */
export class SecondFactorStatusDto {
  @ApiProperty({
    type: Boolean,
    example: true,
    description:
      'Whether the account must have a second factor: it signs in with a password. A provider-only account (Google, Apple) is not asked, because the two-factor plugin cannot enrol it.',
  })
  required!: boolean

  @ApiProperty({ type: Boolean, example: false, description: 'Whether the account has TOTP switched on.' })
  enabled!: boolean
}

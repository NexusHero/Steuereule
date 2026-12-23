import { ApiProperty } from '@nestjs/swagger'

export class TransmissionSentDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'When the tax administration accepted the return.' })
  readonly sentAt!: Date

  @ApiProperty({ type: String, description: 'The transfer ticket the tax administration answered with.' })
  readonly transferTicket!: string
}

export class TransmissionStateDto {
  @ApiProperty({ type: Boolean, example: false, description: 'Whether this deployment can file electronically (ADR-0127). Off, the app shows nothing of it and every other route here answers 404.' })
  readonly available!: boolean

  @ApiProperty({ type: Boolean, example: false, description: 'The deployment can only send test cases the tax administration discards (no Hersteller-ID yet).' })
  readonly testOnly!: boolean

  @ApiProperty({ type: TransmissionSentDto, nullable: true, description: 'The transmission of this tax year, once it is sent.' })
  readonly sent!: TransmissionSentDto | null
}

export class TransmissionMessageDto {
  @ApiProperty({ enum: ['fehler', 'hinweis'] })
  readonly severity!: 'fehler' | 'hinweis'

  @ApiProperty({ type: String, description: 'The message in the tax administration’s own words.' })
  readonly text!: string

  @ApiProperty({ type: String, nullable: true, example: 'anlN.kz110', description: 'The field of the filled return the message is about, where it can be traced back.' })
  readonly fieldId!: string | null
}

export class TransmissionCheckDto {
  @ApiProperty({ enum: ['unvollstaendig', 'ok', 'abgelehnt'], description: '`unvollstaendig`: the return itself lacks something, the official check did not run; `abgelehnt`: the official check refused it.' })
  readonly status!: 'unvollstaendig' | 'ok' | 'abgelehnt'

  @ApiProperty({ type: [String], example: ['iban'], description: 'What the return still lacks, in the codes of the printout check. Empty unless `unvollstaendig`.' })
  readonly missing!: readonly string[]

  @ApiProperty({ type: [TransmissionMessageDto], description: 'The messages of the official check: hints on `ok`, errors and hints on `abgelehnt`.' })
  readonly messages!: readonly TransmissionMessageDto[]
}

export class TransmissionResultDto {
  @ApiProperty({ enum: ['gesendet', 'abgelehnt', 'nicht-gesendet'], description: '`abgelehnt`: the official check refused, nothing was sent; `nicht-gesendet`: nothing reached the tax administration, a new attempt may start.' })
  readonly status!: 'gesendet' | 'abgelehnt' | 'nicht-gesendet'

  @ApiProperty({ type: String, required: false }) readonly transferTicket?: string
  @ApiProperty({ type: String, format: 'date-time', required: false }) readonly sentAt?: Date
  @ApiProperty({ type: Boolean, required: false, description: 'A test case the tax administration discards: the year is not filed.' }) readonly testOnly?: boolean
  @ApiProperty({ type: Boolean, required: false, description: 'False: the return is filed, but the ticket and the protocol could not be kept. The app shows the ticket for the user to note; the protocol is not retrievable until the operator has settled the year.' }) readonly recorded?: boolean
  @ApiProperty({ type: [TransmissionMessageDto], required: false }) readonly messages?: readonly TransmissionMessageDto[]
  @ApiProperty({ type: String, required: false }) readonly reason?: string
}

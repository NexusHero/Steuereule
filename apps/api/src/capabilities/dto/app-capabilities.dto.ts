import { ApiProperty } from '@nestjs/swagger'

/** What this deployment offers beyond the core return, independent of any user or year. */
export class AppCapabilitiesDto {
  @ApiProperty({
    description: 'SELBSTSTAENDIGE_ENABLED (ADR-0101 §20): the self-employment path is on. Off, the interview stops „Selbstständig“ at the Gewerbe-Gate.',
    example: true,
    type: Boolean,
  })
  selbststaendig!: boolean

  @ApiProperty({
    description: 'OPS-16: the running tax year by the server clock (Europe/Berlin). The client derives the selectable years and the default year from it; ParseTaxYearPipe accepts up to this year plus one.',
    example: 2026,
    type: Number,
  })
  runningTaxYear!: number

  @ApiProperty({
    description: 'ADR-0115: this deployment has a voice for the owl. On, the app has answers spoken by the server; off, it reads them with the device\'s own voice where there is one.',
    example: false,
    type: Boolean,
  })
  eulenStimme!: boolean

  @ApiProperty({
    description: 'Whether the retrieval of reports from the tax office (Belegabruf, ADR-0121) is set up; off, the app shows nothing of it.',
    example: false,
    type: Boolean,
  })
  belegabruf!: boolean

  @ApiProperty({
    description: 'Whether the return can be filed electronically through ELSTER (ADR-0127), beside the printout; off, the app shows nothing of it.',
    example: false,
    type: Boolean,
  })
  elsterAbgabe!: boolean
}

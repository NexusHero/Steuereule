import { ApiProperty } from '@nestjs/swagger'

export class NoticeRetrievalStateDto {
  @ApiProperty({ type: Boolean, example: false, description: 'Whether this deployment can retrieve the Steuerbescheid electronically (ADR-0128). Off, the app shows nothing of it and the retrieval answers 503.' })
  readonly available!: boolean
}

export class NoticeRetrievalResultDto {
  @ApiProperty({ enum: ['abgeholt', 'nicht-vorhanden'], description: '`nicht-vorhanden`: the tax administration has no Bescheid of the year to hand out yet.' })
  readonly status!: 'abgeholt' | 'nicht-vorhanden'

  @ApiProperty({ type: [String], required: false, example: ['festgesetzteSteuer', 'assessmentDate'], description: 'Fields of the Bescheid that were open and now hold the retrieved value, unconfirmed, with the origin „Vom Finanzamt“.' })
  readonly filled?: readonly string[]

  @ApiProperty({ type: [String], required: false, example: ['erstattung'], description: 'Fields that kept their value; the retrieved one is a proposal on „Prüfen & bestätigen“ (ADR-0111).' })
  readonly proposed?: readonly string[]
}

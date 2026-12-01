import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'

/** The project notes and the situation the owl keeps for the user. */
export class AdvisorNoteDto {
  @ApiProperty({ type: String })
  id!: string

  @ApiProperty({ type: String, example: 'Arbeitszimmer geprüft: lohnt sich nicht, weil kein eigener Raum.' })
  text!: string

  @ApiProperty({ type: String, enum: ['owl', 'user'], description: 'Who wrote the current text.' })
  author!: 'owl' | 'user'

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string
}

export class DeleteAdvisorNoteResponseDto {
  @ApiProperty({ type: Boolean })
  deleted!: true
}

export class AdvisorSituationDto {
  @ApiProperty({ type: String, description: 'The user’s own description of the household’s situation; empty while nothing was written (#501).' })
  text!: string

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  updatedAt!: string | null
}

export class SaveAdvisorSituationDto {
  @ApiProperty({ type: String, maxLength: 1500, description: 'Empty clears the description.' })
  @IsString()
  @MaxLength(3000)
  text!: string
}

export class SaveAdvisorNoteDto {
  @ApiProperty({ type: String, maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  text!: string
}

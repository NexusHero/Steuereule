import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'

/** Request body for `POST /v1/steuerjahre/{jahr}/interview/antworten`. */
export class PostAnswerDto {
  @ApiProperty({
    type: String,
    example: 'job',
    description: 'A question or gate id from the graph (packages/core/src/interview.ts) — validated server-side.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  questionId!: string

  @ApiProperty({ ...moneyUnit('catalog'),
    type: String,
    example: 'Angestellt',
    description: "The answer value — validated server-side against this step's own allowed set.",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  value!: string
}

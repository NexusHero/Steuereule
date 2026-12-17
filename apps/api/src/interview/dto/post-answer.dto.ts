import type { InterviewValue } from '../interview-answer.repository.js'
import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator'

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
    type: Object,
    oneOf: [{ type: 'string' }, { type: 'integer' }],
    example: 'Angestellt',
    description: "The answer value — validated server-side against this step's own allowed set.",
  })
  @ValidateIf((dto: PostAnswerDto) => typeof dto.value !== 'number')
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  value!: InterviewValue
}

import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsBoolean, IsInt, IsNotEmpty, Max, Min } from 'class-validator'

/** The most one call may add: the client sends what it counted since its last call, at most every few minutes. */
export const MAX_MINUTES_PER_CALL = 5

export class AddActiveTimeDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: MAX_MINUTES_PER_CALL, example: 1, description: 'Active minutes counted since the last call.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MINUTES_PER_CALL)
  minutes!: number
}

export class SetActiveTimeTrackingDto {
  @ApiProperty({ type: Boolean, example: false })
  @IsNotEmpty()
  @IsBoolean()
  tracking!: boolean
}

export class ActiveTimeYearDto {
  @ApiProperty({ type: Number, example: 2026 })
  year!: number

  @ApiProperty({ type: Number, example: 95 })
  minutes!: number
}

export class ActiveTimeResponseDto {
  @ApiProperty({ type: Boolean, example: true, description: 'Whether active time is counted (ADR-0126 §6): only after the user read the notice and did not object.' })
  tracking!: boolean

  @ApiProperty({ type: Boolean, example: true, description: 'Whether the user has answered the notice about the counting. Before the answer nothing is counted and the app shows the notice.' })
  informed!: boolean

  @ApiProperty({ type: [ActiveTimeYearDto] })
  years!: ActiveTimeYearDto[]
}

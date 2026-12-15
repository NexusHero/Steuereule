import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsOptional, Min } from 'class-validator'

/** LStB Zeile 24 a–c (ADR-0090): optional, null = not entered. */
export class LstbSubsidiesDto {
  @ApiProperty({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 5072,
    description: 'Zeile 24 a–c: steuerfreie Arbeitgeberzuschüsse zur Kranken- und Pflegeversicherung, zusammen, ganze Euro.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschuesseKvPv!: number | null
}

/** What the mask sends for Zeile 24: the whole line, or its health part (24a or 24b) to which the app adds 24c. */
export class SetLstbSubsidiesDto {
  @ApiPropertyOptional({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 5072,
    description: 'Zeile 24 a–c zusammen, ganze Euro; null = nicht eingetragen.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschuesseKvPv?: number | null

  @ApiPropertyOptional({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 4762,
    description: 'Zeile 24a oder 24b: der Zuschuss zur Krankenversicherung, ganze Euro; die App rechnet Zeile 24c dazu. null = nicht eingetragen.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschussKv?: number | null
}

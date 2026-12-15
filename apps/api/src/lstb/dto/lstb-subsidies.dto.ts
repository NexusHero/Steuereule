import type { Cents } from '@steuereule/core'
import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsOptional, Min } from 'class-validator'

/** LStB Zeile 24 a–c (ADR-0090): optional, null = not entered. */
export class LstbSubsidiesDto {
  @ApiProperty({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 5072,
    description: 'Zeile 24 a–c: steuerfreie Arbeitgeberzuschüsse zur Kranken- und Pflegeversicherung, zusammen, Euro mit Cent.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschuesseKvPv!: Cents | null
}

/** What the mask sends for Zeile 24: the whole line, or its health part (24a or 24b) to which the app adds 24c. */
export class SetLstbSubsidiesDto {
  @ApiPropertyOptional({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 5072,
    description: 'Zeile 24 a–c zusammen, Euro mit Cent; null = nicht eingetragen.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschuesseKvPv?: Cents | null

  @ApiPropertyOptional({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 4762,
    description: 'Zeile 24a oder 24b: der Zuschuss zur Krankenversicherung, Euro mit Cent; die App rechnet Zeile 24c dazu. null = nicht eingetragen.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschussKv?: Cents | null
}

import { Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'
import { CERTIFICATE_LIMIT, type Cents, type DepotOwner } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'

export class CertificateDto {
  @ApiProperty({ type: String, required: false, description: 'Optional reference to an own receipt of the same year.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[a-zA-Z0-9_-]+$/)
  receiptId?: string

  @ApiProperty({ type: String, description: 'Unique short bank or statement label within this tax year.' })
  @IsString()
  @MaxLength(80)
  @Matches(/^[^\r\n]+$/)
  name!: string

  @ApiProperty({ enum: ['A', 'B', 'gemeinsam'] })
  @IsIn(['A', 'B', 'gemeinsam'])
  inhaber!: DepotOwner

  @ApiProperty(moneyCount('cent'))
  @IsInt()
  @Min(0)
  kapitalertraege!: Cents

  @ApiProperty(moneyCount('cent'))
  @IsInt()
  @Min(0)
  sparerPauschbetrag!: Cents

  @ApiProperty(moneyCount('cent'))
  @IsInt()
  @Min(0)
  kapitalertragsteuer!: Cents

  @ApiProperty(moneyCount('cent'))
  @IsInt()
  @Min(0)
  solidaritaetszuschlag!: Cents

  @ApiProperty(moneyCount('cent'))
  @IsInt()
  @Min(0)
  kirchensteuer!: Cents
}

export class ReplaceCertificatesDto {
  @ApiProperty({ type: [CertificateDto], maxItems: CERTIFICATE_LIMIT })
  @IsArray()
  @ArrayMaxSize(CERTIFICATE_LIMIT)
  @ValidateNested({ each: true })
  @Type(() => CertificateDto)
  certificates!: CertificateDto[]
}

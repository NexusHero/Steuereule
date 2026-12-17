import { assertAcquisitionDate } from './acquisition-date.js'
import { Inject, Injectable } from '@nestjs/common'
import { InvalidInputError, NotFoundError } from '../common/domain-error.js'
import {
  deserializeRentalField,
  asCents, WHOLE_EURO, type Cents,
  isIsoDate,
  gatedIncomeTypes,
  isValidRentalAmount,
  classifyRental,
  serializeRentalField,
  rentalPropertyFactsCents,
  rentalStatusCents,
  type Answers,
  type RentalFieldId,
  type RentalFieldState,
  immediatelyDeductibleRepairsCents,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import {
  INTERVIEW_ANSWER_REPOSITORY,
  type InterviewAnswerRepository,
} from '../interview/interview-answer.repository.js'
import { RENTAL_REPOSITORY, type RentalCell, type RentalAttributes, type RentalObjectRecord, type RentalRepository } from './rental.repository.js'
import type { PutRentalFieldDto, RentalFieldDto } from './dto/rental-field.dto.js'
import type { PutRentalAddressDto } from './dto/rental-address.dto.js'
import type {
  RentalClassificationDto,
  RentalPropertyDto,
  RentalPropertyFactsDto,
  RentalResponseDto,
  RentalStatusDto,
} from './dto/rental-response.dto.js'
import { answersFrom } from '../interview/answers.js'
import { interviewOptions } from '../config/self-employment.js'

function amountState(value: RentalCell): RentalFieldState<Cents> {
  if (value === null) return { kind: 'offen' }
  return value === 'unklar' ? { kind: 'unklar' } : { kind: 'erfasst', value }
}

function dataFromRecord(record: RentalObjectRecord) {
  return {
    id: record.id,
    taxYear: record.taxYear,
    acquisitionDate: record.anschaffungsdatum ?? null,
    mieteinnahmen: amountState(record.mieteinnahmen),
    anschaffungskosten: amountState(record.anschaffungskosten),
    baujahr: deserializeRentalField(record.baujahr),
    werbungskosten: amountState(record.werbungskosten),
    deductibleRepairsEur: immediatelyDeductibleRepairsCents({
      repairs: record.erhaltungsaufwand ?? [],
      acquiredOn: record.anschaffungsdatum ?? null,
      buildingCostEur: typeof record.anschaffungskosten === 'number' ? record.anschaffungskosten : asCents(0),
      taxYear: record.taxYear,
    }),
  }
}

function stateFromDto(field: RentalFieldId, dto: PutRentalFieldDto): RentalFieldState {
  if (dto.kind === 'offen') return { kind: 'offen' }
  if (dto.kind === 'unklar') return { kind: 'unklar' }
  if (dto.value === undefined || !isValidRentalAmount(dto.value)) {
    throw new InvalidInputError('FIELD_VALUE_INVALID', 'kind "erfasst" requires a non-negative integer `wert`.')
  }
  if (field !== 'baujahr' && dto.value % WHOLE_EURO !== 0) {
    throw new InvalidInputError('FIELD_VALUE_INVALID', 'Rental amounts must be whole euros (multiples of 100 cents).')
  }
  return { kind: 'erfasst', value: dto.value }
}

function toFieldDto(state: RentalFieldState): RentalFieldDto {
  switch (state.kind) {
    case 'offen':
      return { kind: 'offen' }
    case 'unklar':
      return { kind: 'unklar' }
    case 'erfasst':
      return { kind: 'erfasst', value: state.value }
  }
}

function propertyToDto(record: RentalObjectRecord): RentalPropertyDto {
  const data = dataFromRecord(record)
  const facts = rentalPropertyFactsCents(data)
  const factsDto: RentalPropertyFactsDto = {
    einnahmen: facts.einnahmen,
    werbungskosten: facts.werbungskosten,
    depreciation: facts.depreciation,
    openItems: facts.openItems,
  }
  return {
    id: data.id,
    mieteinnahmen: toFieldDto(data.mieteinnahmen),
    anschaffungskosten: toFieldDto(data.anschaffungskosten),
    baujahr: toFieldDto(data.baujahr),
    werbungskosten: toFieldDto(data.werbungskosten),
    strasse: record.strasse ?? null,
    hausnummer: record.hausnummer ?? null,
    plz: record.plz ?? null,
    city: record.city ?? null,
    livingArea: record.livingArea ?? null,
    depreciationStatement: record.depreciationStatement ?? null,
    depreciationAsLastYear: record.depreciationAsLastYear ?? null,
    umlagen: record.umlagen ?? null,
    schuldzinsen: record.schuldzinsen ?? null,
    einheiten: record.einheiten ?? null,
    anteilA: record.anteilA ?? null,
    propertyKey: record.propertyKey ?? record.id,
    anschaffungsdatum: record.anschaffungsdatum ?? null,
    erhaltungsaufwand: record.erhaltungsaufwand ?? [],
    facts: factsDto,
  }
}

/**
 * The object's further facts as stored (ADR-0099 §8): a purchase cannot lie after the tax year it is let
 * in, and a repair of the year is dated within it.
 */
function attributesFrom(dto: PutRentalAddressDto, taxYear: number): RentalAttributes {
  const { anschaffungsdatum, erhaltungsaufwand, ...rest } = dto
  const attributes: RentalAttributes = { ...rest }
  if (anschaffungsdatum !== undefined) {
    assertAcquisitionDate(anschaffungsdatum, taxYear)
    attributes.anschaffungsdatum = anschaffungsdatum
  }
  if (erhaltungsaufwand !== undefined) {
    const repairs = erhaltungsaufwand.map((r) => {
      if (!Number.isSafeInteger(r.betrag) || r.betrag < 0 || r.betrag % WHOLE_EURO !== 0) throw new InvalidInputError('FIELD_VALUE_INVALID', 'erhaltungsaufwand.betrag must be whole euros, 0 or more.')
      const datum = r.datum ?? null
      if (datum !== null && (!isIsoDate(datum) || Number(datum.slice(0, 4)) !== taxYear)) {
        throw new InvalidInputError('FIELD_VALUE_INVALID', 'erhaltungsaufwand.datum must be an ISO date within the tax year.')
      }
      return { betrag: r.betrag, datum }
    })
    attributes.erhaltungsaufwand = repairs
  }
  return attributes
}

/** Application logic for the Vermietung guided mask + fold. */
@Injectable()
export class RentalService {
  constructor(
    @Inject(RENTAL_REPOSITORY) private readonly repository: RentalRepository,
    @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly interviewRepository: InterviewAnswerRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  private async answers(userId: string, taxYear: number): Promise<Answers> {
    const rows = await this.interviewRepository.findAllForUserAndYear(userId, taxYear)
    return answersFrom(rows)
  }

  private async toResponse(userId: string, taxYear: number, records: RentalObjectRecord[]): Promise<RentalResponseDto> {
    const answers = await this.answers(userId, taxYear)
    const gated = gatedIncomeTypes(answers, interviewOptions())
    const classification: RentalClassificationDto = classifyRental(answers['vermietung-art'])

    const properties = records.map((record) => dataFromRecord(record))
    const status = rentalStatusCents(properties, gated)

    const statusDto: RentalStatusDto =
      status.kind === 'bestimmt'
        ? {
            kind: 'bestimmt',
            einnahmen: status.einnahmen,
            vorsorgeaufwand: status.vorsorgeaufwand,
            anrechnung: status.anrechnung,
            werbungskosten: status.werbungskosten,
            depreciation: status.depreciation,
            openItems: status.openItems,
            conflicts: status.conflicts,
          }
        : {
            kind: 'offen',
            einnahmen: status.einnahmen,
            vorsorgeaufwand: status.vorsorgeaufwand,
            anrechnung: status.anrechnung,
            werbungskosten: status.werbungskosten,
            depreciation: status.depreciation,
            openItems: status.openItems,
            conflicts: status.conflicts,
            gated: [...status.gated],
          }

    return {
      classification,
      properties: records.map(propertyToDto),
      status: statusDto,
    }
  }

  async getState(userId: string, taxYear: number): Promise<RentalResponseDto> {
    const records = await this.repository.listForUserAndYear(userId, taxYear)
    if (records.length > 0) {
      await this.auditService.append({ userId, action: 'READ', resource: 'vermietung' })
    }
    return this.toResponse(userId, taxYear, records)
  }

  async createProperty(userId: string, taxYear: number): Promise<RentalResponseDto> {
    await this.repository.create(userId, taxYear)
    const records = await this.repository.listForUserAndYear(userId, taxYear)
    return this.toResponse(userId, taxYear, records)
  }

  async setField(userId: string, taxYear: number, propertyId: string, field: RentalFieldId, dto: PutRentalFieldDto): Promise<RentalResponseDto> {
    const state = stateFromDto(field, dto)
    const record = field === 'baujahr'
      ? await this.repository.setField(userId, taxYear, propertyId, field, serializeRentalField(state))
      : await this.repository.setField(userId, taxYear, propertyId, field, state.kind === 'erfasst' ? asCents(state.value) : state.kind === 'unklar' ? 'unklar' : null)
    if (record === null) {
      throw new NotFoundError('VERMIETUNGSOBJEKT_NOT_FOUND', 'No such Vermietungsobjekt for this account and tax year.')
    }
    const records = await this.repository.listForUserAndYear(userId, taxYear)
    return this.toResponse(userId, taxYear, records)
  }

  async setAddress(
    userId: string,
    taxYear: number,
    propertyId: string,
    dto: PutRentalAddressDto,
  ): Promise<RentalResponseDto> {
    const record = await this.repository.setAddress(userId, taxYear, propertyId, attributesFrom(dto, taxYear))
    if (record === null) {
      throw new NotFoundError('VERMIETUNGSOBJEKT_NOT_FOUND', 'No such Vermietungsobjekt for this account and tax year.')
    }
    const records = await this.repository.listForUserAndYear(userId, taxYear)
    return this.toResponse(userId, taxYear, records)
  }
}

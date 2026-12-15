import { Inject, Injectable } from '@nestjs/common'
import { InvalidInputError } from '../common/domain-error.js'
import {
  EMPTY_PENSION,
  deserializePensionField,
  gatedIncomeTypes,
  isValidPensionAmount,
  isPensionType,
  asCents, type Cents, WHOLE_EURO, calculate, pensionInCents,
  serializePensionField,
  type Answers,
  type Item,
  type PensionData,
  type PensionFieldId,
  type PensionFieldState,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import {
  INTERVIEW_ANSWER_REPOSITORY,
  type InterviewAnswerRepository,
} from '../interview/interview-answer.repository.js'
import { PENSION_REPOSITORY, type PensionRecord, type PensionRepository } from './pension.repository.js'
import type { PutPensionFieldDto, PensionFieldDto } from './dto/pension-field.dto.js'
import type { PutPensionKindDto } from './dto/pension-kind.dto.js'
import type { PensionItemDto, PensionResponseDto, PensionStatusDto } from './dto/pension-response.dto.js'
import { interviewOptions } from '../config/self-employment.js'

function amountState(value: PensionRecord['jahresbetrag']): PensionFieldState<Cents> {
  if (value === null) return { kind: 'offen' }
  return value === 'unklar' ? { kind: 'unklar' } : { kind: 'erfasst', value }
}

export function pensionDataFromRecord(record: PensionRecord | null): PensionData<Cents> {
  if (record === null) return EMPTY_PENSION
  return {
    kind: record.rentenart !== null && isPensionType(record.rentenart) ? record.rentenart : null,
    jahresbetrag: amountState(record.jahresbetrag),
    rentenbeginnJahr: deserializePensionField(record.rentenbeginnJahr),
    rentenfreibetrag: amountState(record.rentenfreibetrag ?? null),
    alterBeiRentenbeginn: deserializePensionField(record.alterBeiRentenbeginn),
  }
}

function stateFromDto(dto: PutPensionFieldDto): PensionFieldState {
  if (dto.kind === 'offen') return { kind: 'offen' }
  if (dto.kind === 'unklar') return { kind: 'unklar' }
  if (dto.value === undefined || !isValidPensionAmount(dto.value)) {
    throw new InvalidInputError('FIELD_VALUE_INVALID', 'kind "erfasst" requires a non-negative integer `wert`.')
  }
  return { kind: 'erfasst', value: dto.value }
}

function toFieldDto(state: PensionFieldState): PensionFieldDto {
  switch (state.kind) {
    case 'offen':
      return { kind: 'offen' }
    case 'unklar':
      return { kind: 'unklar' }
    case 'erfasst':
      return { kind: 'erfasst', value: state.value }
  }
}

function itemToDto(items: Item & { amount: Cents }): PensionItemDto {
  const source = items.source
  return {
    id: items.id,
    amount: items.amount,
    provenance: source.kind === 'regel' ? source.rule : 'eingabe',
  }
}

/** Application logic for the Rentner guided mask + fold. */
@Injectable()
export class PensionService {
  constructor(
    @Inject(PENSION_REPOSITORY) private readonly repository: PensionRepository,
    @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly interviewRepository: InterviewAnswerRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  private async answers(userId: string, taxYear: number): Promise<Answers> {
    const rows = await this.interviewRepository.findAllForUserAndYear(userId, taxYear)
    const answers: Record<string, string> = {}
    for (const row of rows) answers[row.questionId] = row.value
    return answers as Answers
  }

  private async toResponse(userId: string, taxYear: number, record: PensionRecord | null): Promise<PensionResponseDto> {
    const data = pensionDataFromRecord(record)
    const answers = await this.answers(userId, taxYear)
    const gated = gatedIncomeTypes(answers, interviewOptions())

    const coreItems = pensionInCents(data, taxYear)
    const items: PensionItemDto[] = coreItems === null ? [] : [itemToDto(coreItems)]
    const status = calculate({ items: coreItems ? [coreItems] : [], openItems: coreItems ? 0 : 1, conflicts: [], gated })

    const statusDto: PensionStatusDto =
      status.kind === 'bestimmt'
        ? { kind: 'bestimmt', einnahmen: asCents(status.einnahmen), vorsorgeaufwand: asCents(status.vorsorgeaufwand), anrechnung: asCents(status.anrechnung) }
        : {
            kind: 'offen',
            einnahmen: asCents(status.einnahmen),
            vorsorgeaufwand: asCents(status.vorsorgeaufwand),
            anrechnung: asCents(status.anrechnung),
            openItems: status.openItems,
            conflicts: status.conflicts,
            gated: [...status.gated],
          }

    return {
      kind: data.kind,
      jahresbetrag: toFieldDto(data.jahresbetrag),
      rentenbeginnJahr: toFieldDto(data.rentenbeginnJahr),
      rentenfreibetrag: toFieldDto(data.rentenfreibetrag ?? { kind: 'offen' }),
      alterBeiRentenbeginn: toFieldDto(data.alterBeiRentenbeginn),
      items,
      status: statusDto,
    }
  }

  async getState(userId: string, taxYear: number): Promise<PensionResponseDto> {
    const record = await this.repository.findForUserAndYear(userId, taxYear)
    if (record !== null) {
      await this.auditService.append({ userId, action: 'READ', resource: 'rente' })
    }
    return this.toResponse(userId, taxYear, record)
  }

  async setField(userId: string, taxYear: number, field: PensionFieldId, dto: PutPensionFieldDto): Promise<PensionResponseDto> {
    const state = stateFromDto(dto)
    if (field === 'jahresbetrag' || field === 'rentenfreibetrag') {
      if (state.kind === 'erfasst' && (!Number.isSafeInteger(state.value) || state.value % WHOLE_EURO !== 0)) {
        throw new InvalidInputError('FIELD_VALUE_INVALID', 'The pension amount must be in whole-euro steps.')
      }
      const amount = state.kind === 'erfasst' ? asCents(state.value) : state.kind === 'unklar' ? 'unklar' : null
      return this.toResponse(userId, taxYear, await this.repository.setField(userId, taxYear, field, amount))
    }
    const next = await this.repository.setField(userId, taxYear, field, serializePensionField(state))
    return this.toResponse(userId, taxYear, next)
  }

  async setPensionKind(userId: string, taxYear: number, dto: PutPensionKindDto): Promise<PensionResponseDto> {
    const kind = dto.kind ?? null
    if (kind !== null && !isPensionType(kind)) {
      throw new InvalidInputError('RENTENART_UNKNOWN', 'art must be one of the five Rentenarten, or null.')
    }
    const record = await this.repository.setPensionKind(userId, taxYear, kind)
    return this.toResponse(userId, taxYear, record)
  }
}

import { isLocalProductionStack } from '../common/run-locality.js'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InvalidInputError } from '../common/domain-error.js'
import {
  aggregateCertificates, type BankCertificate,
  EMPTY_CAPITAL,
  asCents, type Cents, WHOLE_EURO,
  gatedIncomeTypes,
  capitalCheckInCents,
  isWithheldCapitalTax,
  capitalAsCoreLineItem,
  capitalStatus,
  classifyCapitalDepot,
  type Answers,
  type CalculationStatus,
  type MostFavourableCheck as GuenstigerpruefungKern,
  mandatoryCapitalFields,
  type CapitalData,
  type CapitalFieldId,
  type CapitalFieldState,
  type CapitalDepotClassification,
  type ChurchTaxFactor,
  type Item,
} from '@steuereule/core'
import { couplingVisibleTo } from '../link/partner-consent.js'
import { PARTNER_COUPLING_REPOSITORY, type PartnerCouplingRepository } from '../link/link.repository.js'
import { AuditService } from '../audit/audit.service.js'
import {
  INTERVIEW_ANSWER_REPOSITORY,
  type InterviewAnswerRepository,
} from '../interview/interview-answer.repository.js'
import { HOUSEHOLD_ESTIMATE, type HouseholdEstimate } from './household-estimate.port.js'
import { TAX_YEAR_REPOSITORY, type TaxYearRepository } from '../tax-year/tax-year.repository.js'
import { CAPITAL_DRAFTS, type CapitalDrafts, CAPITAL_REPOSITORY, type CapitalRecord, type CapitalRepository } from './capital.repository.js'
import type { PutCapitalFieldDto, CapitalFieldDto } from './dto/capital-field.dto.js'
import type { DepotClassificationDto, CapitalItemDto, CapitalResponseDto, CapitalStatusDto } from './dto/capital-response.dto.js'
import type { MostFavourableCheckDto, MostFavourableCheckSourceDto } from './dto/most-favourable-check-response.dto.js'
import type { UncertaintyDto } from '../common/dto/uncertainty.dto.js'
import { answersFrom } from '../interview/answers.js'
import { interviewOptions } from '../config/self-employment.js'

function fromCell(value: CapitalRecord['kapitalertraege']): CapitalFieldState<Cents> {
  if (value === null) return { kind: 'offen' }
  return value === 'unklar' ? { kind: 'unklar' } : { kind: 'erfasst', value }
}

function dataFromRecord(record: CapitalRecord | null): CapitalData<Cents> {
  if (record === null) return EMPTY_CAPITAL
  return {
    kapitalertraege: fromCell(record.kapitalertraege),
    sparerPauschbetrag: fromCell(record.sparerPauschbetrag),
    kapitalertragsteuer: fromCell(record.kapitalertragsteuer),
    solidaritaetszuschlag: fromCell(record.solidaritaetszuschlag),
    kirchensteuer: fromCell(record.kirchensteuer),
  }
}

function stateFromDto(field: CapitalFieldId, dto: PutCapitalFieldDto): CapitalFieldState<Cents> {
  if (dto.kind === 'offen') return { kind: 'offen' }
  if (dto.kind === 'unklar') return { kind: 'unklar' }
  if (dto.value === undefined || !Number.isSafeInteger(dto.value) || dto.value < 0) {
    throw new InvalidInputError('FIELD_VALUE_INVALID', 'The recorded amount must be non-negative with at most two decimal places.')
  }
  if (!isWithheldCapitalTax(field) && dto.value % WHOLE_EURO !== 0) {
    throw new InvalidInputError('FIELD_VALUE_INVALID', 'Capital gains and the saver allowance require whole euros (multiples of 100 cents).')
  }
  return { kind: 'erfasst', value: dto.value }
}

function toFieldDto(state: CapitalFieldState<Cents>): CapitalFieldDto {
  switch (state.kind) {
    case 'offen':
      return { kind: 'offen' }
    case 'unklar':
      return { kind: 'unklar' }
    case 'erfasst':
      return { kind: 'erfasst', value: state.value }
  }
}

function depotZuDto(classification: CapitalDepotClassification): DepotClassificationDto {
  switch (classification.kind) {
    case 'deutscher-broker':
      return { kind: 'deutscher-broker' }
    case 'auslaendischer-broker':
      return { kind: 'auslaendischer-broker' }
    case 'krypto':
      return { kind: 'krypto' }
    case 'unbekannt':
      return { kind: 'unbekannt' }
  }
}

function itemToDto(items: Item): CapitalItemDto {
  const source = items.source
  return {
    id: items.id,
    amount: asCents(items.amount),
    provenance: source.kind === 'regel' ? source.rule : 'eingabe',
  }
}

function statusToDto(status: CalculationStatus): CapitalStatusDto {
  if (status.kind === 'bestimmt') {
    return { kind: 'bestimmt', einnahmen: asCents(status.einnahmen), vorsorgeaufwand: asCents(status.vorsorgeaufwand), anrechnung: asCents(status.anrechnung) }
  }
  return {
    kind: 'offen',
    einnahmen: asCents(status.einnahmen),
    vorsorgeaufwand: asCents(status.vorsorgeaufwand),
    anrechnung: asCents(status.anrechnung),
    openItems: status.openItems,
    conflicts: status.conflicts,
    gated: [...status.gated],
  }
}

function mostFavourableCheckToDto(result: GuenstigerpruefungKern<Cents>, estimateTreatment: 'abgeltung' | 'quelle'): MostFavourableCheckDto {
  const uncertainty: UncertaintyDto =
    result.uncertainty.kind === 'bestimmt'
      ? { kind: 'bestimmt', upperLimit: result.uncertainty.upperLimit }
      : { kind: 'unbestimmt', reason: result.uncertainty.reason }
  const provenance: MostFavourableCheckSourceDto = {
    kapitalertraege: result.provenance.kapitalertraege,
    remainingZvE: result.provenance.remainingZvE,
    saversAllowance: result.provenance.saversAllowance,
    assessmentType: result.provenance.assessmentType,
    components: [...result.provenance.components],
    ...(result.provenance.remainingZvEFrom === undefined ? {} : { remainingZvEFrom: result.provenance.remainingZvEFrom }),
  }
  switch (result.statement) {
    case 'eindeutig':
      return {
        kind: 'eindeutig',
        recommendation: result.recommendation,
        flatRateTax: result.flatRateTax,
        personal: result.personal,
        delta: result.delta,
        uncertainty,
        provenance,
        estimateTreatment,
      }
    case 'zu-knapp':
      return { kind: 'zu-knapp', flatRateTax: result.flatRateTax, personal: result.personal, delta: result.delta, uncertainty, provenance, estimateTreatment }
    case 'unbestimmt':
      return { kind: 'unbestimmt', flatRateTax: result.flatRateTax, personal: result.personal, delta: result.delta, uncertainty, provenance, estimateTreatment }
  }
}

export function bankRegisterEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.BANK_CERTIFICATES_ENABLED === 'true' || env.NODE_ENV !== 'production' || isLocalProductionStack(env)
}

/** Application logic for the Kapital guided mask + depot-Einordnung + the § 32d Abs. 6 Günstigerprüfung. */
@Injectable()
export class CapitalService {
  constructor(
    @Inject(CAPITAL_REPOSITORY) private readonly repository: CapitalRepository,
    @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly interviewRepository: InterviewAnswerRepository,
    @Inject(TAX_YEAR_REPOSITORY) private readonly taxYearRepository: TaxYearRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(HOUSEHOLD_ESTIMATE) private readonly estimates: HouseholdEstimate,
    @Inject(PARTNER_COUPLING_REPOSITORY) private readonly coupling?: PartnerCouplingRepository,
    @Optional() @Inject(CAPITAL_DRAFTS) private readonly drafts?: CapitalDrafts,
  ) {}

  private async answers(userId: string, taxYear: number): Promise<Answers> {
    const rows = await this.interviewRepository.findAllForUserAndYear(userId, taxYear)
    return answersFrom(rows)
  }

  private async toResponse(userId: string, taxYear: number, record: CapitalRecord | null): Promise<CapitalResponseDto> {
    const data = dataFromRecord(record)
    const answers = await this.answers(userId, taxYear)
    const gated = gatedIncomeTypes(answers, interviewOptions())
    const depot = classifyCapitalDepot(answers['kap-depot'])

    const coreItems = capitalAsCoreLineItem(data)
    const items: CapitalItemDto[] = coreItems === null ? [] : [itemToDto(coreItems)]
    const status = capitalStatus(data, gated)

    return {
      kapitalertraege: toFieldDto(data.kapitalertraege),
      sparerPauschbetrag: toFieldDto(data.sparerPauschbetrag),
      kapitalertragsteuer: toFieldDto(data.kapitalertragsteuer),
      solidaritaetszuschlag: toFieldDto(data.solidaritaetszuschlag),
      kirchensteuer: toFieldDto(data.kirchensteuer),
      requiredFields: [...mandatoryCapitalFields(depot.kind)],
      depot: depotZuDto(depot),
      items,
      status: statusToDto(status),
      inhaber: record?.inhaber ?? null,
      ...(!bankRegisterEnabled() ? { bankRegisterEnabled: false } : {}),
      ...(record?.certificates?.length ? { certificates: record.certificates } : {}),
    }
  }

  async getState(userId: string, taxYear: number): Promise<CapitalResponseDto> {
    const record = await this.repository.findForUserAndYear(userId, taxYear)
    if (record !== null) {
      await this.auditService.append({ userId, action: 'READ', resource: 'kapital' })
    }
    return this.toResponse(userId, taxYear, record)
  }

  async replaceCertificates(userId: string, taxYear: number, rows: BankCertificate[]): Promise<CapitalResponseDto> {
    if (!bankRegisterEnabled()) throw new InvalidInputError('FIELD_VALUE_INVALID', 'Die Bankliste ist noch nicht freigeschaltet.')
    const amounts = aggregateCertificates(rows)
    if (!amounts) throw new InvalidInputError('FIELD_VALUE_INVALID', 'Prüfe die Namen der Banken und die Beträge.')
    const joint = rows.some(row => row.inhaber !== 'A')
    const visible = this.coupling ? couplingVisibleTo(await this.coupling.findByUserAndYear(userId, taxYear), userId) : null
    if (visible?.filingType === 'zusammen' && visible.personAUserId !== userId) {
      throw new InvalidInputError('FIELD_VALUE_INVALID', 'Die gemeinsame Bankliste wird im Konto von Person A geführt.')
    }
    if (joint && (visible?.filingType !== 'zusammen' || visible.personBWithheld)) {
      throw new InvalidInputError('FIELD_VALUE_INVALID', 'Wähle für Person B zuerst die gemeinsame Veranlagung und prüfe die Zustimmung.')
    }
    const current = await this.repository.findForUserAndYear(userId, taxYear)
    if (!rows.length && !current?.certificates?.length) return this.toResponse(userId, taxYear, current)
    const depot = classifyCapitalDepot((await this.answers(userId, taxYear))['kap-depot'])
    if (rows.length && depot.kind !== 'deutscher-broker') throw new InvalidInputError('FIELD_VALUE_INVALID', 'Wähle zuerst einen deutschen Broker aus.')
    const amountsOrEmpty = rows.length ? amounts.total : {
      kapitalertraege: null, sparerPauschbetrag: null, kapitalertragsteuer: null, solidaritaetszuschlag: null, kirchensteuer: null,
    }
    const first = rows[0]?.inhaber ?? null
    const saved = await this.repository.replaceCertificates({
      userId, taxYear, certificates: rows, inhaber: rows.every(row => row.inhaber === first) ? first : null, ...amountsOrEmpty,
    })
    if (rows.length) await this.drafts?.supersedeAnnualDrafts(userId, taxYear)
    return this.toResponse(userId, taxYear, saved)
  }

  async setField(userId: string, taxYear: number, field: CapitalFieldId, dto: PutCapitalFieldDto): Promise<CapitalResponseDto> {
    const state = stateFromDto(field, dto)
    const amount = state.kind === 'erfasst' ? state.value : state.kind === 'unklar' ? 'unklar' : null
    const next = await this.repository.setField(userId, taxYear, field, amount)
    return this.toResponse(userId, taxYear, next)
  }

  async setOwner(userId: string, taxYear: number, inhaber: 'A' | 'B' | 'gemeinsam'): Promise<CapitalResponseDto> {
    const next = await this.repository.setOwner(userId, taxYear, inhaber)
    return this.toResponse(userId, taxYear, next)
  }

  async getMostFavourableCheck(
    userId: string,
    taxYear: number,
    churchTaxFactor: ChurchTaxFactor,
  ): Promise<MostFavourableCheckDto | null> {
    const record = await this.taxYearRepository.findByUserAndYear(userId, taxYear)
    if (!record) return null

    const [capitalRecord, interviewRows] = await Promise.all([
      this.repository.findForUserAndYear(userId, taxYear),
      this.interviewRepository.findAllForUserAndYear(userId, taxYear),
    ])

    if (capitalRecord !== null) await this.auditService.append({ userId, action: 'READ', resource: 'guenstigerpruefung' })
    const answers = answersFrom(interviewRows)
    const depot = classifyCapitalDepot(answers['kap-depot'])
    const data = dataFromRecord(capitalRecord)

    if (depot.kind === 'auslaendischer-broker') {
      return { kind: 'nicht-anwendbar', reason: 'keine-abgeltung-einbehalten' }
    }
    if (depot.kind === 'krypto') {
      return { kind: 'nicht-anwendbar', reason: 'krypto-gegated' }
    }
    if (depot.kind === 'unbekannt') {
      return { kind: 'nicht-anwendbar', reason: 'kap-depot-nicht-beantwortet' }
    }
    if (data.kapitalertraege.kind !== 'erfasst') {
      return { kind: 'nicht-anwendbar', reason: 'keine-kapitalertraege' }
    }

    // The other income is the household's as the Cockpit estimates it: a couple's joint taxable income,
    // a Swiss wage, a pension — with its tariff and its § 32b income. Without an estimate, no number.
    const estimate = await this.estimates.getState(userId, taxYear)
    if (estimate.kind === 'offen') return { kind: 'nicht-anwendbar', reason: 'schaetzung-offen', missing: [...estimate.missing] }
    if (estimate.kind === 'nicht-moeglich') return { kind: 'nicht-anwendbar', reason: 'schaetzung-nicht-moeglich', estimateReason: estimate.reason }

    const joint = estimate.jointAssessment === true
    const result = capitalCheckInCents({
      kapitalertraege: data.kapitalertraege.value,
      year: taxYear,
      assessmentType: joint ? 'zusammen' : 'einzel',
      taxableIncome: estimate.taxableIncome,
      progressionIncomeEur: estimate.breakdown?.progressionIncomeEur ?? asCents(0),
      churchTaxFactor,
      // § 35 EStG: with a trade the credit comes off the tariff tax on both sides of the comparison.
      tradeTaxCredit: estimate.business?.tradeTaxCreditBasis,
    })
    // The couple's estimate taxes the capital income at the flat rate; a single person's leaves the
    // withheld flat tax as final. Neither applies the cheaper tariff (§ 32d Abs. 6 is on application).
    return mostFavourableCheckToDto(result, joint ? 'abgeltung' : 'quelle')
  }
}

import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  burdenChildrenBracket,
  centsFromEuro,
  asCents,
  getTaxYearParameters,
  isSupportedIncomeTaxYear,
  wageTaxAllowance,
  wageTaxAllowanceEffect,
  type ChurchTaxFactor,
  type IncomeTaxYear,
  type Range,
  type WageTaxAllowanceInput,
  type WageTaxAllowancePerson,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { ConflictError } from '../common/domain-error.js'
import { appendReadAudit } from '../common/read-audit.js'
import { incomeAnswers } from '../interview/answers.js'
import { TAX_CASE_READER, type TaxCaseReader } from '../tax-case/tax-case.reader.js'
import { TaxEstimateService } from '../tax-estimate/tax-estimate.service.js'
import type { RecordedWageTaxAllowanceDto, WageTaxAllowanceDto } from './dto/wage-tax-allowance.dto.js'
import {
  WAGE_TAX_ALLOWANCE_REPOSITORY,
  WAGE_TAX_ALLOWANCE_TODAY,
  type TodayProvider,
  type WageTaxAllowanceRecordRow,
  type WageTaxAllowanceRepository,
} from './wage-tax-allowance.repository.js'

/**
 * What the Freibetrag reads of the year before: the figures of the cockpit's estimate. Structural, so the
 * estimate service is the port and a test passes the figures directly.
 */
export type PriorYearFigures =
  | {
      readonly kind: 'spanne'
      readonly taxableIncome: Range
      /** The Sonderausgaben of the estimate: donations and church tax paid, at least the Pauschbetrag. */
      readonly specialExpenses: number
      readonly churchTax?: { readonly kind: string } | undefined
      readonly jointAssessment?: boolean | undefined
      readonly breakdown?:
        | {
            readonly persons?: readonly { readonly workExpensesEur: number; readonly grossWageEur?: number | undefined }[] | undefined
            readonly rentalSurplusEur?: number | undefined
            readonly totalIncomeEur: number
            readonly householdReductionEur: number
          }
        | undefined
    }
  | { readonly kind: 'offen' | 'nicht-moeglich' }

export interface PriorYearEstimates {
  getState(userId: string, year: number): Promise<PriorYearFigures>
}

function noAllowanceToRecord(): ConflictError {
  return new ConflictError('NO_WAGE_TAX_ALLOWANCE', 'There is no Freibetrag to record for this year.')
}

/** The year whose application the cockpit of `year` speaks about: its own until 30 November, then the next. */
function targetYear(year: number, today: string): number {
  return today <= `${String(year)}-11-30` ? year : year + 1
}

/** The church tax rates the estimate leaves possible: none without membership, 8 or 9 % otherwise. */
function churchTaxRates(churchTax: { readonly kind: string } | undefined): readonly [ChurchTaxFactor, ...ChurchTaxFactor[]] {
  return churchTax === undefined || churchTax.kind === 'none' ? [0] : [0.08, 0.09]
}

/**
 * The Lohnsteuer-Ermäßigung of #650: the Freibetrag of § 39a EStG the figures of the year before support,
 * its effect per month as a range, the duty to file it brings, and the application the user recorded.
 */
@Injectable()
export class WageTaxAllowanceService {
  constructor(
    @Inject(TaxEstimateService) private readonly estimates: PriorYearEstimates,
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    @Inject(WAGE_TAX_ALLOWANCE_REPOSITORY) private readonly repository: WageTaxAllowanceRepository,
    @Inject(WAGE_TAX_ALLOWANCE_TODAY) private readonly today: TodayProvider,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  async get(userId: string, year: number): Promise<WageTaxAllowanceDto> {
    const dto = await this.compute(userId, year)
    await appendReadAudit(this.audit, userId, 'lohnsteuer-freibetrag')
    return dto
  }

  /** Records that the user applied for the suggested Freibetrag; refused when there is none to apply for. */
  async record(userId: string, year: number): Promise<WageTaxAllowanceDto> {
    const dto = await this.compute(userId, year)
    if (dto.state !== 'vorschlag' || dto.validThroughYear === undefined || dto.mandatoryFiling === undefined) throw noAllowanceToRecord()
    await this.repository.upsert(userId, {
      taxYear: dto.taxYear,
      validThroughYear: dto.validThroughYear,
      mandatoryFiling: dto.mandatoryFiling,
      appliedOn: this.today(),
    })
    return this.compute(userId, year)
  }

  /** Forgets the application recorded for the year (the user took it back or recorded it by mistake). */
  async remove(userId: string, year: number): Promise<WageTaxAllowanceDto> {
    const covering = await this.repository.findCovering(userId, year)
    if (covering !== null) await this.repository.remove(userId, covering.taxYear)
    return this.compute(userId, year)
  }

  private async compute(userId: string, year: number): Promise<WageTaxAllowanceDto> {
    const today = this.today()
    const target = targetYear(year, today)
    const window = { from: `${String(target - 1)}-11-01`, to: `${String(target)}-11-30` }
    const recorded = recordedDto(await this.repository.findCovering(userId, year), year)
    const basisYear = target - 1
    const base = { taxYear: target, basisYear, basis: 'vorjahr' as const, window, recorded }

    if (today < window.from) return { ...base, state: 'frist-noch-nicht' }
    if (!isSupportedIncomeTaxYear(target)) return { ...base, state: 'jahr-ohne-parameter' }

    const figures = await this.priorFigures(userId, basisYear)
    const persons = figures?.kind === 'spanne' ? figures.breakdown?.persons : undefined
    if (figures?.kind !== 'spanne' || persons === undefined || persons.length === 0) return { ...base, state: 'keine-grundlage' }

    const input = await this.inputFrom(userId, target, basisYear, figures, persons, today)
    const result = wageTaxAllowance(input)
    if (result.kind === 'window-closed') return { ...base, state: 'frist-noch-nicht' }
    if (result.kind === 'not-admissible') return { ...base, state: 'unter-grenze', testedEur: result.testedCent, limitEur: result.limitCent }

    const joint = input.persons.length === 2
    const effect = wageTaxAllowanceEffect({
      year: target,
      allowanceCent: result.annualCent,
      months: result.months,
      taxableIncome: { from: centsFromEuro(figures.taxableIncome.from), to: centsFromEuro(figures.taxableIncome.to) },
      filing: joint ? 'joint' : 'single',
      churchTaxRates: churchTaxRates(figures.churchTax),
    })
    return {
      ...base,
      state: 'vorschlag',
      annualEur: result.annualCent,
      parts: {
        workExpensesEur: result.parts.workExpensesCent,
        specialExpensesEur: result.parts.specialExpensesCent,
        extraordinaryBurdensEur: result.parts.extraordinaryBurdensCent,
        disabilityEur: result.parts.disabilityCent,
        negativeIncomeEur: result.parts.negativeIncomeCent,
        childrenEur: result.parts.childrenCent,
      },
      testedEur: result.applicationLimit.testedCent,
      limitEur: result.applicationLimit.limitCent,
      perPerson: result.perPerson.map(p => ({ annualEur: p.annualCent, monthlyEur: p.monthlyCent })),
      firstMonth: result.firstMonth,
      months: result.months,
      validThroughYear: result.validThroughYear,
      mandatoryFiling: result.mandatoryFiling,
      monthly: effect.monthly,
      annual: effect.annual,
    }
  }

  private async priorFigures(userId: string, year: number): Promise<PriorYearFigures | null> {
    if (!isSupportedIncomeTaxYear(year)) return null
    try {
      return await this.estimates.getState(userId, year)
    } catch {
      // A year the estimate cannot compute is no basis, not an error of this read.
      return null
    }
  }

  private async inputFrom(
    userId: string,
    target: IncomeTaxYear,
    basisYear: number,
    figures: Extract<PriorYearFigures, { kind: 'spanne' }>,
    breakdownPersons: readonly { readonly workExpensesEur: number; readonly grossWageEur?: number | undefined }[],
    today: string,
  ): Promise<WageTaxAllowanceInput> {
    const joint = figures.jointAssessment === true && breakdownPersons.length === 2
    const used = joint ? breakdownPersons.slice(0, 2) : breakdownPersons.slice(0, 1)
    const persons = used.map((person): WageTaxAllowancePerson => ({ workExpensesCent: centsFromEuro(person.workExpensesEur) }))
    const { answers, values } = incomeAnswers((await this.cases.read(userId, basisYear, ['interviewRows'])).interviewRows)
    const billed = values['gesundheit-betrag']
    const reimbursed = values['gesundheit-erstattung']
    const healthCosts = asCents(answers['gesundheit-gate'] === 'Ja' && typeof billed === 'number'
      ? Math.max(0, billed - (typeof reimbursed === 'number' ? reimbursed : 0)) : 0)
    const lumpSums = getTaxYearParameters(target).lumpSums
    // The estimate puts the Pauschbetrag where nothing higher is proven: that is no expense to count.
    const specialLumpSum = centsFromEuro(joint ? lumpSums.specialExpensesJoint : lumpSums.specialExpensesSingle)
    const specialExpenses = centsFromEuro(figures.specialExpenses)
    const wages = used.map((person) => person.grossWageEur)
    const breakdown = figures.breakdown
    return {
      year: target,
      persons: (joint ? [persons[0]!, persons[1]!] : [persons[0]!]) as WageTaxAllowanceInput['persons'],
      specialExpensesCent: specialExpenses <= specialLumpSum ? asCents(0) : specialExpenses,
      extraordinaryBurdens: healthCosts > 0 && breakdown ? { expensesCent: healthCosts, gdeCent: asCents(Math.max(0, centsFromEuro(breakdown.totalIncomeEur))), childrenBracket: burdenChildrenBracket(answers.kinder) } : null,
      // The rented objects of the year before existed then: their loss counts from the new year on (§ 37 Abs. 3 Satz 8 EStG).
      rentalObjects: breakdown?.rentalSurplusEur === undefined ? [] : [{ resultCent: centsFromEuro(breakdown.rentalSurplusEur), acquiredOrCompletedYear: basisYear }],
      householdServicesReductionCent: centsFromEuro(breakdown?.householdReductionEur ?? 0),
      childrenWithoutChildBenefit: 0,
      applicationDate: today,
      wageCent: wages.every(wage => wage !== undefined) ? asCents(wages.reduce<number>((sum, wage) => sum + centsFromEuro(wage ?? 0), 0)) : null,
      basis: 'vorjahr',
    }
  }
}

function recordedDto(row: WageTaxAllowanceRecordRow | null, year: number): RecordedWageTaxAllowanceDto | null {
  if (row === null) return null
  return {
    taxYear: row.taxYear,
    validThroughYear: row.validThroughYear,
    mandatoryFiling: row.mandatoryFiling,
    appliedOn: row.appliedOn,
    expiresAfterThisYear: row.validThroughYear === year,
  }
}

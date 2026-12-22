import { compareAssumptions } from './comparison.js'
import { YearDraftService } from './year-draft.service.js'
import { monthlyForecast } from './monthly-forecast.js'
import type { MonthlyForecastDto } from './dto/year-preview.dto.js'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { asCents, pensionOnCertificateCents, type Cents, yearEndLevers, type Range, type YearEndLever } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { BusinessService } from '../business/business.service.js'
import { UnprocessableError } from '../common/domain-error.js'
import { appendReadAudit, jointPartnerOf } from '../common/read-audit.js'
import { incomeAnswers, recordedCents } from '../interview/answers.js'
import { TAX_CASE_READER, type TaxCaseReader } from '../tax-case/tax-case.reader.js'
import { enteredEmployeeWorkExpenses, TaxEstimateService, type BusinessEstimateSource } from '../tax-estimate/tax-estimate.service.js'
import { StandInTaxCaseReader, type StandInPart } from './stand-in-tax-case.reader.js'

/** Today in Berlin as an ISO date; a token so tests fix the day. */
export const YEAR_PREVIEW_TODAY = Symbol('YEAR_PREVIEW_TODAY')

/** The estimate of the preview: the figures of the estimate the app shows elsewhere, or why there is none. */
export type PreviewEstimate =
  | { readonly kind: 'spanne'; readonly result: Range<Cents>; readonly incomeTax: Range<Cents>; readonly taxableIncome: Range<Cents>; readonly jointAssessment: boolean }
  | { readonly kind: 'offen'; readonly missing: readonly string[] }
  | { readonly kind: 'nicht-moeglich'; readonly reason: string }

export interface YearPreview {
  readonly planning?: MonthlyForecastDto
  readonly taxYear: number
  /** The day the preview is of, ISO. */
  readonly asOf: string
  /** The last day on which something still counts for the year, ISO. */
  readonly deadline: string
  /** The year that stands in where the running year is empty. */
  readonly basedOnYear: number
  /** The parts of the case that took a value from `basedOnYear`; empty when the running year stands on its own. */
  readonly standIns: readonly StandInPart[]
  readonly estimate: PreviewEstimate
  /** What still lowers the tax until the deadline; empty without an estimate. */
  readonly levers: readonly YearEndLever[]
}

/**
 * The preview of the running tax year (ADR-0129): the estimate the app computes for any year, run on the
 * running year with the previous year standing in where the running year is empty, and what still lowers
 * the tax until 31 December. It computes on demand and stores nothing; the previous year's values are read,
 * never written into the running year.
 */
@Injectable()
export class YearPreviewService {
  constructor(
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    @Inject(YEAR_PREVIEW_TODAY) private readonly today: () => string,
    @Optional() @Inject(BusinessService) private readonly business?: BusinessEstimateSource,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
    @Optional() @Inject(YearDraftService) private readonly drafts?: YearDraftService,
  ) {}

  /** The running tax year by the preview's clock. */
  runningYear(): number {
    return Number(this.today().slice(0, 4))
  }

  async assumptions(userId:string,year:number) {
    const {coupling} = await this.cases.read(userId,year,['coupling'])
    await appendReadAudit(this.audit,userId,'annahmen',[jointPartnerOf(coupling,userId)])
    return compareAssumptions(this.cases,userId,year,this.business)
  }

  /** The preview as the user reads it, with its READ row. */
  async readForUser(userId: string, year: number): Promise<YearPreview> {
    const preview = await this.preview(userId, year)
    const { coupling } = await this.cases.read(userId, year, ['coupling'])
    await appendReadAudit(this.audit, userId, 'vorschau', [jointPartnerOf(coupling, userId)])
    return preview
  }

  /** The computation; the owl and MCP read it inside their own audited reads. */
  async preview(userId: string, year: number): Promise<YearPreview> {
    const today = this.today()
    if (year !== Number(today.slice(0, 4))) {
      throw new UnprocessableError('PREVIEW_ONLY_RUNNING_YEAR', `Eine Vorschau gibt es nur für das laufende Steuerjahr, nicht für ${year}.`)
    }
    const reader = new StandInTaxCaseReader(this.cases, userId, year)
    const status = await new TaxEstimateService(reader, this.business).getState(userId, year)
    const planning = this.drafts ? await monthlyForecast(reader, userId, year, today, status, this.drafts, this.business) : undefined
    const info = { ...(planning ? { planning } : {}), taxYear: year, asOf: today, deadline: `${year}-12-31`, basedOnYear: year - 1 }
    if (status.kind !== 'spanne') return { ...info, standIns: reader.used, estimate: status, levers: [] }
    const { result, incomeTax, taxableIncome, specialExpenses } = status
    const estimate = { kind: 'spanne' as const, result, incomeTax, taxableIncome, jointAssessment: status.jointAssessment === true }
    const levers = await this.levers(reader, userId, year, estimate, specialExpenses)
    return { ...info, standIns: reader.used, estimate, levers }
  }

  /**
   * The levers from the same case the estimate read. A joint return gets the donation only: the room for
   * provisions, § 35a and the lump sum need both spouses' figures, and a room computed from one of them
   * would be too large.
   */
  private async levers(reader: TaxCaseReader, userId: string, year: number, status: Extract<PreviewEstimate, { kind: 'spanne' }>, specialExpenses: Cents): Promise<YearEndLever[]> {
    const joint = status.jointAssessment === true
    const figures = { year, filingType: joint ? ('zusammen' as const) : ('einzel' as const), taxableIncome: status.taxableIncome, incomeTax: status.incomeTax, specialExpensesEur: specialExpenses }
    if (joint) return yearEndLevers({ ...figures, pensionEnteredEur: null, household: null, workExpensesEur: null })

    const { interviewRows, wageTaxCertificate, commute } = await reader.read(userId, year, ['interviewRows', 'wageTaxCertificate', 'commute'])
    const { answers, values } = incomeAnswers(interviewRows)
    // A German wage with every Vorsorge line: only then is it known what is paid into the pension already.
    const germanEmployee = answers.job === 'Angestellt' && answers.ausland !== 'Ja, in die Schweiz'
    const pension = germanEmployee && wageTaxCertificate !== null ? pensionOnCertificateCents(wageTaxCertificate) : null
    const contribution = (key: string) => answers.altersvorsorge === 'Ja' ? recordedCents(values[key]) : 0
    const pensionEnteredEur = pension === null ? null : asCents(pension + contribution('av-rv-betrag') + contribution('av-versorgungswerk-betrag') + contribution('av-basisrente-betrag'))
    const household = (key: string) => answers['haushalt-gate'] === 'Ja' ? recordedCents(values[key]) : asCents(0)
    return yearEndLevers({
      ...figures,
      pensionEnteredEur,
      household: { servicesEur: household('haushalt-dienstleistung-betrag'), craftsmenEur: household('haushalt-handwerker-betrag') },
      workExpensesEur: germanEmployee ? enteredEmployeeWorkExpenses(year, commute, values) : null,
    })
  }
}

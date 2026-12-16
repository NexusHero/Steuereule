import { publicEstimate } from './public-estimate.js'
import type { CapitalCell, CapitalRecord } from '../capital/capital.repository.js'
import { asCents, ceilToUnit, centsFromEuro, convertRappen, euroFromCents, type Cents, type Rappen, WHOLE_EURO } from '@steuereule/core'
import { isShadowId } from '../common/person-ids.js'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { withSpan } from '../telemetry/tracer.js'
import {
  annexNGreMinor,
  sicknessClaimOpen,
  swissContributionConflict,
  swissPremiumMissing,
  pensionInCents,
  employeeFromAnswers,
  countsInterviewHealthInsurance,
  childcareDeductionCents,
  asRappen,
  gatedIncomeTypes,
  isUnpricedCircumstance,
  wageTaxCertificateStatus,
  openSalaryCertificateFields,
  sumEuroAmounts,
  taxEstimateEmployee,
  taxEstimatePensioner,
  churchMembership,
  germanStateOfPostalCode,
  type ChurchTaxInput,
  type EstimateChurchTax,
  type GermanState,
  taxEstimateCrossBorder,
  taxEstimateSelfEmployed,
  type BusinessIncome,
  selfPaidProvisionFromAnswers,
  type LossCarry,
  rentalSurplusCents,
  provisionFromWageTaxCertificate,
  sumProvision,
  deductibleSocialSecurityEur,
  capitalInCents,
  type OtherIncomeInput,
  type CoupleCapital,
  type SingleCapital,
  type IncomeTaxYear,
  type RentalSurplus,
  claimMonths,
  estimateMarriedCouple,
  childBenefitForComparison,
  laterAmountSteps,
  widenForLaterAmounts,
  householdServicesFromAnswers,
  jointHouseholdServicesFromAnswers,
  netHealthExpensesCent,
  burdenChildrenBracket,
  amountFromAnswer,
  type Answers,
  type SpouseIncome,
  type SoliWithheld,
  type TaxEstimate,
  type PersonProvision,
  type NGreAmounts,
  childTaxAllowance,
  getTaxYearParameters,
  isSupportedIncomeTaxYear,
  immediatelyDeductibleRepairsCents,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { PERSON_B_CONSENT_MISSING } from '../common/partner-consent-missing.js'
import { appendReadAudit, jointPartnerOf } from '../common/read-audit.js'
import type { MasterDataRecord } from '../master-data/master-data.repository.js'
import { TAX_CASE_READER, type TaxCaseReader, type TaxCaseRecords } from '../tax-case/tax-case.reader.js'
import { crossBorderStatusFromAnswers, salaryRappenFromRecord, exchangeRateFromRecord, nGreRappenFromRecord } from '../ch-salary-certificate/salary-certificate-data.js'
import { answersFrom, incomeAnswers } from '../interview/answers.js'
import { socialLinesForEstimate, wageAmountsForEstimate } from '@steuereule/core'
import { pensionDataFromRecord } from '../pension/pension.service.js'
import type { WageTaxCertificateRecord } from '../lstb/lstb.repository.js'
import { declaresSelfEmployment, interviewOptions, selfEmploymentEnabled } from '../config/self-employment.js'
import { BusinessService } from '../business/business.service.js'
import { workExpensesAllowance } from './estimate-work-expenses.js'
export { commuterAllowanceFrom, enteredEmployeeWorkExpenses, workExpensePartsCents } from './estimate-work-expenses.js'
import { storedWholeEuros } from './stored-amounts.js'

export type TaxEstimateStatus =
  | (Omit<Extract<TaxEstimate, { kind: 'spanne' }>, 'churchTax'> & {
      /** True when church tax applies but is not part of the result (kept for the cockpit hint). */
      readonly churchTaxOpen: boolean
      readonly churchTax?: EstimateChurchTax
      readonly jointAssessment?: boolean
      readonly laterAmounts?: number
      /** Income tax prepayments of the year (§ 37 EStG), already part of the result (ADR-0081). */
      readonly prepayments?: number
    })
  | { readonly kind: 'offen'; readonly missing: readonly string[] }
  | { readonly kind: 'nicht-moeglich'; readonly reason: string }

/** What the estimate reads from the book of the self-employed. */
export type BusinessEstimateSource = Pick<BusinessService, 'estimateInput'>

type EstimateInputs = Pick<TaxCaseRecords, 'wageTaxCertificate' | 'interviewRows' | 'salaryStatement' | 'masterData' | 'commute'>

const CH_FOREIGN = 'Ja, in die Schweiz'

/** Ranged refund / back-payment estimate from everything the user has entered for one tax year (product ADR-015). */
@Injectable()
export class TaxEstimateService {
  constructor(
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    /**
     * The book of the self-employed (ADR-0101); absent in tests that build the estimate without it. Only its
     * Gewinneinkünfte are read, so the prepayment proposal can hand in the book projected to the year end (ADR-0119).
     */
    @Optional() @Inject(BusinessService) private readonly business?: BusinessEstimateSource,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  /**
   * The estimate as the user reads it (the endpoint), with its READ row. `getState` is the computation
   * other services run inside their own reads and writes; those keep their own audit rows.
   */
  async readForUser(userId: string, year: number) {
    const inputs = await this.inputs(userId, year)
    const status = await this.estimate(userId, year, inputs)
    if (inputs.interviewRows.length > 0) {
      const { coupling } = await this.cases.read(userId, year, ['coupling'])
      await appendReadAudit(this.audit, userId, 'steuerschaetzung', [jointPartnerOf(coupling, userId)])
    }
    return publicEstimate(status)
  }

  /**
   * Gewinneinkünfte, § 10d and § 35 of one person (ADR-0101), only with the switch on and a business
   * declared; null keeps every estimate exactly as before.
   */
  private async businessOf(userId: string, year: number, person: 'A' | 'B' = 'A'): Promise<{ business: BusinessIncome; losses: LossCarry } | null> {
    if (!this.business || !selfEmploymentEnabled()) return null
    const source = await this.business.estimateInput(userId, year, person)
    if (source === null) return null
    return businessForEstimate(source)
  }

  async getState(userId: string, year: number): Promise<TaxEstimateStatus> {
    return this.estimate(userId, year, await this.inputs(userId, year))
  }

  private inputs(userId: string, year: number): Promise<EstimateInputs> {
    return this.cases.read(userId, year, ['wageTaxCertificate', 'interviewRows', 'salaryStatement', 'masterData', 'commute'])
  }

  private async estimate(userId: string, year: number, inputs: EstimateInputs): Promise<TaxEstimateStatus> {
    const status = await this.calculate(userId, year, inputs)
    if (status.kind !== 'spanne') return status
    // The business path passed the prepayments into the core already (ADR-0101): never twice.
    if (status.prepayments !== undefined) return status
    // Prepayments the tax office set for the year count against the tax like withheld wage tax (§ 36
    // Abs. 2 Nr. 1 EStG); in a joint return there is one assessment, so they are asked once, of Person A.
    const prepayments = amountAnswer(answersFrom(inputs.interviewRows), 'vorauszahlungen')
    if (prepayments === 0) return status
    return { ...status, prepayments, result: { from: sumEuroAmounts(status.result.from, prepayments), to: sumEuroAmounts(status.result.to, prepayments) } }
  }

  private async calculate(userId: string, year: number, inputs: EstimateInputs): Promise<TaxEstimateStatus> {
    return withSpan('tax_estimate.calculate', async () => {
      const {
        wageTaxCertificate: lstbRecord,
        interviewRows,
        salaryStatement: chRecord,
        masterData,
        commute: path,
      } = inputs
    const answers = answersFrom(interviewRows)

    // Employees and pensioners get an estimate; the self-employed only with the switch on (ADR-0101, REQ-015).
    const selfEmployed = selfEmploymentEnabled() && declaresSelfEmployment(answers)
    if (!selfEmployed && answers.job !== 'Angestellt' && answers.job !== 'Rente') return { kind: 'nicht-moeglich', reason: 'nur-angestellte' }
    if (masterData?.familienstand === 'verheiratet' || answers.familienstand === 'Verheiratet') {
      return this.marriedCouple(userId, year, inputs)
    }
    if (gatedIncomeTypes(answers, interviewOptions()).length > 0 || specialCircumstance(answers, selfEmployed && answers.job === 'Selbstständig')) {
      return { kind: 'nicht-moeglich', reason: 'besondere-lebenslage' }
    }
    // § 32b EStG: the benefits are counted, not a reason to give up (UX review K3); the amount is needed though.
    const wageReplacement = wageReplacementFrom(answers)
    if (wageReplacement === null) return { kind: 'offen', missing: ['lohnersatz-betrag'] }
    // Rental surplus and capital income count for every single estimate below, whatever the main income is.
    const other = await this.otherIncome(userId, year)
    if (other.kind === 'offen') return other
    const otherIncome = other.income
    const ownBusiness = selfEmployed ? await this.businessOf(userId, year) : null
    if (selfEmployed && ownBusiness === null) return { kind: 'offen', missing: ['selbststaendig'] }
    const healthExpensesCent = netHealthExpensesCent(incomeAnswers(interviewRows).values)
    if (answers.job === 'Rente') return this.pensioner(userId, year, answers, healthExpensesCent, masterData, ownBusiness, otherIncome)
    // § 37 EStG prepayments go into the core with the business (credited like wage tax, Soli exact).
    const prepaymentsEur = amountAnswer(answers, 'vorauszahlungen')
    const businessInputs = ownBusiness === null ? {} : { business: ownBusiness.business, losses: ownBusiness.losses, ...(prepaymentsEur > 0 ? { prepayments: { incomeTaxEur: prepaymentsEur } } : {}) }
    const withPrepayments = (status: TaxEstimateStatus): TaxEstimateStatus =>
      ownBusiness !== null && status.kind === 'spanne' ? { ...status, prepayments: prepaymentsEur } : status

    const numbers = employeeFromAnswers(answers)
    const allowance = workExpensesAllowance(year, path)
    // Kinderbetreuung is a Sonderausgabe like the donations (§ 10 Abs. 1 Nr. 5 EStG, ADR-0076).
    const { children } = await this.cases.read(userId, year, ['children'])
    const childcare = childcareDeduction(children, year)
    const recordedChildren = children.length
    const eligibleChildren = childrenForRelief(answers, recordedChildren)
    const laterCount = countLaterAmounts(answers)
    // § 24b EStG: not married, at least one child, and no other adult in the household (Abs. 3).
    const singleParent = isSingleParent(answers)
    const singleParentChildren = singleParent ? eligibleChildren : 0
    const childrenBracket = burdenChildrenBracket(answers.kinder, recordedChildren)
    // § 35a has caps only for the years of the tax parameters; for another year there is no estimate.
    const household = householdServicesFromAnswers(answers, year)
    if (household.kind === 'unsupported-year') return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
    const householdReductionEur = household.totalReductionEur
    const churchTax = churchTaxInput(masterData, lstbRecord, 'own', eligibleChildren)

    // Self-employed without a job (ADR-0101): the profit is the income, the provision paid outside a wage.
    if (ownBusiness !== null && answers.job === 'Selbstständig') {
      const selfEmployedEstimate = (): TaxEstimateStatus => {
        // A Midijob or a job beside the business (ADR-0101 §22): its wage tax certificate is the wage.
        let wage: { gross: number; wageTax: number; soliWithheldEur: SoliWithheld; socialSecurity: number; workExpensesEur: number } | undefined
        if (answers.nebenjob === 'Midijob' || answers.nebenjob === 'Nebenjob') {
          const side = wageTaxCertificateStatus(wageAmountsForEstimate(lstbRecord))
          if (side.kind === 'unvollstaendig') return { kind: 'offen', missing: [...side.open, ...side.unclear] }
          if (side.kind === 'widerspruch') return { kind: 'offen', missing: side.conflicts.map((w) => w.kind) }
          if (allowance === null) return commuteOpen()
          wage = {
            gross: side.bruttoarbeitslohn,
            wageTax: side.lohnsteuer,
            ...soliWithheld(lstbRecord),
            socialSecurity: deductibleSocialSecurity(side.sozialversicherung, lstbRecord),
            workExpensesEur: allowance + numbers.relocationCosts + numbers.trainingCosts,
          }
        }
        return withPrepayments(
          withEstimateExtras(
            taxEstimateSelfEmployed({
              year,
              ...businessInputs,
              ...otherIncome,
              business: ownBusiness.business,
              ...(wage ? { wage } : {}),
              // The lines as entered: deductibleProvision cuts the 4 % for Krankengeld once, on the KV only (ADR-0101 §22).
              provision: selfPaidProvisionFromAnswers(answers),
              donations: numbers.donations, childcareDeductionEur: childcare,
              householdReductionEur,
              healthExpensesCent,
              singleParent,
              singleParentChildren,
              childrenBracket,
              churchTax,
            }),
            laterCount,
          ),
        )
      }
      return selfEmployedEstimate()
    }

    if (answers.ausland === CH_FOREIGN) {
      const crossBorderEstimate = (): TaxEstimateStatus => {
        const values = salaryRappenFromRecord(chRecord)
        const exchangeRate = exchangeRateFromRecord(chRecord)
        const status = crossBorderStatusFromAnswers(answers, year, chRecord)
        // Not a Grenzgänger (> 60 days without return, or living in Switzerland): the Swiss wage is exempt in
        // Germany with Progressionsvorbehalt (Art. 15, 24 DBA-CH); the estimate does not tax it (ADR-0088).
        if (status === 'kein-grenzgaenger') return { kind: 'nicht-moeglich', reason: 'kein-grenzgaenger' }
        const nGre = chRecord?.nGre
        const missing = [
          ...(status === null ? ['grenzgaenger-status'] : openSalaryCertificateFields(values, status)),
          ...(exchangeRate === null ? ['wechselkurs'] : []),
          ...(sicknessClaimOpen(nGre?.taggeldQuelle, nGre?.steuerfreiesKrankentaggeldChf) ? ['taggeld-anspruch'] : []),
          ...(nGre?.pkArbeitnehmerChf === null || nGre?.pkArbeitnehmerChf === undefined ? ['pk-obligatorium'] : []),
        ]
        if (missing.length > 0 || exchangeRate === null || !chRecord) return { kind: 'offen', missing }
        if (allowance === null) return commuteOpen()
        const nGreInput = nGreRappenFromRecord(chRecord, exchangeRate)
        if (swissPremiumMissing(nGreInput)) return { kind: 'offen', missing: ['beitrag-fehlt'] }
        if (swissContributionConflict(nGreInput, 'rappen')) return { kind: 'offen', missing: ['beitrag-pruefen'] }
        const nGreAmounts = annexNGreMinor(nGreInput)
        const { assessed } = nGreAmounts
        const premium = chRecord?.krankenkasseChf ?? asRappen(0)
        // A change of job during the year: the German employer's certificate counts as well (ADR-0079).
        const germanWage = completeGermanWage(lstbRecord)
        return withPrepayments(withEstimateExtras(
          taxEstimateCrossBorder({
            year,
            ...businessInputs,
            ...otherIncome,
            ...(germanWage ? { germanWage: { gross: germanWage.bruttoarbeitslohn, wageTax: germanWage.lohnsteuer, ...soliWithheld(lstbRecord), socialSecurity: deductibleSocialSecurity(germanWage.sozialversicherung, lstbRecord) } } : {}),
            wageEur: euroFromCents(assessed.wageEur),
            withholdingTaxEur: euroFromCents(assessed.withholdingTaxEur),
            retirementProvisionEur: euroFromCents(assessed.pensionEmployeeEur),
            otherProvisionEur: euroFromCents(assessed.otherProvisionEur),
            healthInsuranceEur: euroFromCents(swissHealthLine(premium, exchangeRate.rate, answers, numbers.healthCareContributions)),
            // Training, relocation and half the NBUV (ADR-0090) are Werbungskosten for a cross-border commuter.
            commuterAllowance: sumEuroAmounts(allowance, numbers.relocationCosts, numbers.trainingCosts, euroFromCents(nGreAmounts.nbuvWorkExpenses.eur)),
            donations: numbers.donations, childcareDeductionEur: childcare,
            householdReductionEur,
            healthExpensesCent,
            singleParent,
            singleParentChildren,
            childrenBracket,
            churchTax,
            // The daily benefit of the accident insurance (UVG/SUVA) left the wage (Zeile 10) and raises the tax rate (§ 32b EStG).
            wageReplacementEur: sumEuroAmounts(wageReplacement, euroFromCents(nGreAmounts.eur.z10)),
          }),
          laterCount,
        ))
      }
      return crossBorderEstimate()
    }

    const state = wageTaxCertificateStatus(wageAmountsForEstimate(lstbRecord))
    if (state.kind === 'unvollstaendig') return { kind: 'offen', missing: [...state.open, ...state.unclear] }
    if (state.kind === 'widerspruch') return { kind: 'offen', missing: state.conflicts.map((w) => w.kind) }
    if (allowance === null) return commuteOpen()
      return withPrepayments(withEstimateExtras(
        taxEstimateEmployee({
          year,
          ...businessInputs,
          ...otherIncome,
          bruttoarbeitslohn: state.bruttoarbeitslohn,
          lohnsteuer: state.lohnsteuer,
          ...soliWithheld(lstbRecord),
          sozialversicherung: deductibleSocialSecurity(state.sozialversicherung, lstbRecord),
          commuterAllowance: allowance,
          otherIncomeRelatedExpenses: numbers.relocationCosts + numbers.trainingCosts,
          donations: numbers.donations, childcareDeductionEur: childcare,
          selfPaidKvPv: numbers.healthCareContributions,
          householdReductionEur,
          healthExpensesCent,
          singleParent,
          singleParentChildren,
          childrenBracket,
          churchTax,
          wageReplacementEur: wageReplacement,
        }),
        laterCount,
      ))
    }, { 'tax.year': year })
  }

  /**
   * What a single person earns beside the main income: the surplus of the recorded rental objects (§ 21 EStG)
   * and the capital record above the Sparer-Pauschbetrag (§ 32d Abs. 1, § 20 Abs. 9 Satz 1 EStG). An object
   * whose AfA cannot be computed leaves the estimate open, as in the couple's estimate: no figure rather than
   * one that leaves the income out or guesses the AfA.
   */
  private async otherIncome(userId: string, year: number): Promise<{ kind: 'ok'; income: OtherIncomeInput } | { kind: 'offen'; missing: string[] }> {
    // The Sparer-Pauschbetrag exists only for the years of the tax parameters; the core gives no estimate for the others.
    if (!isSupportedIncomeTaxYear(year)) return { kind: 'ok', income: {} }
    const { rentals, capital } = await this.cases.read(userId, year, ['rentals', 'capital'])
    const surpluses = rentals.map((o) => rentalSurplus(o, year))
    const openRental = [...new Set(surpluses.flatMap((s) => (s.kind === 'unknown' ? [s.missing] : [])))]
    if (openRental.length > 0) return { kind: 'offen', missing: openRental }
    return {
      kind: 'ok',
      income: {
        rentalSurplusEur: euroFromCents(asCents(surpluses.reduce((sum, s) => s.kind === 'known' ? sum + s.surplusEur : sum, 0))),
        ...(capital === null ? {} : { capital: singleCapital(capital, year) }),
      },
    }
  }

  /**
   * A single pensioner (Anlage R): the taxable share of the recorded pension, KVdR as Vorsorge unless the
   * Sonderausgaben catalogue says privately insured, and nothing withheld (UX review K3).
   */
  private async pensioner(
    userId: string,
    year: number,
    answers: Answers,
    healthExpensesCent: Cents,
    masterData: MasterDataRecord | null,
    ownBusiness: { business: BusinessIncome; losses: LossCarry } | null = null,
    otherIncome: OtherIncomeInput = {},
  ): Promise<TaxEstimateStatus> {
    const { pension: record } = await this.cases.read(userId, year, ['pension'])
    const data = record ? pensionDataFromRecord(record) : null
    const item = data ? pensionInCents(data, year) : null
    if (data === null || item === null || data.jahresbetrag.kind !== 'erfasst') return { kind: 'offen', missing: ['rente'] }
    const numbers = employeeFromAnswers(answers)
    const { children } = await this.cases.read(userId, year, ['children'])
    const childcare = childcareDeduction(children, year)
    const recordedChildren = children.length
    const eligibleChildren = childrenForRelief(answers, recordedChildren)
    const church = churchTaxInput(masterData, null, 'own', eligibleChildren)
    const household = householdServicesFromAnswers(answers, year)
    if (household.kind === 'unsupported-year') return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
    return withEstimateExtras(
      taxEstimatePensioner({
        year,
        ...otherIncome,
        grossPensionEur: euroFromCents(data.jahresbetrag.value),
        taxablePensionEur: euroFromCents(item.amount),
        donations: numbers.donations, childcareDeductionEur: childcare,
        selfPaidKvPv: numbers.healthCareContributions,
        privatelyInsured: answers['kv-pv'] === 'Ja' && answers['kv-pv-art'] === 'Privat',
        ...(ownBusiness === null ? {} : pensionerBusinessInputs(ownBusiness, answers)),
        householdReductionEur: household.totalReductionEur,
        healthExpensesCent,
        childrenBracket: burdenChildrenBracket(answers.kinder, recordedChildren),
        churchTax: { membership: church.membership, state: church.state, postalCode: church.postalCode, children: church.children },
      }),
      countLaterAmounts(answers),
    )
  }

  /** ADR-0054: a couple's estimate from both spouses' figures — only once the joint return for the year is set up. */
  private async marriedCouple(userId: string, year: number, inputs: EstimateInputs): Promise<TaxEstimateStatus> {
    const { coupling: link } = await this.cases.read(userId, year, ['coupling'])
    if (!link || link.filingType !== 'zusammen') return { kind: 'offen', missing: ['veranlagungsart'] }
    // Decision 3: a couple's figure needs both; without Person B's consent for the year there is none, rather
    // than one that counts B as having no income.
    if (link.personBWithheld) return { kind: 'offen', missing: [PERSON_B_CONSENT_MISSING] }
    const person = (id: string) => id === userId ? inputs : this.inputs(id, year)
    const [first, second] = await Promise.all([person(link.personAUserId), link.personBUserId ? person(link.personBUserId) : null])
    const [a, b] = await Promise.all([
      this.income(link.personAUserId, year, first),
      second && link.personBUserId ? this.income(link.personBUserId, year, second, () => this.businessOfPersonB(link, year)) : null,
    ])
    if (a.kind === 'exempt' || b?.kind === 'exempt') return { kind: 'nicht-moeglich', reason: 'kein-grenzgaenger' }
    const missing = [...(a?.kind === 'offen' ? a.missing : []), ...(b?.kind === 'offen' ? b.missing.map((f) => `personB.${f}`) : [])]
    if (a.kind === 'none') missing.unshift('einkommen')
    if (a.kind === 'ok' && wageReplacementFrom(a.answers) === null) missing.push('lohnersatz-betrag')
    if (missing.length > 0 || a.kind !== 'ok') return { kind: 'offen', missing }
    const { children: kinder, rentals: properties } = await this.cases.read(link.personAUserId, year, ['children', 'rentals'])
    // § 35a, the child allowances and the capital rules exist only for the years of the tax parameters; the
    // core gives no estimate for the others either.
    if (!isSupportedIncomeTaxYear(year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
    const bAnswers = b?.kind === 'ok' || b?.kind === 'none' ? b.answers : {}
    const householdReductionEur = jointHouseholdReduction(a.answers, bAnswers, year)
    const healthExpensesCent = asCents(
      netHealthExpensesCent(incomeAnswers(first.interviewRows).values) +
      (second ? netHealthExpensesCent(incomeAnswers(second.interviewRows).values) : 0),
    )
    // ADR-0101: each spouse's business; Person B recorded in A's account keeps B's book in A's account.
    const [businessA, businessB] = await Promise.all([
      this.businessOf(link.personAUserId, year),
      this.businessOfPersonB(link, year),
    ])
    const jointBusinessInputs = () => {
      return (
        businessA === null && businessB === null
          ? {}
          : {
              business: { a: businessA?.business, b: businessB?.business },
              // One Feststellung for the couple's joint assessment: what both bring forward.
              losses: { carriedForwardEur: (businessA?.losses.carriedForwardEur ?? 0) + (businessB?.losses.carriedForwardEur ?? 0) },
            }
      )
    }
    const businessInputs = jointBusinessInputs()
    // Building costs without a year of completion leave the AfA rate open, and an acquisition in the year
    // without its month leaves its twelfths open (§ 7 Abs. 1 Satz 4 EStG): no figure rather than a guessed AfA.
    const surpluses = properties.map((o) => rentalSurplus(o, year))
    const openRental = [...new Set(surpluses.flatMap((s) => (s.kind === 'unknown' ? [s.missing] : [])))]
    if (openRental.length > 0) return { kind: 'offen', missing: openRental }
    const { capital: capitalRecord } = await this.cases.read(link.personAUserId, year, ['capital'])
    const capital = flatRateCapital(capitalRecord, getTaxYearParameters(year).year)
    const rankedChildren = [...kinder].sort((x, y) => x.geburtsdatum.localeCompare(y.geburtsdatum))
    const jointEstimate = () => {
      return estimateMarriedCouple({
        year,
        ...businessInputs,
        // § 32 Abs. 6 Satz 5 EStG: a twelfth of the allowances for every month the child counts.
        childAllowanceEur: kinder.reduce((sum, k) => sum + Math.round((childTaxAllowance(year) * claimMonths(k.geburtsdatum, year)) / 12), 0),
        // § 31 Satz 4 EStG: allowance against Kindergeld for each child on its own, the oldest first.
        childAllowances: rankedChildren.map((k, index) => ({ allowanceEur: Math.round((childTaxAllowance(year) * claimMonths(k.geburtsdatum, year)) / 12), childBenefitEur: childBenefitForComparison(k.geburtsdatum, year, index + 1) })),
        // Anlage Kind Zeilen 27–29: what the parents pay for the children's basic insurance.
        childrenProvision: { healthBasicEur: euroFromCents(asCents(kinder.reduce((sum, k) => sum + (k.healthBasicEur ?? 0), 0))), careEur: euroFromCents(asCents(kinder.reduce((sum, k) => sum + (k.careEur ?? 0), 0))), otherEur: 0 },
        capitalIncomeEur: capital.incomeEur,
        capitalTaxWithheldEur: capital.withheldEur,
        capitalIncomeOfBEur: capital.incomeOfBEur,
        capitalChurchTaxWithheldEur: capital.churchTaxWithheldEur,
        a: a.spouse,
        b: b?.kind === 'ok' ? b.spouse : null,
        children: kinder.length,
        childBenefit: rankedChildren.reduce((sum, k, index) => sum + childBenefitForComparison(k.geburtsdatum, year, index + 1), 0),
        rentalSurplus: euroFromCents(asCents(surpluses.reduce((sum, s) => s.kind === 'known' ? sum + s.surplusEur : sum, 0))),
        // Childcare is the household's, recorded with the children of the user (A).
        donations: sumEuroAmounts(a.donations, b?.kind === 'ok' ? b.donations : 0),
        childcareDeductionEur: childcareDeduction(kinder, year),
        churchTax: jointChurchTax(first, second),
        householdReductionEur,
        healthExpensesCent,
        childrenBracket: burdenChildrenBracket(a.answers.kinder ?? bAnswers.kinder, kinder.length),
        // Each spouse's benefits, and what a Swiss accident insurance paid with the wage (N-Gre Zeile 10).
        wageReplacementEur: sumEuroAmounts(
          wageReplacementFrom(a.answers) ?? 0, wageReplacementFrom(bAnswers) ?? 0,
          a.accidentBenefitEur ?? 0, b?.kind === 'ok' ? (b.accidentBenefitEur ?? 0) : 0,
        ),
      })
    }
    const estimate = jointEstimate()
    if (estimate.kind !== 'spanne') return { kind: 'nicht-moeglich', reason: estimate.reason }
    const { childAllowanceUsed: _k, churchTax, ...range } = estimate
    const laterCount = a.laterCount + (b && b.kind !== 'offen' ? b.laterCount : 0)
    return {
      ...range,
      result: widenForLaterAmounts(range.result, laterCount),
      churchTaxOpen: churchTax.kind === 'offen',
      churchTax,
      jointAssessment: true,
      ...(laterCount > 0 ? { laterAmounts: laterCount } : {}),
    }
  }

  /**
   * Person B's business (ADR-0101 §22): with an account of their own it is B's own book; a Person B whom A
   * records (a shadow id, or none) has the book in A's account as person B, where the business screens keep it.
   */
  private businessOfPersonB(link: { readonly personAUserId: string; readonly personBUserId: string | null }, year: number) {
    return link.personBUserId && !isShadowId(link.personBUserId) ? this.businessOf(link.personBUserId, year) : this.businessOf(link.personAUserId, year, 'B')
  }

  /** One spouse's wage income for the couple estimate; kind 'none' when they have none. `ownBusiness` finds the spouse's business. */
  private async income(
    userId: string,
    year: number,
    inputs: EstimateInputs,
    ownBusiness: () => Promise<unknown> = () => this.businessOf(userId, year),
  ): Promise<IndividualIncome> {
    const {
      wageTaxCertificate: lstbRecord,
      interviewRows,
      salaryStatement: chRecord,
      commute: path,
    } = inputs
    const answers = answersFrom(interviewRows)
    const laterCount = countLaterAmounts(answers)
    const numbers = employeeFromAnswers(answers)
    const allowance = workExpensesAllowance(year, path)
    // Person B recorded by the user answers only the Grenzgänger questions, never the minimal gate.
    const answersCrossBorder = answers.ausland === CH_FOREIGN || answers['ch-wohnsitz'] !== undefined
    if (chRecord && answersCrossBorder && crossBorderStatusFromAnswers(answers, year, chRecord) === 'kein-grenzgaenger') return { kind: 'exempt' }
    if (chRecord && (answersCrossBorder || lstbRecord === null)) {
      const swissEmployment = (): IndividualIncome => {
        if (crossBorderStatusFromAnswers(answers, year, chRecord) === null) return { kind: 'offen', missing: ['grenzgaenger-status'] }
        const values = salaryRappenFromRecord(chRecord)
        const exchangeRate = exchangeRateFromRecord(chRecord)
        const nGre = chRecord.nGre
        const missing = [...(sicknessClaimOpen(nGre.taggeldQuelle, nGre.steuerfreiesKrankentaggeldChf) ? ['taggeld-anspruch'] : []), ...(exchangeRate === null ? ['wechselkurs'] : []), ...(nGre.pkArbeitnehmerChf === null ? ['pk-obligatorium'] : [])]
        if (values['bruttolohn-total'] === undefined) missing.unshift('bruttolohn-total')
        if (missing.length > 0 || exchangeRate === null) return { kind: 'offen', missing }
        if (allowance === null) return commuteOpen()
        const nGreInput = nGreRappenFromRecord(chRecord, exchangeRate)
        if (swissPremiumMissing(nGreInput)) return { kind: 'offen', missing: ['beitrag-fehlt'] }
        if (swissContributionConflict(nGreInput, 'rappen')) return { kind: 'offen', missing: ['beitrag-pruefen'] }
        const nGreAmounts = annexNGreMinor(nGreInput)
        const { assessed } = nGreAmounts
        const premium = chRecord?.krankenkasseChf ?? asRappen(0)
        // A German certificate that is there but not complete must not silently drop out of a job-change year.
        if (lstbRecord !== null && hasAnyLstbValue(lstbRecord) && completeGermanWage(lstbRecord) === null) {
          const state = wageTaxCertificateStatus(wageAmountsForEstimate(lstbRecord))
          return { kind: 'offen', missing: state.kind === 'unvollstaendig' ? [...state.open, ...state.unclear] : state.kind === 'widerspruch' ? state.conflicts.map((w) => w.kind) : [] }
        }
        const germanWage = completeGermanWage(lstbRecord)
        const swissHealth = swissHealthLine(premium, exchangeRate.rate, answers, numbers.healthCareContributions)
        const supplementary = convertRappen(nGre.krankenkasseZusatzChf ?? asRappen(0), exchangeRate.rate)
        const swissProvision = swissProvisionLines(nGreAmounts, swissHealth, supplementary, nGre.kvZuschussAnspruch === true)
        const germanProvision = germanWage ? germanProvisionLines(lstbRecord) : null
        const crossBorder = {
          // As the tax office converts: the CHF total at the rate, the wage rounded down, the credit up (ADR-0094).
          wageEur: euroFromCents(assessed.wageEur),
          swissWithholdingEur: euroFromCents(assessed.withholdingTaxEur),
          pensionContributionsEur: euroFromCents(assessed.pensionEmployeeEur),
          otherProvisionEur: euroFromCents(assessed.otherProvisionEur),
          commuteAllowance: sumEuroAmounts(allowance, numbers.relocationCosts, numbers.trainingCosts, euroFromCents(nGreAmounts.nbuvWorkExpenses.eur)),
          selfPaidHealthCare: euroFromCents(swissHealth),
        }
        if (germanWage) {
          // A change of job during the year: both employers' wages and both credits (ADR-0079).
          return {
            kind: 'ok',
            donations: numbers.donations,
            laterCount,
            answers,
            accidentBenefitEur: euroFromCents(nGreAmounts.eur.z10),
            spouse: {
              kind: 'mixed',
              grossWage: germanWage.bruttoarbeitslohn,
              wageTax: germanWage.lohnsteuer,
              socialSecurity: deductibleSocialSecurity(germanWage.sozialversicherung, lstbRecord),
              ...crossBorder,
              ...soliWithheld(lstbRecord),
              // Exact only with the lines of the German certificate; otherwise the range stays.
              ...(germanProvision ? { provision: addProvision(germanProvision, swissProvision) } : {}),
            },
          }
        }
        return {
          kind: 'ok',
          donations: numbers.donations,
          laterCount,
          answers,
          accidentBenefitEur: euroFromCents(nGreAmounts.eur.z10),
          // The same figures as a change-of-job year, so both get the NBUV half and count the Swiss KV once (ADR-0090).
          spouse: { kind: 'crossBorder', ...crossBorder, provision: swissProvision },
        }
      }
      return swissEmployment()
    }
    if (lstbRecord === null) {
      // A spouse living on a pension (Anlage R): its taxable share counts in the couple's estimate (ADR-0088).
      const { pension: pensionRecord } = await this.cases.read(userId, year, ['pension'])
      if (pensionRecord?.rentenart) {
        const item = pensionInCents(pensionDataFromRecord(pensionRecord), year)
        if (item === null) return { kind: 'offen', missing: ['rente'] }
        return { kind: 'ok', donations: numbers.donations, laterCount, answers, spouse: { kind: 'pension', taxablePensionEur: euroFromCents(item.amount) } }
      }
      // A spouse who lives on the business (ADR-0101): the provision paid outside a wage.
      if ((await ownBusiness()) !== null) {
        return {
          kind: 'ok',
          donations: numbers.donations,
          laterCount,
          answers,
          spouse: { kind: 'selfEmployed', provision: selfPaidProvisionFromAnswers(answers) },
        }
      }
      return { kind: 'none', laterCount, answers }
    }
    const state = wageTaxCertificateStatus(wageAmountsForEstimate(lstbRecord))
    if (state.kind === 'unvollstaendig') return { kind: 'offen', missing: [...state.open, ...state.unclear] }
    if (state.kind === 'widerspruch') return { kind: 'offen', missing: state.conflicts.map((w) => w.kind) }
    if (allowance === null) return commuteOpen()
    return {
      kind: 'ok',
      donations: numbers.donations,
      laterCount,
      answers,
      spouse: {
        kind: 'employee',
        grossWage: state.bruttoarbeitslohn,
        wageTax: state.lohnsteuer,
        socialSecurity: deductibleSocialSecurity(state.sozialversicherung, lstbRecord),
        commuteAllowance: allowance + numbers.relocationCosts + numbers.trainingCosts,
        selfPaidHealthCare: numbers.healthCareContributions,
        ...soliWithheld(lstbRecord),
        ...employeeProvision(lstbRecord, numbers.healthCareContributions),
      },
    }
  }
}

/** A pensioner's business (ADR-0101 §22): profit, losses, prepayments and the provision he pays himself. */
function pensionerBusinessInputs(own: { business: BusinessIncome; losses: LossCarry }, answers: Answers) {
  const provision = selfPaidProvisionFromAnswers(answers)
  const prepaymentsEur = amountAnswer(answers, 'vorauszahlungen')
  return {
    business: own.business,
    losses: own.losses,
    ownProvision: { pensionEur: provision.pensionOwnEur, otherEur: provision.otherEur },
    ...(prepaymentsEur > 0 ? { prepayments: { incomeTaxEur: prepaymentsEur } } : {}),
  }
}

const NO_PROVISION: PersonProvision = {
  pensionOwnEur: 0,
  pensionEmployerEur: 0,
  healthBasicEur: 0,
  healthWithSickPayEur: 0,
  careEur: 0,
  employerSubsidyEur: 0,
  otherEur: 0,
  reducedOtherCap: false,
}

/** The provision lines of a Swiss employment (Anlage N-Gre Zeilen 82, 85, 88 and the Krankenkasse). */
/** Kz 333 and 433 are separate whole-euro boxes even in a joint return. */
function swissHealthLine(premium: Rappen, rate: number, answers: Answers, interviewContribution: number): Cents {
  const insurance = ceilToUnit(convertRappen(premium, rate), WHOLE_EURO)
  return countsInterviewHealthInsurance(answers, premium > 0) ? asCents(insurance + centsFromEuro(interviewContribution)) : insurance
}

function swissProvisionLines(nGre: NGreAmounts<Rappen, Cents>, healthBasic: Cents, supplementary: Cents, subsidised: boolean): PersonProvision {
  return {
    ...NO_PROVISION,
    pensionOwnEur: euroFromCents(nGre.assessed.pensionEmployeeEur),
    pensionEmployerEur: euroFromCents(nGre.assessed.pensionEmployerEur),
    // A Swiss Krankenkasse pays no Krankengeld: nothing is cut (Anlage Vorsorgeaufwand Zeile 29).
    healthBasicEur: euroFromCents(healthBasic),
    otherEur: euroFromCents(asCents(nGre.assessed.otherProvisionEur + supplementary)),
    // Anlage Vorsorgeaufwand Zeile 49: without a subsidy to the health insurance the cap is 2.800 €.
    reducedOtherCap: subsidised,
  }
}

/** The provision lines of a German certificate (Zeilen 22–27); null until every line the core needs is recorded. */
function germanProvisionLines(record: WageTaxCertificateRecord | null): PersonProvision | null {
  const lines = provisionFromWageTaxCertificate(socialLinesForEstimate(record))
  return lines.kind === 'known' ? lines.provision : null
}

function addProvision(a: PersonProvision, b: PersonProvision): PersonProvision {
  return sumProvision(a, b)
}

/** An employee's provision lines plus what they pay themselves (already in its deductible amount). */
function employeeProvision(record: WageTaxCertificateRecord | null, selfPaidHealthCare: number): { provision?: PersonProvision } {
  const lines = germanProvisionLines(record)
  return lines ? { provision: { ...lines, healthBasicEur: lines.healthBasicEur + selfPaidHealthCare } } : {}
}

/** LStB Zeile 5 as recorded; without it the core is told to derive the Soli from the wage tax. */
function soliWithheld(record: WageTaxCertificateRecord | null): { soliWithheldEur: SoliWithheld } {
  const value = record?.solidaritaetszuschlag
  return { soliWithheldEur: value == null ? 'derive-from-wage-tax' : euroFromCents(value) }
}

function hasAnyLstbValue(record: WageTaxCertificateRecord): boolean {
  return record.bruttoarbeitslohn !== null || record.lohnsteuer !== null || record.sozialversicherung !== null
}

type CapitalAmounts = Pick<CapitalRecord, 'kapitalertraege' | 'kapitalertragsteuer' | 'solidaritaetszuschlag'> & Partial<Pick<CapitalRecord, 'kirchensteuer' | 'inhaber'>>

function capitalForEstimate(record: CapitalAmounts | null, year: IncomeTaxYear, joint: boolean) {
  const count = (value: CapitalCell | undefined) => typeof value === 'number' ? value : asCents(0)
  return capitalInCents(year, record === null ? null : {
    incomeEur: count(record.kapitalertraege),
    capitalGainsTaxWithheldEur: count(record.kapitalertragsteuer),
    soliWithheldEur: count(record.solidaritaetszuschlag),
    churchTaxWithheldEur: count(record.kirchensteuer),
    owner: record.inhaber ?? null,
  }, joint)
}

export function singleCapital(record: CapitalAmounts, year: IncomeTaxYear): SingleCapital {
  const result = capitalForEstimate(record, year, false)
  return {
    incomeEur: euroFromCents(result.incomeEur), withheldEur: euroFromCents(result.withheldEur),
    churchTaxWithheldEur: euroFromCents(result.churchTaxWithheldEur),
  }
}

export function flatRateCapital(record: CapitalAmounts | null, year: IncomeTaxYear): CoupleCapital {
  const result = capitalForEstimate(record, year, true)
  return {
    incomeEur: euroFromCents(result.incomeEur), withheldEur: euroFromCents(result.withheldEur),
    incomeOfBEur: euroFromCents(result.incomeOfBEur), churchTaxWithheldEur: euroFromCents(result.churchTaxWithheldEur),
  }
}

/** The German certificate of the year when it is complete and consistent; otherwise it stays out. */
/**
 * The employee's insurance contributions per LStB less the employer's tax-free subsidies to health and
 * care insurance (Zeile 24): § 10 Abs. 2 Satz 1 Nr. 1 EStG deducts only what the employee bore (ADR-0090).
 */
function deductibleSocialSecurity(sozialversicherung: number, record: WageTaxCertificateRecord | null): number {
  return deductibleSocialSecurityEur(sozialversicherung, record?.zuschuesseKvPv == null ? null : euroFromCents(record.zuschuesseKvPv))
}

function completeGermanWage(record: Parameters<typeof wageAmountsForEstimate>[0] | null) {
  if (record === null) return null
  const state = wageTaxCertificateStatus(wageAmountsForEstimate(record))
  return state.kind === 'vollstaendig' ? state : null
}

function countLaterAmounts(answers: Answers): number {
  return laterAmountSteps(answers).length
}

function jointChurchTax(first: EstimateInputs, second: EstimateInputs | null) {
  const churchA = churchTaxInput(first.masterData, first.wageTaxCertificate, 'with-spouse-line', 0)
  const churchB = churchTaxInput(second?.masterData ?? first.masterData, second?.wageTaxCertificate ?? null, 'with-spouse-line', 0)
  return {
    state: churchA.state,
    postalCode: churchA.postalCode,
    a: { membership: churchA.membership, withheld: churchA.withheld },
    // Person B's confession is their own; without master data for B it is unknown, never "none".
    b: { membership: second?.masterData ? churchB.membership : { kind: 'unknown' as const }, withheld: churchB.withheld },
  }
}

function jointHouseholdReduction(a: Answers, b: Answers, year: IncomeTaxYear): number {
  return jointHouseholdServicesFromAnswers(a, b, year).totalReductionEur
}

/** The Anlage V mask of one object as the core's rental surplus takes it (§ 21 EStG with § 7 Abs. 4 EStG). */
function rentalSurplus(o: TaxCaseRecords['rentals'][number], taxYear: number): RentalSurplus<Cents> {
  const cents = (field: 'mieteinnahmen' | 'werbungskosten' | 'anschaffungskosten' | 'umlagen' | 'schuldzinsen') => {
    const value = o[field]
    if (value == null || value === 'unklar') return asCents(0)
    if (!Number.isSafeInteger(value) || value < 0 || value % WHOLE_EURO !== 0) throw new Error(`The stored value of "vermietung.${field}" is not a whole-euro amount.`)
    return value
  }
  // The repair invoices of the year are deducted beside the ongoing costs, unless they go into the AfA (§ 6 Abs. 1 Nr. 1a EStG).
  const repairs = immediatelyDeductibleRepairsCents({
    repairs: o.erhaltungsaufwand ?? [],
    acquiredOn: o.anschaffungsdatum ?? null,
    buildingCostEur: cents('anschaffungskosten'),
    taxYear,
  })
  return rentalSurplusCents({
    taxYear,
    rentEur: cents('mieteinnahmen'),
    apportionedCostsEur: cents('umlagen'),
    workExpensesEur: asCents(cents('werbungskosten') + repairs),
    debtInterestEur: cents('schuldzinsen'),
    buildingCostEur: cents('anschaffungskosten'),
    completionYear: o.baujahr && /^\d+$/.test(o.baujahr) ? Number(o.baujahr) : null,
    acquisitionDate: o.anschaffungsdatum ?? null,
  })
}

/** Life situations the estimate cannot price yet; wage replacement benefits are priced (§ 32b, UX review K3). */
/**
 * Cases the estimate does not cover. A Midijob or side job beside an employment means two wage tax
 * certificates; beside a business without other employment it is the only one, which the
 * self-employed estimate takes (ADR-0101 §22).
 */
function specialCircumstance(answers: Answers, sideJobIsOnlyWage = false): boolean {
  return isUnpricedCircumstance(answers, sideJobIsOnlyWage)
}

/** Wage replacement benefits of the year: 0 without, the amount with, null when „Ja“ is answered but the amount is missing. */
function wageReplacementFrom(answers: Answers): number | null {
  if (answers.lohnersatz !== 'Ja') return 0
  return amountFromAnswer(answers['lohnersatz-betrag'])
}

/** What the estimate reports when the stored commute cannot be priced: the user fixes it on the commute screen. */
function commuteOpen(): { kind: 'offen'; missing: string[] } {
  return { kind: 'offen', missing: ['entfernungspauschale'] }
}

function withEstimateExtras(estimate: TaxEstimate, laterCount: number): TaxEstimateStatus {
  if (estimate.kind !== 'spanne') return { kind: 'nicht-moeglich', reason: estimate.reason }
  return {
    ...estimate,
    result: widenForLaterAmounts(estimate.result, laterCount),
    churchTaxOpen: estimate.churchTax?.kind === 'offen',
    ...(laterCount > 0 ? { laterAmounts: laterCount } : {}),
  }
}

/** Bundesland from the PLZ of the master data; null when unknown or when the PLZ spans two Länder. */
function stateFromPostalCode(plz: string | null | undefined): GermanState | null {
  return germanStateOfPostalCode(plz)
}

/**
 * Church tax facts of one person (#450 Teil 6F, ADR-0063): confession and residence from the master
 * data, the withheld church tax from the LStB (Zeile 6, for a married person plus Zeile 7).
 */
function churchTaxInput(
  masterData: { religion?: string | null; plz?: string | null; kirchensteuerpflichtig?: boolean | null } | null | undefined,
  lstbRecord: WageTaxCertificateRecord | null,
  lines: 'own' | 'with-spouse-line',
  children: number,
): ChurchTaxInput {
  const own = lstbRecord?.kirchensteuer
  const spouse = lines === 'with-spouse-line' ? lstbRecord?.kirchensteuerEhegatte ?? 0 : 0
  const withheld = own == null ? null : euroFromCents(asCents(own + spouse))
  return {
    membership: churchMembership(masterData?.religion, masterData?.kirchensteuerpflichtig),
    state: stateFromPostalCode(masterData?.plz),
    postalCode: masterData?.plz ?? null,
    withheld,
    children,
  }
}

/** A whole-euro amount behind a „Ja“ gate; „später“, „Nein“ or nothing count as 0. */
function amountAnswer(answers: Answers, gate: 'vorauszahlungen'): number {
  if (answers[`${gate}-gate`] !== 'Ja') return 0
  return storedWholeEuros(answers[`${gate}-betrag`], `${gate}-betrag`)
}

/** Use the same records for childcare, relief and the church tax estimate. */
function childcareDeduction(children: TaxCaseRecords['children'], year: number): number {
  return euroFromCents(asCents(children.reduce((sum, child) => sum + childcareDeductionCents(year, child.childcareEur, child.geburtsdatum), 0)))
}

function childrenForRelief(answers: Answers, recorded: number): number {
  if (answers.kinder === undefined || answers.kinder === 'Nein') return 0
  return recorded || (answers.kinder === '2 oder mehr' ? 2 : 1)
}

function isSingleParent(answers: Answers): boolean {
  return (
    answers.kinder !== undefined &&
    answers.kinder !== 'Nein' &&
    (answers.familienstand === 'Ledig' ||
      answers.familienstand === 'Geschieden oder getrennt' ||
      answers.familienstand === 'Verwitwet') &&
    answers['ae-weitere-person'] !== 'Ja' &&
    answers['ae-haushaltsgemeinschaft'] !== 'Ja'
  )
}

type IndividualIncome =
    | {
        kind: 'ok'
        spouse: SpouseIncome
        donations: number
        laterCount: number
        answers: Answers
        /** Daily benefit of the Swiss accident insurance taken out of the wage: under the progression clause (§ 32b EStG). */
        accidentBenefitEur?: number
      }
    | { kind: 'offen'; missing: string[] }
    | { kind: 'none'; laterCount: number; answers: Answers }
    | { kind: 'exempt' }

/** Decimal engine boundary for existing estimate callers. */
export function businessForEstimate(source: NonNullable<Awaited<ReturnType<BusinessEstimateSource['estimateInput']>>>): { business: BusinessIncome; losses: LossCarry } {
  const { business, losses } = source
  const { extraordinary, retained } = business.special ?? {}
  return {
    business: {
      selfEmployedEur: euroFromCents(business.selfEmployedEur ?? asCents(0)),
      tradeEur: euroFromCents(business.tradeEur ?? asCents(0)),
      tradeWithoutTradeTaxEur: business.tradeWithoutTradeTaxEur === undefined ? undefined : euroFromCents(business.tradeWithoutTradeTaxEur),
      tradeTax: business.tradeTax?.map(t => ({ baseAmountEur: euroFromCents(t.baseAmountEur), tradeTaxEur: euroFromCents(t.tradeTaxEur) })),
      special: business.special && {
        extraordinary: extraordinary && {
          method: extraordinary.method, gainEur: euroFromCents(extraordinary.gainEur),
          fifthGainEur: extraordinary.fifthGainEur === undefined ? undefined : euroFromCents(extraordinary.fifthGainEur),
        },
        retained: retained && {
          favouredEur: euroFromCents(retained.favouredEur), taxEur: euroFromCents(retained.taxEur), recaptureEur: euroFromCents(retained.recaptureEur),
        },
      },
    },
    losses: {
      carriedForwardEur: euroFromCents(losses.carriedForwardEur),
      carriedBackEur: losses.carriedBackEur === undefined ? undefined : euroFromCents(losses.carriedBackEur),
    },
  }
}

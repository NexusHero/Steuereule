import { legacyEstimate, sumCents, tariffEuros, wholeShare, type EstimateCounts } from './estimate-money'
import { asCents, centsFromEuro, euroFromCents, ceilToUnit, floorToUnit, WHOLE_EURO, roundHalfUp, type Cents } from '../common/cents'
import { incomeTax, isSupportedIncomeTaxYear, soliExemptionLimits, solidaritaetszuschlagInCents, type IncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
import type { BurdenChildrenBracket } from '../domains/extraordinary-burdens'
import { churchTaxOnIncomeCents, type ChurchMembership, type EstimateChurchTax } from '../domains/church-tax'
import { childTaxAllowance } from '../domains/children'
import type { GermanState } from '../common/postal-codes'
import type { Range } from '../common/range'
import { deductibleProvisionCents, type PersonProvision, type ProvisionDeduction } from '../domains/provision'
import type { SingleCapital } from '../domains/capital'
import { estimateCase, type IncomeFacts } from './estimate-case'
import { flatTaxOnCapital } from './capital-flat-tax'
import { crossBorderOtherProvision, socialSecurityProvision } from './estimate-parts'
import { businessTotal, creditBasisCents, type BusinessEstimate, type BusinessIncome, type LossCarry, type Prepayments } from './business-income'

/** What the estimate needs to know about the church tax of one person. */
export interface ChurchTaxInput {
  readonly membership: ChurchMembership
  /** Bundesland of residence (from the PLZ in the master data); null = unknown → rate 8–9 %. */
  readonly state: GermanState | null
  readonly postalCode: string | null
  /** LStB Zeilen 6 + 7; null = not entered yet. */
  readonly withheld: number | null
  /** Children with a Kinderfreibetrag — § 51a Abs. 2 EStG measures the church tax after them. */
  readonly children: number
}

/**
 * The steps behind an estimate (ADR-0052 amendment 3): what each person earned after Werbungskosten, how
 * the provision is made up, and how the tariff tax becomes the income tax of the result. Where the
 * estimate is a range, these are the ends of the same range.
 */
export interface EstimateBreakdown {
  /** Einkünfte aus nichtselbständiger Arbeit or pension per person (A first), after Werbungskosten. */
  readonly persons?: readonly {
    readonly incomeEur: number
    /** Kept separate for forms that print each type of business income on its own line. */
    readonly businessIncomeEur?: number
    /** Own provision at the upper end of the taxable-income estimate, for separate assessment. */
    readonly separateProvisionEur?: number
    readonly workExpensesEur: number
    readonly creditedTaxEur: number
    /** All wages of the person (German and Swiss together) before Werbungskosten; absent for a pension or a business alone. */
    readonly grossWageEur?: number
    /** The wage tax and creditable Swiss withholding tax credited, without Soli and without any prepayment. */
    readonly wageTaxEur?: number
    /** The Soli credited as withheld with a German wage, and where the amount comes from; absent without one. */
    readonly soliWithheld?: SoliWithheldCredit
  }[]
  readonly rentalSurplusEur?: number
  /** Summe der Einkünfte, before losses, provision and Sonderausgaben. */
  readonly totalIncomeEur: number
  /** The lines of the Vorsorge deduction, when every person's lines are known (ADR-0094). */
  readonly provision?: ProvisionDeduction
  /** § 33 EStG: what is deducted after the zumutbare Belastung. */
  readonly extraordinaryBurdenEur: number
  /** Günstigerprüfung § 31 EStG: the allowance wins only when it saves more than the Kindergeld. */
  readonly childAllowance?: { readonly allowanceEur: number; readonly childBenefitEur: number; readonly used: boolean }
  /** Tariff tax on the taxable income (after the child allowance when it is used), before reductions. */
  readonly tariffTax: Range
  /** § 35a EStG, as far as it reduced the tax. */
  readonly householdReductionEur: number
  /** § 32d Abs. 1 EStG: flat tax on capital income not taxed at source, part of the income tax. */
  readonly capitalFlatTaxEur?: number
  /** § 32b EStG: the tax-free income that raised the rate of the tariff above (negative: repaid benefits that lowered it); absent when none. */
  readonly progressionIncomeEur?: number
}

/**
 * The Solidaritätszuschlag withheld with the wage tax (§ 36 Abs. 2 Nr. 2 EStG credits what the LStB
 * Zeile 5 certifies): the recorded amount, or `'derive-from-wage-tax'` when the line is not recorded. The
 * derived amount is the Soli on the year's wage tax under the single exemption limit (§ 3 Abs. 3, § 4
 * SolZG); it can differ from what was withheld (pay periods, § 3 Abs. 2a SolZG for children), so the
 * caller says which one it gives.
 */
export type SoliWithheld = number | 'derive-from-wage-tax'

/** The Soli an estimate credited as withheld: from the certificate, or derived because the line is missing. */
export interface SoliWithheldCredit<M extends number = number> {
  readonly eur: M
  readonly source: 'certificate' | 'derived-from-wage-tax'
}

/** § 36 Abs. 2 Nr. 2 EStG: resolves the caller's choice to the Soli credited as withheld and names its source. */
export function soliWithheldCredit(soli: SoliWithheld, wageTaxEur: number, year: IncomeTaxYear): SoliWithheldCredit {
  const credit = soliWithheldCreditCents(soli === 'derive-from-wage-tax' ? soli : centsFromEuro(soli), centsFromEuro(wageTaxEur), year)
  return { ...credit, eur: euroFromCents(credit.eur) }
}

/** § 36 EStG: keep the actual certificate amount whenever it is available. */
export function soliWithheldCreditCents(soli: Cents | 'derive-from-wage-tax', wageTax: Cents, year: IncomeTaxYear): SoliWithheldCredit<Cents> {
  return soli === 'derive-from-wage-tax' ? { eur: asCents(solidaritaetszuschlagInCents(tariffEuros(wageTax), soliExemptionLimits(year).single)), source: 'derived-from-wage-tax' } : { eur: soli, source: 'certificate' }
}

export type TaxEstimate =
  | {
      readonly kind: 'spanne'
      readonly werbungskosten: number
      readonly provision: Range
      readonly specialExpenses: number
      readonly taxableIncome: Range
      readonly incomeTax: Range
      readonly solidaritaetszuschlag: Range
      readonly anrechnung: number
      /** Positive = Erstattung, negative = Nachzahlung. */
      readonly result: Range
      /** Present when the caller passed the church tax facts. */
      readonly churchTax?: EstimateChurchTax
      /** Present when the caller passed Gewinneinkünfte, losses or prepayments (ADR-0101). */
      readonly business?: BusinessEstimate
      /** How the figures above come about; for explaining the estimate, never a second calculation. */
      readonly breakdown?: EstimateBreakdown
    }
  | { readonly kind: 'nicht-moeglich'; readonly reason: 'jahr-ohne-tarif' }

/**
 * Income of a single person beside the wage, pension or profit the estimate is built on. Every single
 * estimate takes it, so none leaves these Einkunftsarten out.
 */
export interface OtherIncomeInput {
  /**
   * Einkünfte aus Vermietung und Verpachtung (§ 21 EStG): the surplus of all objects, negative for a loss.
   * Part of the Summe der Einkünfte (§ 2 Abs. 1 Satz 1 Nr. 6, Abs. 3 EStG).
   */
  readonly rentalSurplusEur?: number | undefined
  /** Capital income taxed with the return at the flat rate (§ 32d Abs. 1 EStG) and what the banks withheld on it. */
  readonly capital?: SingleCapital | undefined
}

export interface EmployeeEstimateInput extends OtherIncomeInput {
  readonly year: number
  readonly bruttoarbeitslohn: number
  readonly lohnsteuer: number
  /**
   * LStB Zeile 5, or the explicit choice to derive it from the wage tax. Optional only because the
   * assistant's what-if guess in interview/advisor.ts (owned elsewhere) does not pass it yet; absent, the Soli
   * is derived, and `breakdown.persons[0].soliWithheld.source` says so. Every other caller passes it.
   */
  readonly soliWithheldEur?: SoliWithheld | undefined
  readonly sozialversicherung: number
  readonly commuterAllowance: number
  readonly otherIncomeRelatedExpenses: number
  readonly donations: number
  readonly childcareDeductionEur?: number | undefined
  readonly turnoverAndPayrollEur?: number | undefined
  readonly selfPaidKvPv: number
  /** § 35a EStG tax reduction in EUR (optional, defaults to 0). */
  readonly householdReductionEur?: number | undefined
  /** § 33 EStG self-paid medical expenses in EUR (optional, defaults to 0). */
  readonly healthExpensesCent?: Cents | undefined
  /** § 24b EStG: single parent — the Entlastungsbetrag lowers the taxable income (and the GdE for § 33). */
  readonly singleParent?: boolean | undefined
  /** § 24b Abs. 2 Satz 2 EStG: children the relief counts (240 € more for each beyond the first; default 1). */
  readonly singleParentChildren?: number | undefined
  /** § 33 Abs. 3 EStG children bracket (defaults to '0'). */
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  /** Kirchensteuer facts; without them the estimate leaves church tax out (as before #450 6F). */
  readonly churchTax?: ChurchTaxInput | undefined
  /** Wage replacement benefits (Kurzarbeit-, Eltern-, Krankengeld …): tax-free, but under the progression clause (§ 32b EStG). A negative amount is the balance of benefits repaid above those received in the year (R 32b Abs. 3 EStR). */
  readonly wageReplacementEur?: number | undefined
  /** Gewinneinkünfte beside the main income (ADR-0101). */
  readonly business?: BusinessIncome | undefined
  /** § 10d EStG: Verlustvortrag and Rücktrag of the year. */
  readonly losses?: LossCarry | undefined
  /** Income tax and Soli prepaid by Vorauszahlungsbescheid. */
  readonly prepayments?: Prepayments | undefined
}

/** The EUR lines of the Anlage N-Gre (anlageNGreBetraege) plus what the user pays outside the salary. */
export interface CrossBorderEstimateInput extends OtherIncomeInput {
  readonly year: number
  /**
   * Wages of the same year from a German employer (Lohnsteuerbescheinigung), when the person changed to
   * a Swiss employer during the year (ADR-0079): added to the income, the provision and the credit.
   */
  readonly germanWage?:
    | {
        readonly gross: number
        readonly wageTax: number
        readonly socialSecurity: number
        /** Zeile 5 of that certificate, or the explicit choice to derive it from the wage tax. */
        readonly soliWithheldEur: SoliWithheld
      }
    | undefined
  /** Z. 23: Arbeitslohn after Familienzulagen. */
  readonly wageEur: number
  /** Z. 25: creditable Swiss withholding tax, at most 4.5 %. */
  readonly withholdingTaxEur: number
  /** Z. 85: employee AHV/IV plus Pensionskasse Obligatorium — treated like gesetzliche Rentenversicherung. */
  readonly retirementProvisionEur: number
  /** Z. 82: EO, ALV, Krankentaggeld and half the NBUV — sonstige Vorsorgeaufwendungen. */
  readonly otherProvisionEur: number
  /** Basic health and care insurance paid outside the salary (Swiss Krankenkasse, German KV/PV). */
  readonly healthInsuranceEur: number
  readonly commuterAllowance: number
  readonly donations: number
  readonly childcareDeductionEur?: number | undefined
  readonly turnoverAndPayrollEur?: number | undefined
  /** § 35a EStG tax reduction in EUR (optional, defaults to 0). */
  readonly householdReductionEur?: number | undefined
  /** § 33 EStG self-paid medical expenses in EUR (optional, defaults to 0). */
  readonly healthExpensesCent?: Cents | undefined
  /** § 24b EStG: single parent — the Entlastungsbetrag lowers the taxable income (and the GdE for § 33). */
  readonly singleParent?: boolean | undefined
  /** § 24b Abs. 2 Satz 2 EStG: children the relief counts (240 € more for each beyond the first; default 1). */
  readonly singleParentChildren?: number | undefined
  /** § 33 Abs. 3 EStG children bracket (defaults to '0'). */
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  /** Kirchensteuer facts; a Grenzgänger CH has no German church tax withheld (`withheld` is ignored). */
  readonly churchTax?: Omit<ChurchTaxInput, 'withheld'> | undefined
  /** Wage replacement benefits under the progression clause (§ 32b EStG). A negative amount is the balance of benefits repaid above those received in the year (R 32b Abs. 3 EStR). */
  readonly wageReplacementEur?: number | undefined
  /** Gewinneinkünfte beside the main income (ADR-0101). */
  readonly business?: BusinessIncome | undefined
  /** § 10d EStG: Verlustvortrag and Rücktrag of the year. */
  readonly losses?: LossCarry | undefined
  /** Income tax and Soli prepaid by Vorauszahlungsbescheid. */
  readonly prepayments?: Prepayments | undefined
}

/** What a single pensioner's estimate needs (Anlage R, UX review K3). */
export interface PensionerEstimateInput extends OtherIncomeInput {
  readonly year: number
  /** Gross annual pension — the statutory health and care insurance of pensioners is measured on it. */
  readonly grossPensionEur: number
  /** Taxable share (Besteuerungs- or Ertragsanteil, § 22 Nr. 1 Satz 3 Buchst. a EStG). */
  readonly taxablePensionEur: number
  readonly donations: number
  readonly childcareDeductionEur?: number | undefined
  readonly turnoverAndPayrollEur?: number | undefined
  /** Health and care contributions paid outside the pension (Sonderausgaben catalogue). */
  readonly selfPaidKvPv: number
  /** Privately insured: the self-paid contributions replace the statutory share deducted from the pension. */
  readonly privatelyInsured?: boolean | undefined
  /**
   * A pensioner with a business (ADR-0101 §22): own pension contributions (Basisrente, Versorgungswerk,
   * statutory RV) and other insurance, under the caps of § 10 Abs. 3 and 4 EStG.
   */
  readonly ownProvision?: { readonly pensionEur: number; readonly otherEur: number } | undefined
  readonly householdReductionEur?: number | undefined
  readonly healthExpensesCent?: Cents | undefined
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  /** Church tax is not withheld from a pension: `withheld` counts as 0. */
  readonly churchTax?: Omit<ChurchTaxInput, 'withheld'> | undefined
  /** Gewinneinkünfte beside the main income (ADR-0101). */
  readonly business?: BusinessIncome | undefined
  /** § 10d EStG: Verlustvortrag and Rücktrag of the year. */
  readonly losses?: LossCarry | undefined
  /** Income tax and Soli prepaid by Vorauszahlungsbescheid. */
  readonly prepayments?: Prepayments | undefined
}

/**
 * The part of the wage replacement benefits the progression clause counts (§ 32b Abs. 2 Satz 1 Nr. 1 EStG): the
 * benefits less the Arbeitnehmer-Pauschbetrag as far as it is not deductible from the wage. When actual Werbungskosten
 * above the lump sum are deducted from the wage, nothing of the lump sum comes off the benefits (BFH 25.9.2014,
 * III R 61/12, Leitsatz: the benefits are then „nicht um den Arbeitnehmer-Pauschbetrag zu vermindern“). Otherwise the
 * wage uses the lump sum up to its own amount (§ 9a Satz 2 EStG) and the rest reduces the benefits. Until 2026-12-01
 * this function read the ruling the other way and took the whole lump sum off the benefits, which put the rate and the
 * estimated tax too low.
 *
 * A negative amount is the year's balance of benefits repaid above those received (R 32b Abs. 3 EStR, negativer
 * Progressionsvorbehalt) and is counted as it is: the lump sum reduces Leistungen, it does not deepen a repayment.
 * That reading of Abs. 2 Satz 1 Nr. 1 for a negative balance is not verified against an official example.
 */
function progressionIncome(benefits: number | undefined, wages: number, actualWorkExpenses: number, employeeLumpSum: number): number {
  if (benefits === undefined || !Number.isFinite(benefits) || benefits === 0) return 0
  if (benefits < 0) return ceilToUnit(asCents(benefits), WHOLE_EURO)
  const unusedLumpSum = actualWorkExpenses > employeeLumpSum ? 0 : Math.max(0, employeeLumpSum - Math.max(0, wages))
  return Math.max(0, floorToUnit(asCents(benefits), WHOLE_EURO) - unusedLumpSum)
}

/** A ranged estimate of the Einkommensteuer for one single Angestellte — never a point value (product ADR-015). */
export function taxEstimateEmployee(e: EmployeeEstimateInput): TaxEstimate {
  return legacyEstimate<EmployeeEstimateInput, TaxEstimate>(e, taxEstimateEmployeeCents)
}

/** § 32a EStG: calculate from integer amounts throughout the assessment. */
export function taxEstimateEmployeeCents(e: EstimateCounts<EmployeeEstimateInput>): EstimateCounts<TaxEstimate> {
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const social = socialSecurityProvision(e.sozialversicherung, params.year)
  const provision = { from: sumCents(social.from, e.selfPaidKvPv), to: sumCents(social.to, e.selfPaidKvPv) }
  const werbungskosten = Math.max(centsFromEuro(params.lumpSums.employee), sumCents(e.commuterAllowance, e.otherIncomeRelatedExpenses))
  const soliWithheld = soliWithheldCreditCents(e.soliWithheldEur ?? 'derive-from-wage-tax', e.lohnsteuer, params.year)
  return estimate({
    year: e.year,
    einnahmen: e.bruttoarbeitslohn,
    werbungskosten,
    provision,
    donations: e.donations,
    childcareDeductionEur: e.childcareDeductionEur,
    turnoverAndPayrollEur: e.turnoverAndPayrollEur,
    alreadyPaid: (taxAmount) => sumCents(e.lohnsteuer, -taxAmount, soliWithheld.eur),
    anrechnung: e.lohnsteuer,
    soliWithheld,
    wageIncome: true,
    specialExpensesLumpSum: centsFromEuro(params.lumpSums.specialExpensesSingle),
    householdReductionEur: e.householdReductionEur,
    healthExpensesCent: e.healthExpensesCent,
    singleParent: e.singleParent,
    singleParentChildren: e.singleParentChildren,
    childrenBracket: e.childrenBracket,
    churchTax: e.churchTax,
    progressionIncomeEur: progressionIncome(e.wageReplacementEur, e.bruttoarbeitslohn, e.commuterAllowance + e.otherIncomeRelatedExpenses, centsFromEuro(params.lumpSums.employee)),
    business: e.business,
    losses: e.losses,
    prepayments: e.prepayments,
    rentalSurplusEur: e.rentalSurplusEur,
    capital: e.capital,
  })
}

/** A ranged estimate for a Grenzgänger CH: German tax against the creditable Swiss withholding tax (Art. 15a DBA). */
export function taxEstimateCrossBorder(e: CrossBorderEstimateInput): TaxEstimate {
  return legacyEstimate<CrossBorderEstimateInput, TaxEstimate>(e, taxEstimateCrossBorderCents)
}

/** § 32a EStG: calculate from integer amounts throughout the assessment. */
export function taxEstimateCrossBorderCents(e: EstimateCounts<CrossBorderEstimateInput>): EstimateCounts<TaxEstimate> {
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const otherDeductible = crossBorderOtherProvision(e.healthInsuranceEur, e.otherProvisionEur, params.year)
  const german = e.germanWage
  const social = socialSecurityProvision(german?.socialSecurity ?? 0, params.year)
  const provision = {
    from: sumCents(e.retirementProvisionEur, e.healthInsuranceEur, social.from),
    to: sumCents(e.retirementProvisionEur, otherDeductible, social.to),
  }
  const credited = sumCents(e.withholdingTaxEur, german?.wageTax ?? 0)
  const soliWithheld = german ? soliWithheldCreditCents(german.soliWithheldEur, german.wageTax, params.year) : undefined
  return estimate({
    year: e.year,
    einnahmen: e.wageEur + (german?.gross ?? 0),
    werbungskosten: Math.max(centsFromEuro(params.lumpSums.employee), e.commuterAllowance),
    provision,
    donations: e.donations,
    childcareDeductionEur: e.childcareDeductionEur,
    turnoverAndPayrollEur: e.turnoverAndPayrollEur,
    alreadyPaid: (taxAmount) => sumCents(credited, -taxAmount, soliWithheld?.eur ?? 0),
    anrechnung: credited,
    soliWithheld,
    wageIncome: true,
    specialExpensesLumpSum: centsFromEuro(params.lumpSums.specialExpensesSingle),
    householdReductionEur: e.householdReductionEur,
    healthExpensesCent: e.healthExpensesCent,
    singleParent: e.singleParent,
    singleParentChildren: e.singleParentChildren,
    childrenBracket: e.childrenBracket,
    churchTax: e.churchTax ? { ...e.churchTax, withheld: 0 } : undefined,
    progressionIncomeEur: progressionIncome(e.wageReplacementEur, e.wageEur + (german?.gross ?? 0), e.commuterAllowance, centsFromEuro(params.lumpSums.employee)),
    business: e.business,
    losses: e.losses,
    prepayments: e.prepayments,
    rentalSurplusEur: e.rentalSurplusEur,
    capital: e.capital,
  })
}

/**
 * A ranged estimate for a single pensioner (Anlage R): the taxable share less the pension lump sum, the
 * health and care insurance as Vorsorge, and no tax withheld — so the result is 0 or a back payment.
 */
export function taxEstimatePensioner(e: PensionerEstimateInput): TaxEstimate {
  return legacyEstimate<PensionerEstimateInput, TaxEstimate>(e, taxEstimatePensionerCents)
}

/** § 32a EStG: calculate from integer amounts throughout the assessment. */
export function taxEstimatePensionerCents(e: EstimateCounts<PensionerEstimateInput>): EstimateCounts<TaxEstimate> {
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const healthShare = params.provision.statutoryPensionerHealthShare
  const basic = e.privatelyInsured
    ? { from: e.selfPaidKvPv, to: e.selfPaidKvPv }
    : {
        from: sumCents(wholeShare(e.grossPensionEur, healthShare.from), e.selfPaidKvPv),
        to: sumCents(wholeShare(e.grossPensionEur, healthShare.to), e.selfPaidKvPv),
      }
  const provision = e.ownProvision ? { from: withOwnProvision(e.year, basic.from, e.ownProvision), to: withOwnProvision(e.year, basic.to, e.ownProvision) } : basic
  return estimate({
    year: e.year,
    einnahmen: e.taxablePensionEur,
    werbungskosten: Math.min(centsFromEuro(params.lumpSums.pension), e.taxablePensionEur),
    provision,
    donations: e.donations,
    childcareDeductionEur: e.childcareDeductionEur,
    turnoverAndPayrollEur: e.turnoverAndPayrollEur,
    alreadyPaid: (taxAmount) => -taxAmount,
    anrechnung: 0,
    specialExpensesLumpSum: centsFromEuro(params.lumpSums.specialExpensesSingle),
    householdReductionEur: e.householdReductionEur,
    healthExpensesCent: e.healthExpensesCent,
    childrenBracket: e.childrenBracket,
    churchTax: e.churchTax ? { ...e.churchTax, withheld: 0 } : undefined,
    business: e.business,
    losses: e.losses,
    prepayments: e.prepayments,
    rentalSurplusEur: e.rentalSurplusEur,
    capital: e.capital,
  })
}

/**
 * The basic health and care insurance plus a pensioner's own pension contributions and other insurance:
 * the pension under its Höchstbetrag, the other insurance only where the basic insurance leaves room
 * under the 1.900 € cap (§ 10 Abs. 4 Satz 2 EStG: the pension insurer pays half of the KVdR).
 */
function withOwnProvision(year: number, basicEur: Cents, own: { readonly pensionEur: Cents; readonly otherEur: Cents }): Cents {
  const d = deductibleProvisionCents(year, [
    { pensionOwnEur: own.pensionEur, pensionEmployerEur: asCents(0), healthBasicEur: basicEur, healthWithSickPayEur: asCents(0), careEur: asCents(0), employerSubsidyEur: asCents(0), otherEur: own.otherEur, reducedOtherCap: true },
  ])
  return d.totalEur
}

/** A single self-employed person, with or without a side job (ADR-0101). */
export interface SelfEmployedEstimateInput extends OtherIncomeInput {
  readonly year: number
  readonly business: BusinessIncome
  readonly losses?: LossCarry | undefined
  readonly prepayments?: Prepayments | undefined
  /** What the person paid for provision outside a wage (Anlage Vorsorgeaufwand), line by line. */
  readonly provision: PersonProvision
  /** A job beside the business: its Lohnsteuerbescheinigung and Werbungskosten. */
  readonly wage?:
    | {
        readonly gross: number
        readonly wageTax: number
        /** Zeile 5 of its certificate, or the explicit choice to derive it from the wage tax. */
        readonly soliWithheldEur: SoliWithheld
        readonly socialSecurity: number
        /** Werbungskosten actually paid; below the Arbeitnehmer-Pauschbetrag that one counts. */
        readonly workExpensesEur: number
      }
    | undefined
  readonly donations: number
  readonly childcareDeductionEur?: number | undefined
  readonly turnoverAndPayrollEur?: number | undefined
  readonly householdReductionEur?: number | undefined
  readonly healthExpensesCent?: Cents | undefined
  readonly singleParent?: boolean | undefined
  readonly singleParentChildren?: number | undefined
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  /** No church tax is withheld from a profit; with a side job `withheld` is its LStB Zeilen 6 + 7. */
  readonly churchTax?: ChurchTaxInput | undefined
}

/**
 * A ranged estimate for a single self-employed person: profit of Anlage S and G, § 10d, tariff, § 35,
 * Soli on the tax after § 35 (§ 3 Abs. 2 SolZG), church tax on the tax before it (§ 51a Abs. 2 Satz 3).
 */
export function taxEstimateSelfEmployed(e: SelfEmployedEstimateInput): TaxEstimate {
  return legacyEstimate<SelfEmployedEstimateInput, TaxEstimate>(e, taxEstimateSelfEmployedCents)
}

/** § 32a EStG: calculate from integer amounts throughout the assessment. */
export function taxEstimateSelfEmployedCents(e: EstimateCounts<SelfEmployedEstimateInput>): EstimateCounts<TaxEstimate> {
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const own = deductibleProvisionCents(e.year, [e.provision]).totalEur
  const wage = e.wage
  const social = socialSecurityProvision(wage?.socialSecurity ?? 0, params.year)
  const provision = { from: sumCents(own, social.from), to: sumCents(own, social.to) }
  // § 9a Satz 2 EStG: the lump sum comes off only up to the wage, so it never makes a loss.
  const werbungskosten = wage ? (wage.workExpensesEur > centsFromEuro(params.lumpSums.employee) ? wage.workExpensesEur : Math.min(centsFromEuro(params.lumpSums.employee), wage.gross)) : 0
  const soliWithheld = wage ? soliWithheldCreditCents(wage.soliWithheldEur, wage.wageTax, params.year) : undefined
  return estimate({
    year: e.year,
    einnahmen: wage?.gross ?? 0,
    werbungskosten,
    provision,
    donations: e.donations,
    childcareDeductionEur: e.childcareDeductionEur,
    turnoverAndPayrollEur: e.turnoverAndPayrollEur,
    alreadyPaid: (taxAmount) => sumCents(wage?.wageTax ?? 0, soliWithheld?.eur ?? 0, -taxAmount),
    anrechnung: wage?.wageTax ?? 0,
    soliWithheld,
    wageIncome: wage !== undefined,
    specialExpensesLumpSum: centsFromEuro(params.lumpSums.specialExpensesSingle),
    householdReductionEur: e.householdReductionEur,
    healthExpensesCent: e.healthExpensesCent,
    singleParent: e.singleParent,
    singleParentChildren: e.singleParentChildren,
    childrenBracket: e.childrenBracket,
    churchTax: e.churchTax ? { ...e.churchTax, withheld: wage ? e.churchTax.withheld : 0 } : undefined,
    business: e.business,
    losses: e.losses,
    prepayments: e.prepayments,
    rentalSurplusEur: e.rentalSurplusEur,
    capital: e.capital,
  })
}

interface SingleEstimateInput {
  readonly year: IncomeTaxYear
  readonly einnahmen: number
  readonly werbungskosten: number
  readonly provision: Range<Cents>
  readonly donations: number
  readonly childcareDeductionEur?: number | undefined
  readonly turnoverAndPayrollEur?: number | undefined
  readonly alreadyPaid: (incomeTaxAmount: number) => number
  readonly anrechnung: number
  /** The Soli credited as withheld with a German wage; absent without one. */
  readonly soliWithheld?: SoliWithheldCredit<Cents> | undefined
  readonly specialExpensesLumpSum: number
  readonly householdReductionEur?: number | undefined
  readonly healthExpensesCent?: Cents | undefined
  readonly singleParent?: boolean | undefined
  readonly singleParentChildren?: number | undefined
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  readonly churchTax?: ChurchTaxInput | undefined
  /** Tax-free income under the progression clause (§ 32b EStG); 0 or absent = the plain tariff. */
  readonly progressionIncomeEur?: number | undefined
  readonly business?: BusinessIncome<Cents> | undefined
  readonly losses?: LossCarry<Cents> | undefined
  readonly prepayments?: Prepayments | undefined
  /** The income is a wage (not a pension): the breakdown then names the wage and the wage tax of the person. */
  readonly wageIncome?: boolean | undefined
  readonly rentalSurplusEur?: number | undefined
  readonly capital?: SingleCapital | undefined
}

function singleIncome(input: SingleEstimateInput) {
  const params = getTaxYearParameters(input.year)
  const furtherChildren = Math.max(0, Math.floor(input.singleParentChildren ?? 1) - 1)
  const singleParentRelief = input.singleParent
    ? centsFromEuro(params.children.singleParentReliefEur + furtherChildren * params.children.singleParentAdditionalChildEur)
    : 0
  const otherIncome = input.einnahmen - input.werbungskosten
  const rentalSurplus = asCents(input.rentalSurplusEur ?? 0)
  // § 10 Abs. 1 Nr. 4 EStG: church tax paid in the year (here: withheld with the wage) is a Sonderausgabe; the
  // church tax on flat-taxed capital income is not (Halbsatz 2).
  const churchTaxPaid = input.churchTax?.membership.kind === 'member' ? (input.churchTax.withheld ?? 0) : 0
  const reductionEur = asCents(input.householdReductionEur ?? 0)
  const progression = asCents(input.progressionIncomeEur ?? 0)
  return {
    year: input.year,
    filing: 'einzel',
    people: [{ incomeEur: asCents(otherIncome), business: input.business }] as const,
    rentalSurplusEur: rentalSurplus,
    // § 24b is deducted from the Summe der Einkünfte, so it lowers the zvE as well (#450 Teil 6).
    singleParentReliefEur: asCents(singleParentRelief),
    losses: input.losses,
    healthExpensesCent: input.healthExpensesCent,
    childrenBracket: input.childrenBracket ?? '0',
    specialExpensesEur: sumCents(input.childcareDeductionEur ?? 0, churchTaxPaid),
    specialExpensesLumpSum: asCents(input.specialExpensesLumpSum),
    donationsEur: asCents(input.donations),
    turnoverAndPayrollEur: input.turnoverAndPayrollEur === undefined ? undefined : asCents(input.turnoverAndPayrollEur),
    special: input.business?.special,
    progressionEur: progression,
    // A single person's estimate makes no comparison of § 31 EStG: the Kindergeld stays, no allowance is deducted.
    childClaims: [],
    householdReductionEur: reductionEur,
  } satisfies IncomeFacts
}

function estimate(input: SingleEstimateInput): EstimateCounts<TaxEstimate> {
  const facts = singleIncome(input)
  const { rentalSurplusEur: rentalSurplus, progressionEur: progression, householdReductionEur: reductionEur } = facts
  // § 32d Abs. 1 EStG: capital income the return taxes bears the flat rate on top of the tariff, outside the zvE.
  const church = input.churchTax
  const capitalIncome = Math.max(0, input.capital?.incomeEur ?? 0)
  const capitalWithheld = input.capital?.withheldEur ?? 0
  const prepaid = sumCents(input.prepayments?.incomeTaxEur ?? 0, input.prepayments?.soliEur ?? 0)
  const { assessment: assessed, capital, settlement } = estimateCase({
    provision: input.provision,
    capitalTax: () => flatTaxOnCapital(input.year, [{ amountEur: capitalIncome, membership: church?.membership }], church, church !== undefined && church.membership.kind !== 'unknown'),
    churchOnIncome: ({ taxableIncome }) => church ? estimateChurchTax(input.year, church, taxableIncome, reductionEur) : undefined,
    bankChurchTax: input.capital?.churchTaxWithheldEur,
    balanceBeforeSoli: tax => sumCents(input.alreadyPaid(tax), capitalWithheld, prepaid),
    income: facts,
  })
  const { taxableIncome, incomeTax: incomeTaxOwed, soli: soliRange, credited } = assessed
  const { churchTax, result } = settlement
  const withBusiness = input.business !== undefined || input.losses !== undefined || input.prepayments !== undefined
  return {
    kind: 'spanne',
    werbungskosten: asCents(input.werbungskosten),
    provision: input.provision,
    specialExpenses: assessed.specialExpenses,
    taxableIncome,
    incomeTax: incomeTaxOwed,
    solidaritaetszuschlag: soliRange,
    anrechnung: sumCents(input.anrechnung, capitalWithheld, input.prepayments?.incomeTaxEur ?? 0),
    result,
    ...(churchTax ? { churchTax } : {}),
    breakdown: {
      persons: [{ incomeEur: facts.people[0].incomeEur, ...(input.business ? { businessIncomeEur: asCents(businessTotal(input.business)) } : {}), workExpensesEur: asCents(input.werbungskosten), creditedTaxEur: asCents(input.anrechnung), ...(input.wageIncome ? { grossWageEur: asCents(input.einnahmen), wageTaxEur: asCents(input.anrechnung) } : {}), ...(input.soliWithheld ? { soliWithheld: input.soliWithheld } : {}) }],
      ...(rentalSurplus !== 0 ? { rentalSurplusEur: rentalSurplus } : {}),
      totalIncomeEur: assessed.sumOfIncomeEur,
      extraordinaryBurdenEur: assessed.deductibleBurdenEur,
      tariffTax: { from: credited.from.taxEur, to: credited.to.taxEur },
      householdReductionEur: asCents(credited.to.taxEur - assessed.reducedTax.to),
      ...(capital.incomeTax.to > 0 ? { capitalFlatTaxEur: capital.incomeTax.to } : {}),
      ...(progression !== 0 ? { progressionIncomeEur: progression } : {}),
    },
    ...(withBusiness
      ? {
          business: {
            selfEmployedEur: input.business?.selfEmployedEur ?? asCents(0),
            tradeEur: input.business?.tradeEur ?? asCents(0),
            gdeEur: assessed.gdeBeforeLossesEur,
            losses: assessed.losses,
            tradeTaxCredit: { from: credited.from.creditEur, to: credited.to.creditEur },
            ...creditBasisCents(assessed.persons),
          },
        }
      : {}),
  }
}

/**
 * Church tax of one single person: § 51a Abs. 2 EStG measures it on the tax after the child
 * allowances, even where Kindergeld wins. A single parent gets half or the whole allowance (transfer),
 * so the basis is a range between both.
 */
function estimateChurchTax(year: IncomeTaxYear, church: ChurchTaxInput, zvE: Range<Cents>, reductionEur: number): EstimateChurchTax<Cents> {
  const perChild = centsFromEuro(childTaxAllowance(year))
  const children = Math.max(0, Math.floor(church.children))
  const basisFor = (z: number, allowance: number) =>
    asCents(Math.max(0, centsFromEuro(incomeTax(tariffEuros(Math.max(0, z - children * allowance)), year)) - roundHalfUp(asCents(reductionEur), WHOLE_EURO)))
  const amount = churchTaxOnIncomeCents({
    year,
    membership: church.membership,
    state: church.state,
    postalCode: church.postalCode,
    basis: { from: basisFor(zvE.from, perChild), to: basisFor(zvE.to, perChild / 2) },
    zvE,
  })
  if (amount.kind !== 'spanne') return amount
  if (church.withheld === null) return { kind: 'offen', reason: 'einbehalt-fehlt' }
  return { kind: 'spanne', due: amount.due, withheld: asCents(church.withheld), capOnApplication: amount.capOnApplication }
}

/**
 * Homeoffice-Pauschale (§ 4 Abs. 5 Satz 1 Nr. 6c EStG): per day worked at home, capped by days and
 * euros of the year (2022: 5 € / 120 days / 600 €; from 2023: 6 € / 210 days / 1.260 €). It is part of
 * the Werbungskosten, so it competes with the Arbeitnehmer-Pauschbetrag.
 */
export function homeOfficeAllowance(year: number, homeOfficeDays: number): number {
  if (!isSupportedIncomeTaxYear(year) || !Number.isFinite(homeOfficeDays) || homeOfficeDays <= 0) return 0
  const { dailyRateEur, maxDays, maxAnnualEur } = getTaxYearParameters(year).homeOffice
  return Math.min(Math.min(Math.floor(homeOfficeDays), maxDays) * dailyRateEur, maxAnnualEur)
}

/** § 3 Abs. 3, § 4 SolZG: the Soli on an income tax amount under the single exemption limit of the year. */

import { euroFromCents, roundToCents, type Cents } from '../common/cents'
import { incomeTax, isSupportedIncomeTaxYear, soliExemptionLimits, soliOnFlatTax, solidaritaetszuschlag, type IncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
import { applyHouseholdTaxReduction } from '../domains/household-services'
import { calculateExtraordinaryBurden, type BurdenChildrenBracket } from '../domains/extraordinary-burdens'
import { churchTaxOnIncome, type ChurchMembership, type EstimateChurchTax } from '../domains/church-tax'
import { childTaxAllowance } from '../domains/children'
import type { GermanState } from '../common/postal-codes'
import type { Range } from '../common/range'
import { deductibleProvision, type PersonProvision, type ProvisionDeduction } from '../domains/provision'
import { withSpecialTariffs } from '../domains/business/special-tariffs'
import type { SingleCapital } from '../domains/capital'
import { flatTaxOnCapital } from './capital-flat-tax'
import { afterTradeTaxCredit, businessTotal, creditBasis, creditPerson, lossesOfYear, type BusinessEstimate, type BusinessIncome, type LossCarry, type Prepayments } from './business-income'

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
export interface SoliWithheldCredit {
  readonly eur: number
  readonly source: 'certificate' | 'derived-from-wage-tax'
}

/** § 36 Abs. 2 Nr. 2 EStG: resolves the caller's choice to the Soli credited as withheld and names its source. */
export function soliWithheldCredit(soli: SoliWithheld, wageTaxEur: number, year: IncomeTaxYear): SoliWithheldCredit {
  return soli === 'derive-from-wage-tax' ? { eur: soliOn(wageTaxEur, year), source: 'derived-from-wage-tax' } : { eur: soli, source: 'certificate' }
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
  readonly selfPaidKvPv: number
  /** § 35a EStG tax reduction in EUR (optional, defaults to 0). */
  readonly householdReductionEur?: number | undefined
  /** § 33 EStG self-paid medical expenses in EUR (optional, defaults to 0). */
  readonly healthExpensesEur?: number | undefined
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
  /** § 35a EStG tax reduction in EUR (optional, defaults to 0). */
  readonly householdReductionEur?: number | undefined
  /** § 33 EStG self-paid medical expenses in EUR (optional, defaults to 0). */
  readonly healthExpensesEur?: number | undefined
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
  readonly healthExpensesEur?: number | undefined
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
  if (benefits < 0) return Math.ceil(benefits)
  const unusedLumpSum = actualWorkExpenses > employeeLumpSum ? 0 : Math.max(0, employeeLumpSum - Math.max(0, wages))
  return Math.max(0, Math.floor(benefits) - unusedLumpSum)
}

/** A ranged estimate of the Einkommensteuer for one single Angestellte — never a point value (product ADR-015). */
export function taxEstimateEmployee(e: EmployeeEstimateInput): TaxEstimate {
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const share = params.provision.socialSecurityDeductibleShare
  const provision = {
    from: Math.round(e.sozialversicherung * share.from) + e.selfPaidKvPv,
    to: Math.round(e.sozialversicherung * share.to) + e.selfPaidKvPv,
  }
  const werbungskosten = Math.max(params.lumpSums.employee, e.commuterAllowance + e.otherIncomeRelatedExpenses)
  const soliWithheld = soliWithheldCredit(e.soliWithheldEur ?? 'derive-from-wage-tax', e.lohnsteuer, params.year)
  return estimate({
    year: e.year,
    einnahmen: e.bruttoarbeitslohn,
    werbungskosten,
    provision,
    donations: e.donations,
    alreadyPaid: (taxAmount) => e.lohnsteuer - taxAmount + soliWithheld.eur,
    anrechnung: e.lohnsteuer,
    soliWithheld,
    wageIncome: true,
    specialExpensesLumpSum: params.lumpSums.specialExpensesSingle,
    householdReductionEur: e.householdReductionEur,
    healthExpensesEur: e.healthExpensesEur,
    singleParent: e.singleParent,
    singleParentChildren: e.singleParentChildren,
    childrenBracket: e.childrenBracket,
    churchTax: e.churchTax,
    progressionIncomeEur: progressionIncome(e.wageReplacementEur, e.bruttoarbeitslohn, e.commuterAllowance + e.otherIncomeRelatedExpenses, params.lumpSums.employee),
    business: e.business,
    losses: e.losses,
    prepayments: e.prepayments,
    rentalSurplusEur: e.rentalSurplusEur,
    capital: e.capital,
  })
}

/** A ranged estimate for a Grenzgänger CH: German tax against the creditable Swiss withholding tax (Art. 15a DBA). */
export function taxEstimateCrossBorder(e: CrossBorderEstimateInput): TaxEstimate {
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const otherDeductible = Math.max(
    e.healthInsuranceEur,
    Math.min(params.maxOtherProvisionEur, e.healthInsuranceEur + e.otherProvisionEur),
  )
  const german = e.germanWage
  const share = params.provision.socialSecurityDeductibleShare
  const provision = {
    from: e.retirementProvisionEur + e.healthInsuranceEur + (german ? Math.round(german.socialSecurity * share.from) : 0),
    to: e.retirementProvisionEur + otherDeductible + (german ? Math.round(german.socialSecurity * share.to) : 0),
  }
  const credited = e.withholdingTaxEur + (german?.wageTax ?? 0)
  const soliWithheld = german ? soliWithheldCredit(german.soliWithheldEur, german.wageTax, params.year) : undefined
  return estimate({
    year: e.year,
    einnahmen: e.wageEur + (german?.gross ?? 0),
    werbungskosten: Math.max(params.lumpSums.employee, e.commuterAllowance),
    provision,
    donations: e.donations,
    alreadyPaid: (taxAmount) => credited - taxAmount + (soliWithheld?.eur ?? 0),
    anrechnung: credited,
    soliWithheld,
    wageIncome: true,
    specialExpensesLumpSum: params.lumpSums.specialExpensesSingle,
    householdReductionEur: e.householdReductionEur,
    healthExpensesEur: e.healthExpensesEur,
    singleParent: e.singleParent,
    singleParentChildren: e.singleParentChildren,
    childrenBracket: e.childrenBracket,
    churchTax: e.churchTax ? { ...e.churchTax, withheld: 0 } : undefined,
    progressionIncomeEur: progressionIncome(e.wageReplacementEur, e.wageEur + (german?.gross ?? 0), e.commuterAllowance, params.lumpSums.employee),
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
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const healthShare = params.provision.statutoryPensionerHealthShare
  const basic = e.privatelyInsured
    ? { from: e.selfPaidKvPv, to: e.selfPaidKvPv }
    : {
        from: Math.round(e.grossPensionEur * healthShare.from) + e.selfPaidKvPv,
        to: Math.round(e.grossPensionEur * healthShare.to) + e.selfPaidKvPv,
      }
  const provision = e.ownProvision ? { from: withOwnProvision(e.year, basic.from, e.ownProvision), to: withOwnProvision(e.year, basic.to, e.ownProvision) } : basic
  return estimate({
    year: e.year,
    einnahmen: e.taxablePensionEur,
    werbungskosten: Math.min(params.lumpSums.pension, e.taxablePensionEur),
    provision,
    donations: e.donations,
    alreadyPaid: (taxAmount) => -taxAmount,
    anrechnung: 0,
    specialExpensesLumpSum: params.lumpSums.specialExpensesSingle,
    householdReductionEur: e.householdReductionEur,
    healthExpensesEur: e.healthExpensesEur,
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
function withOwnProvision(year: number, basicEur: number, own: { readonly pensionEur: number; readonly otherEur: number }): number {
  const d = deductibleProvision(year, [
    { pensionOwnEur: own.pensionEur, pensionEmployerEur: 0, healthBasicEur: basicEur, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: own.otherEur, reducedOtherCap: true },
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
  readonly householdReductionEur?: number | undefined
  readonly healthExpensesEur?: number | undefined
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
  if (!isSupportedIncomeTaxYear(e.year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const params = getTaxYearParameters(e.year)
  const own = deductibleProvision(e.year, [e.provision]).totalEur
  const wage = e.wage
  const share = params.provision.socialSecurityDeductibleShare
  const provision = {
    from: own + (wage ? Math.round(wage.socialSecurity * share.from) : 0),
    to: own + (wage ? Math.round(wage.socialSecurity * share.to) : 0),
  }
  // § 9a Satz 2 EStG: the lump sum comes off only up to the wage, so it never makes a loss.
  const werbungskosten = wage ? (wage.workExpensesEur > params.lumpSums.employee ? wage.workExpensesEur : Math.min(params.lumpSums.employee, wage.gross)) : 0
  const soliWithheld = wage ? soliWithheldCredit(wage.soliWithheldEur, wage.wageTax, params.year) : undefined
  return estimate({
    year: e.year,
    einnahmen: wage?.gross ?? 0,
    werbungskosten,
    provision,
    donations: e.donations,
    alreadyPaid: (taxAmount) => (wage ? wage.wageTax + (soliWithheld?.eur ?? 0) : 0) - taxAmount,
    anrechnung: wage?.wageTax ?? 0,
    soliWithheld,
    wageIncome: wage !== undefined,
    specialExpensesLumpSum: params.lumpSums.specialExpensesSingle,
    householdReductionEur: e.householdReductionEur,
    healthExpensesEur: e.healthExpensesEur,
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

function estimate(input: {
  readonly year: IncomeTaxYear
  readonly einnahmen: number
  readonly werbungskosten: number
  readonly provision: Range
  readonly donations: number
  readonly alreadyPaid: (incomeTaxAmount: number) => number
  readonly anrechnung: number
  /** The Soli credited as withheld with a German wage; absent without one. */
  readonly soliWithheld?: SoliWithheldCredit | undefined
  readonly specialExpensesLumpSum: number
  readonly householdReductionEur?: number | undefined
  readonly healthExpensesEur?: number | undefined
  readonly singleParent?: boolean | undefined
  readonly singleParentChildren?: number | undefined
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  readonly churchTax?: ChurchTaxInput | undefined
  /** Tax-free income under the progression clause (§ 32b EStG); 0 or absent = the plain tariff. */
  readonly progressionIncomeEur?: number | undefined
  readonly business?: BusinessIncome | undefined
  readonly losses?: LossCarry | undefined
  readonly prepayments?: Prepayments | undefined
  /** The income is a wage (not a pension): the breakdown then names the wage and the wage tax of the person. */
  readonly wageIncome?: boolean | undefined
  readonly rentalSurplusEur?: number | undefined
  readonly capital?: SingleCapital | undefined
}): TaxEstimate {
  const params = getTaxYearParameters(input.year)
  const furtherChildren = Math.max(0, Math.floor(input.singleParentChildren ?? 1) - 1)
  const singleParentRelief = input.singleParent
    ? params.children.singleParentReliefEur + furtherChildren * params.children.singleParentAdditionalChildEur
    : 0
  const otherIncome = input.einnahmen - input.werbungskosten
  const rentalSurplus = input.rentalSurplusEur ?? 0
  const sumOfIncome = otherIncome + rentalSurplus + businessTotal(input.business)
  // The relief comes off a positive Summe der Einkünfte only, so it never enlarges a loss for § 10d.
  const gdeBeforeLosses = sumOfIncome - Math.min(singleParentRelief, Math.max(0, sumOfIncome))
  const gdeEur = Math.max(0, gdeBeforeLosses)
  const losses = lossesOfYear(input.year, false, gdeBeforeLosses, input.losses)
  const deductibleBurdenEur =
    (input.healthExpensesEur ?? 0) > 0
      ? Math.round(
          calculateExtraordinaryBurden({
            year: input.year,
            gdeEur,
            expensesEur: input.healthExpensesEur ?? 0,
            filing: 'einzel',
            childrenBracket: input.childrenBracket ?? '0',
          }).deductibleEur,
        )
      : 0
  // § 10 Abs. 1 Nr. 4 EStG: church tax paid in the year (here: withheld with the wage) is a Sonderausgabe; the
  // church tax on flat-taxed capital income is not (Halbsatz 2).
  const churchTaxPaid = input.churchTax?.membership.kind === 'member' ? (input.churchTax.withheld ?? 0) : 0
  const specialExpenses = Math.max(input.specialExpensesLumpSum, input.donations + churchTaxPaid)
  // § 24b is deducted from the Summe der Einkünfte, so it lowers the zvE as well (#450 Teil 6).
  const zve = (provision: number) => Math.max(0, losses.gdeAfterLossesEur - provision - specialExpenses - deductibleBurdenEur)
  const taxableIncome = { from: zve(input.provision.to), to: zve(input.provision.from) }
  const reductionEur = input.householdReductionEur ?? 0
  const progression = input.progressionIncomeEur ?? 0
  // § 34 and § 34a take their parts out of the tariff (ADR-0101 §22), § 32b sets its rate; without them the tariff is as it was.
  const tariff = withSpecialTariffs((z: number) => incomeTax(z, input.year), input.business?.special, progression)
  // § 35 EStG comes off the tariff tax before § 35a (Rn. 4 of BMF 3.11.2016).
  const persons = [creditPerson(input.business, [otherIncome, rentalSurplus])]
  const credited = { from: afterTradeTaxCredit(persons, tariff(taxableIncome.from)), to: afterTradeTaxCredit(persons, tariff(taxableIncome.to)) }
  const tariffTaxOwed = {
    from: applyHouseholdTaxReduction(credited.from.taxEur, reductionEur),
    to: applyHouseholdTaxReduction(credited.to.taxEur, reductionEur),
  }
  // § 32d Abs. 1 EStG: capital income the return taxes bears the flat rate on top of the tariff, outside the zvE.
  const church = input.churchTax
  const capitalIncome = Math.max(0, input.capital?.incomeEur ?? 0)
  const capital = flatTaxOnCapital(input.year, [{ amountEur: capitalIncome, membership: church?.membership }], church, church !== undefined && church.membership.kind !== 'unknown')
  const incomeTaxOwed = { from: tariffTaxOwed.from + capital.incomeTax.from, to: tariffTaxOwed.to + capital.incomeTax.to }
  // The exemption limit measures the tariff tax alone; the Soli on the flat tax knows none (§ 3 Abs. 3 Satz 2 SolZG).
  const soliRange = {
    from: soliOn(tariffTaxOwed.from, input.year) + flatTaxSoli(capital.incomeTax.from),
    to: soliOn(tariffTaxOwed.to, input.year) + flatTaxSoli(capital.incomeTax.to),
  }
  const onIncome = church ? estimateChurchTax(input.year, church, taxableIncome, reductionEur) : undefined
  // The church tax on the flat-taxed capital income comes on top; what a bank withheld of it is credited.
  const churchTax: EstimateChurchTax | undefined =
    onIncome?.kind === 'spanne'
      ? { ...onIncome, due: { from: onIncome.due.from + capital.churchTax.from, to: onIncome.due.to + capital.churchTax.to }, withheld: onIncome.withheld + (input.capital?.churchTaxWithheldEur ?? 0) }
      : onIncome
  const churchBalance =
    churchTax?.kind === 'spanne'
      ? { from: churchTax.withheld - churchTax.due.to, to: churchTax.withheld - churchTax.due.from }
      : { from: 0, to: 0 }
  // § 36 Abs. 2 Nr. 2 EStG: Kapitalertragsteuer and the Soli on it, as the banks withheld them.
  const capitalWithheld = input.capital?.withheldEur ?? 0
  const prepaid = (input.prepayments?.incomeTaxEur ?? 0) + (input.prepayments?.soliEur ?? 0)
  const withBusiness = input.business !== undefined || input.losses !== undefined || input.prepayments !== undefined
  // The § 35 credit and the Soli on the flat tax carry cents; without either the result stays exactly as before ADR-0101.
  const settle = (value: number) => (withBusiness || input.capital !== undefined ? roundToCents(value) : value)
  return {
    kind: 'spanne',
    werbungskosten: input.werbungskosten,
    provision: input.provision,
    specialExpenses,
    taxableIncome,
    incomeTax: incomeTaxOwed,
    solidaritaetszuschlag: soliRange,
    anrechnung: input.anrechnung + capitalWithheld + (input.prepayments?.incomeTaxEur ?? 0),
    result: {
      from: settle(input.alreadyPaid(incomeTaxOwed.to) + capitalWithheld + prepaid - soliRange.to + churchBalance.from),
      to: settle(input.alreadyPaid(incomeTaxOwed.from) + capitalWithheld + prepaid - soliRange.from + churchBalance.to),
    },
    ...(churchTax ? { churchTax } : {}),
    breakdown: {
      persons: [{ incomeEur: otherIncome, workExpensesEur: input.werbungskosten, creditedTaxEur: input.anrechnung, ...(input.wageIncome ? { grossWageEur: input.einnahmen, wageTaxEur: input.anrechnung } : {}), ...(input.soliWithheld ? { soliWithheld: input.soliWithheld } : {}) }],
      ...(rentalSurplus !== 0 ? { rentalSurplusEur: rentalSurplus } : {}),
      totalIncomeEur: sumOfIncome,
      extraordinaryBurdenEur: deductibleBurdenEur,
      tariffTax: { from: credited.from.taxEur, to: credited.to.taxEur },
      householdReductionEur: credited.to.taxEur - tariffTaxOwed.to,
      ...(capital.incomeTax.to > 0 ? { capitalFlatTaxEur: capital.incomeTax.to } : {}),
      ...(progression !== 0 ? { progressionIncomeEur: progression } : {}),
    },
    ...(withBusiness
      ? {
          business: {
            selfEmployedEur: input.business?.selfEmployedEur ?? 0,
            tradeEur: input.business?.tradeEur ?? 0,
            gdeEur: gdeBeforeLosses,
            losses,
            tradeTaxCredit: { from: credited.from.creditEur, to: credited.to.creditEur },
            ...creditBasis(persons),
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
function estimateChurchTax(year: IncomeTaxYear, church: ChurchTaxInput, zvE: Range, reductionEur: number): EstimateChurchTax {
  const perChild = childTaxAllowance(year)
  const children = Math.max(0, Math.floor(church.children))
  const basisFor = (z: number, allowance: number) =>
    applyHouseholdTaxReduction(incomeTax(Math.max(0, z - children * allowance), year), reductionEur)
  const amount = churchTaxOnIncome({
    year,
    membership: church.membership,
    state: church.state,
    postalCode: church.postalCode,
    basis: { from: basisFor(zvE.from, perChild), to: basisFor(zvE.to, perChild / 2) },
    zvE,
  })
  if (amount.kind !== 'spanne') return amount
  if (church.withheld === null) return { kind: 'offen', reason: 'einbehalt-fehlt' }
  return { kind: 'spanne', due: amount.due, withheld: church.withheld, capOnApplication: amount.capOnApplication }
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

/** § 3 Abs. 3 Satz 2 SolZG: the Soli on the flat tax of § 32d EStG in euros, 5,5 % without an exemption limit. */
function flatTaxSoli(flatTaxEur: number): number {
  return euroFromCents(soliOnFlatTax(flatTaxEur) as Cents)
}

/** § 3 Abs. 3, § 4 SolZG: the Soli on an income tax amount under the single exemption limit of the year. */
function soliOn(incomeTaxAmount: number, year: IncomeTaxYear): number {
  return solidaritaetszuschlag(incomeTaxAmount, soliExemptionLimits(year).single)
}

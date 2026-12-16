import { asCents, asRappen, centsFromEuro, convertRappen, FULL_PERCENT, percentOfCents, roundHalfUp, scaleCents, WHOLE_EURO, type Cents } from '../../common/cents'
import { isSupportedIncomeTaxYear, soliExemptionLimits, solidaritaetszuschlagInCents } from '../../math/tarif'
import { tariffForCents } from '../../common/tariff-charge'
import { deductibleProvisionCents, type PersonProvision } from '../provision'

/**
 * Six further figures of the Verlauf for Bescheid years (ADR-0126). Every one is arithmetic over the tariff of
 * § 32a EStG and the facts of the year; none is stored.
 */

type FilingType = 'einzel' | 'zusammen'

// ---------------------------------------------------------------------------------------------
// What more gross brings net
// ---------------------------------------------------------------------------------------------

export interface ExtraThousandInput {
  readonly year: number
  readonly filingType: FilingType
  /** The Bescheid's zu versteuerndes Einkommen of the filing the person is in. */
  readonly taxableIncome: number
  /** 0 without church tax, else 8 or 9 % of the income tax (as the Bescheid implies). */
  readonly churchTaxFactor: number
  /** The contributions on the extra gross and how they were worked out (see marginalSocial). */
  readonly social: MarginalSocial
  /**
   * What the higher contributions add to the deductible Vorsorgeaufwendungen (see provisionOnExtraGross): that
   * part of the extra gross is not taxed. Null when the person's provision lines are not on record.
   */
  readonly provisionDeductionEur: number | null
  /** The extra gross wage looked at: the Verlauf shows 1,000 € (a presentation choice, not a tax amount). */
  readonly extraEur: number
}

export interface ExtraThousand {
  readonly incomeTaxEur: number
  readonly soliEur: number
  readonly churchTaxEur: number
  readonly socialEur: number
  /** `grenzen`: with the ceilings of the insurances; `durchschnitt`: the person's average rate, ceilings unknown. */
  readonly socialBasis: SocialBasis
  /** How much of the extra gross the higher Vorsorgeaufwendungen keep out of the tax; null when not known, the tax is then on all of it. */
  readonly provisionDeductionEur: number | null
  readonly extraEur: number
  /** What is left of the extra gross. */
  readonly netEur: number
}

export type SocialBasis = 'grenzen' | 'durchschnitt'

export interface MarginalSocial {
  readonly eur: number
  readonly basis: SocialBasis
}

export interface MarginalSocialInput {
  readonly extraEur: number
  /** The person's gross wage of the year in euro. */
  readonly grossEur: number
  /** Social contributions ÷ gross wage of the person, as a fraction (0.13 for 13 %). */
  readonly averageShare: number
  /** German wage: the ceilings of the year and the employee's share of RV and AV; null when the year has none on record. */
  readonly german: { readonly healthCeiling: number; readonly pensionCeiling: number; readonly pensionAndUnemploymentShare: number } | null
  /** Swiss wage: the gross in francs and the ALV's highest insured wage and rate; null for a German wage. */
  readonly swiss: { readonly grossChf: number; readonly alvMaxWageChf: number; readonly alvEmployeeRate: number } | null
}

/** The part of `[from, from + length]` that lies in `[low, high]`. */
const overlap = (from: number, length: number, low: number, high: number): number => Math.max(0, Math.min(from + length, high) - Math.max(from, low))

/**
 * The contributions on more gross wage (ADR-0126 §2). A German wage pays the person's own rate up to the health
 * ceiling, only RV and AV up to the pension ceiling and nothing above it (§ 223 Abs. 3 SGB V, § 159 SGB VI,
 * § 341 Abs. 4 SGB III). A Swiss wage pays the person's own rate, without the ALV once the wage is over its
 * highest insured wage (Art. 3 Abs. 1 AVIG); AHV, IV and EO have no ceiling. Without ceilings on record the
 * average rate stands, and says so.
 * @pure-helper arithmetic over the ceilings, no tax rule
 */
export function marginalSocial(input: MarginalSocialInput): MarginalSocial {
  const extra = Math.max(0, input.extraEur)
  const average = Math.max(0, input.averageShare)
  if (input.swiss !== null) {
    const { grossChf, alvMaxWageChf, alvEmployeeRate } = input.swiss
    const alvShare = grossChf > alvMaxWageChf ? (alvEmployeeRate * alvMaxWageChf) / grossChf : 0
    return { eur: percentOfCents(asCents(extra), Math.max(0, average - alvShare) * FULL_PERCENT, WHOLE_EURO), basis: 'grenzen' }
  }
  if (input.german !== null) {
    const { healthCeiling, pensionCeiling, pensionAndUnemploymentShare } = input.german
    const full = percentOfCents(asCents(overlap(input.grossEur, extra, 0, healthCeiling)), average * FULL_PERCENT, 1)
    const pensionOnly = percentOfCents(asCents(overlap(input.grossEur, extra, healthCeiling, pensionCeiling)), pensionAndUnemploymentShare * FULL_PERCENT, 1)
    return { eur: roundHalfUp(asCents(full + pensionOnly), WHOLE_EURO), basis: 'grenzen' }
  }
  return { eur: percentOfCents(asCents(extra), average * FULL_PERCENT, WHOLE_EURO), basis: 'durchschnitt' }
}

/** How a person's provision lines grow with more gross wage. */
export type ProvisionGrowth =
  /** German wage: each line at the person's own rate inside its ceiling; without ceilings on record every line grows with the wage. */
  | { readonly kind: 'german'; readonly grossEur: number; readonly ceilings: { readonly healthCeiling: number; readonly pensionCeiling: number } | null }
  /** Swiss wage: AHV and IV have no ceiling and count as basic pension; the pension fund's and the other lines are left as they are. */
  | { readonly kind: 'swiss'; readonly pensionRate: number }

export interface ProvisionOnExtraInput {
  readonly year: number
  readonly extraEur: number
  /** The provision lines of everyone in the filing whose lines are on record. */
  readonly persons: readonly PersonProvision<Cents>[]
  /** Which of `persons` earns the extra gross. */
  readonly index: number
  readonly growth: ProvisionGrowth
}

/** The person's lines with the extra gross wage on top. */
function grownProvision(lines: PersonProvision<Cents>, extra: number, growth: ProvisionGrowth): PersonProvision<Cents> {
  if (growth.kind === 'swiss') {
    const more = percentOfCents(asCents(extra), growth.pensionRate * FULL_PERCENT, 1)
    return { ...lines, pensionOwnEur: asCents(lines.pensionOwnEur + more), pensionEmployerEur: asCents(lines.pensionEmployerEur + more) }
  }
  const { grossEur, ceilings } = growth
  const grow = (ceiling: number) => (value: Cents) => {
    const base = Math.min(grossEur, ceiling)
    return base <= 0 ? value : scaleCents(value, base + overlap(grossEur, extra, 0, ceiling), base)
  }
  const pension = grow(ceilings?.pensionCeiling ?? Number.POSITIVE_INFINITY)
  const health = grow(ceilings?.healthCeiling ?? Number.POSITIVE_INFINITY)
  return {
    ...lines,
    pensionOwnEur: pension(lines.pensionOwnEur),
    pensionEmployerEur: pension(lines.pensionEmployerEur),
    // The unemployment insurance shares the pension's ceiling (§ 341 Abs. 4 SGB III).
    otherEur: pension(lines.otherEur),
    healthBasicEur: health(lines.healthBasicEur),
    healthWithSickPayEur: health(lines.healthWithSickPayEur),
    careEur: health(lines.careEur),
    employerSubsidyEur: health(lines.employerSubsidyEur),
    ...(lines.employerCareSubsidyEur === undefined ? {} : { employerCareSubsidyEur: health(lines.employerCareSubsidyEur) }),
  }
}

/**
 * What more gross wage adds to the deduction for provision (ADR-0126 §2): the deduction of § 10 EStG with the
 * person's lines grown, less the deduction as it is. Insurance paid for children is left out on both sides.
 * @pure-helper a difference of two deductibleProvisionCents results, no rule of its own
 */
export function provisionOnExtraGross(input: ProvisionOnExtraInput): number {
  const lines = input.persons[input.index]
  if (lines === undefined) return 0
  const grown = input.persons.map((p, i) => (i === input.index ? grownProvision(lines, Math.max(0, input.extraEur), input.growth) : p))
  return Math.max(0, deductibleProvisionCents(input.year, grown).totalEur - deductibleProvisionCents(input.year, input.persons).totalEur)
}

interface TaxChange {
  readonly incomeTaxEur: number
  readonly soliEur: number
  readonly churchTaxEur: number
}

/** Income tax, Solidaritätszuschlag and church tax between two taxable incomes of the same filing (§ 32a EStG, SolZG § 3/§ 4). */
function taxBetween(year: number, filingType: FilingType, fromIncome: number, toIncome: number, churchTaxFactor: number): TaxChange | null {
  if (!isSupportedIncomeTaxYear(year)) return null
  const tariff = tariffForCents(filingType, year)
  const limits = soliExemptionLimits(year)
  const limit = filingType === 'zusammen' ? limits.joint : limits.single
  const before = tariff(Math.max(0, fromIncome))
  const after = tariff(Math.max(0, toIncome))
  const incomeTaxEur = asCents(after - before)
  const soli = (tax: Cents) => solidaritaetszuschlagInCents(tax / WHOLE_EURO, limit)
  return {
    incomeTaxEur, soliEur: roundHalfUp(asCents(soli(after) - soli(before)), WHOLE_EURO),
    churchTaxEur: percentOfCents(incomeTaxEur, churchTaxFactor * FULL_PERCENT, WHOLE_EURO),
  }
}

/**
 * More gross wage at the Bescheid's taxable income: income tax and Solidaritätszuschlag from the tariff
 * (§ 32a EStG, SolZG § 3/§ 4), church tax at its rate, social contributions as marginalSocial worked them out.
 * The part of the extra gross the higher Vorsorgeaufwendungen take off is not taxed. Null for a year without a
 * tariff.
 */
export function extraThousand(input: ExtraThousandInput): ExtraThousand | null {
  const extra = Math.max(0, input.extraEur)
  const base = Math.max(0, input.taxableIncome)
  const taxed = Math.max(0, extra - (input.provisionDeductionEur ?? 0))
  const tax = taxBetween(input.year, input.filingType, base, base + taxed, input.churchTaxFactor)
  if (tax === null) return null
  const socialEur = Math.max(0, input.social.eur)
  return { ...tax, socialEur, socialBasis: input.social.basis, provisionDeductionEur: input.provisionDeductionEur, extraEur: extra, netEur: extra - tax.incomeTaxEur - tax.soliEur - tax.churchTaxEur - socialEur }
}

// ---------------------------------------------------------------------------------------------
// What lowered the tax
// ---------------------------------------------------------------------------------------------

/** The steps in the order of the law: § 9a/§ 9, § 10 (Vorsorge), § 10 (other Sonderausgaben), § 33, § 31/§ 32 Abs. 6, § 26b/§ 32a Abs. 5, § 35a EStG. */
export const REDUCTION_STEPS = ['pauschbetrag', 'werbungskosten', 'vorsorge', 'sonderausgaben', 'aussergewoehnlich', 'kinderfreibetrag', 'splitting', 'steuerermaessigung'] as const
export type ReductionStepKey = (typeof REDUCTION_STEPS)[number]

/**
 * Steps that exist only because something was entered. The Pauschbetrag, the Kinderfreibetrag and Splitting apply
 * on their own, and the Vorsorge comes off the wage statement.
 */
const ENTERED_STEPS: readonly ReductionStepKey[] = ['werbungskosten', 'sonderausgaben', 'aussergewoehnlich', 'steuerermaessigung']

export type StepSource = 'bescheid' | 'erklaerung'

export interface ReductionInput {
  readonly year: number
  readonly filingType: FilingType
  readonly taxableIncome: number
  /** The festgesetzte Einkommensteuer: the end of the waterfall, as assessed. */
  readonly assessedTax: number
  /** Per person: the Werbungskosten that counted and the Arbeitnehmer-Pauschbetrag. */
  readonly workExpenses: ReadonlyArray<{ readonly amount: number; readonly lumpSum: number }>
  readonly workExpensesSource: StepSource
  /** The Vorsorgeaufwendungen that counted. */
  readonly provision: { readonly amount: number; readonly source: StepSource } | null
  /** The other Sonderausgaben that counted (donations, church tax paid, …). */
  readonly specialExpenses: { readonly amount: number; readonly source: StepSource } | null
  readonly extraordinary: { readonly amount: number; readonly source: StepSource } | null
  /** Only when the Günstigerprüfung chose the allowance; the Kindergeld is added back (§ 31 Satz 4 EStG). */
  readonly childAllowance: { readonly allowanceEur: number; readonly childBenefitEur: number } | null
  /** The joint saving of the couple comparison; null for a single return or when it is not known. */
  readonly splittingSaving: number | null
  readonly reduction35a: { readonly amount: number; readonly source: StepSource } | null
}

export interface ReductionStep {
  readonly key: ReductionStepKey
  readonly amountEur: number
  readonly source: StepSource
}

export interface ReductionWaterfall {
  /** The tax under the tariff before any of the steps: the assessed tax plus every step. */
  readonly withoutReductionsEur: number
  readonly steps: readonly ReductionStep[]
  readonly assessedTaxEur: number
  /** What the entered items saved (Werbungskosten above the lump sum, other Sonderausgaben, § 33, § 35a). */
  readonly enteredSavingEur: number
}

/** How far the tariff tax may be from the assessed tax and still explain it: rounding of the Bescheid's lines. */
export const TARIFF_TOLERANCE_EUR = 10

/**
 * Whether the tariff on the Bescheid's taxable income, with the Kindergeld added back and § 35a taken off,
 * gives the assessed tax. It does not with a Progressionsvorbehalt (§ 32b), capital income in the tariff (§ 32d
 * Abs. 6), extraordinary income (§ 34) or a credit the app does not know; the waterfall would then put a
 * difference on the wrong steps, so it is not shown (ADR-0126 §4).
 * @pure-helper a comparison, no rule of its own
 */
export function tariffExplainsAssessedTax(input: ReductionInput): boolean {
  if (!isSupportedIncomeTaxYear(input.year)) return false
  const tariffTax = tariffForCents(input.filingType, input.year)(Math.max(0, input.taxableIncome))
  const expected = tariffTax + (input.childAllowance?.childBenefitEur ?? 0) - (input.reduction35a?.amount ?? 0)
  return Math.abs(Math.max(0, expected) - input.assessedTax) <= centsFromEuro(TARIFF_TOLERANCE_EUR)
}

/**
 * Each deduction's effect on the tariff tax, taken off in the order of the law from the income before
 * deductions down to the Bescheid's taxable income (ADR-0126 §2). The waterfall ends at the assessed tax; its
 * start is that tax plus every step, so the steps add up exactly. Null for a year without a tariff.
 */
export function reductionWaterfall(input: ReductionInput): ReductionWaterfall | null {
  if (!isSupportedIncomeTaxYear(input.year)) return null
  const tariff = tariffForCents(input.filingType, input.year)
  const lumpPart = input.workExpenses.reduce((s, w) => s + Math.min(Math.max(0, w.amount), w.lumpSum), 0)
  const abovePart = input.workExpenses.reduce((s, w) => s + Math.max(0, w.amount - w.lumpSum), 0)
  const child = input.childAllowance?.allowanceEur ?? 0
  const chain: ReadonlyArray<{ key: ReductionStepKey; amount: number; source: StepSource } | null> = [
    { key: 'pauschbetrag', amount: lumpPart, source: input.workExpensesSource },
    { key: 'werbungskosten', amount: abovePart, source: input.workExpensesSource },
    input.provision === null ? null : { key: 'vorsorge', amount: input.provision.amount, source: input.provision.source },
    input.specialExpenses === null ? null : { key: 'sonderausgaben', amount: input.specialExpenses.amount, source: input.specialExpenses.source },
    input.extraordinary === null ? null : { key: 'aussergewoehnlich', amount: input.extraordinary.amount, source: input.extraordinary.source },
    input.childAllowance === null ? null : { key: 'kinderfreibetrag', amount: child, source: 'erklaerung' },
  ]
  const deductions = chain.filter((c): c is NonNullable<typeof c> => c !== null && c.amount > 0)
  let income = Math.max(0, input.taxableIncome) + deductions.reduce((s, d) => s + d.amount, 0)
  const steps: ReductionStep[] = []
  for (const d of deductions) {
    const next = income - d.amount
    let saving = tariff(income) - tariff(next)
    if (d.key === 'kinderfreibetrag') saving -= roundHalfUp(asCents(input.childAllowance!.childBenefitEur), WHOLE_EURO)
    if (saving > 0) steps.push({ key: d.key, amountEur: saving, source: d.source })
    income = next
  }
  if (input.splittingSaving !== null && input.splittingSaving > 0) steps.push({ key: 'splitting', amountEur: roundHalfUp(asCents(input.splittingSaving), WHOLE_EURO), source: 'bescheid' })
  if (input.reduction35a !== null && input.reduction35a.amount > 0) steps.push({ key: 'steuerermaessigung', amountEur: roundHalfUp(asCents(input.reduction35a.amount), WHOLE_EURO), source: input.reduction35a.source })
  const total = steps.reduce((s, x) => s + x.amountEur, 0)
  return {
    withoutReductionsEur: roundHalfUp(asCents(input.assessedTax), WHOLE_EURO) + total,
    steps,
    assessedTaxEur: roundHalfUp(asCents(input.assessedTax), WHOLE_EURO),
    enteredSavingEur: steps.filter((x) => ENTERED_STEPS.includes(x.key)).reduce((s, x) => s + x.amountEur, 0),
  }
}

// ---------------------------------------------------------------------------------------------
// Exchange-rate effect
// ---------------------------------------------------------------------------------------------

export interface ExchangeRateEffectInput {
  readonly year: number
  readonly filingType: FilingType
  /** The Bescheid's zu versteuerndes Einkommen, at this year's rate. */
  readonly taxableIncome: number
  readonly churchTaxFactor: number
  readonly grossChf: number
  /** The employee's contributions of the Lohnausweis (Ziffer 9 and 10). */
  readonly socialChf: number
  /** The part of them that is deducted as basic pension (Anlage N-Gre Zeile 85). */
  readonly pensionChf: number
  /** EUR per CHF this year and the year before. */
  readonly rate: number
  readonly previousRate: number
}

export interface ExchangeRateEffect {
  /** What the change of the rate moved the gross wage in euro by. */
  readonly grossEur: number
  readonly socialEur: number
  /** The German tax on that change; the Quellensteuer credit moves with the rate and cancels out. */
  readonly taxEur: number
  readonly netEur: number
}

/**
 * What the year's rate did against last year's rate (ADR-0126 §5): the Swiss wage and its contributions in euro
 * at the two rates, and the German tax between the Bescheid's taxable income and the income the year would have
 * had at last year's rate (the wage less the basic pension contributions, both moved by the rate). The
 * Quellensteuer is credited in euro at the same rate, so it does not change the net effect. Null for a year
 * without a tariff.
 * @pure-helper a currency conversion and a tariff difference, no rule of its own
 */
export function exchangeRateEffect(input: ExchangeRateEffectInput): ExchangeRateEffect | null {
  // Compare the same number of rappen at each of the two published rates.
  const difference = (value: number) => asCents(convertRappen(asRappen(value), input.rate) - convertRappen(asRappen(value), input.previousRate))
  const grossEur = roundHalfUp(difference(input.grossChf), WHOLE_EURO)
  const socialEur = roundHalfUp(difference(input.socialChf), WHOLE_EURO)
  const taxableChange = difference(input.grossChf - input.pensionChf)
  const tax = taxBetween(input.year, input.filingType, input.taxableIncome - taxableChange, input.taxableIncome, input.churchTaxFactor)
  if (tax === null) return null
  const taxEur = tax.incomeTaxEur + tax.soliEur + tax.churchTaxEur
  return { grossEur, socialEur, taxEur, netEur: grossEur - socialEur - taxEur }
}

// ---------------------------------------------------------------------------------------------
// Saving per hour
// ---------------------------------------------------------------------------------------------

/** Below a quarter of an hour the figure would be noise. */
export const MIN_ACTIVE_MINUTES = 15

/**
 * What the entered items saved per hour of active time in the app (ADR-0126 §6); null below 15 minutes.
 * @pure-helper a division, no tax rule
 */
export function savingPerHour(savingEur: number, activeMinutes: number): number | null {
  if (activeMinutes < MIN_ACTIVE_MINUTES) return null
  return scaleCents(asCents(savingEur), 60, activeMinutes, WHOLE_EURO)
}

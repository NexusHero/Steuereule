import { isSupportedIncomeTaxYear, soliExemptionLimits, solidaritaetszuschlag } from '../../math/tarif'
import { tariffFor } from '../../math/tariff-for'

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
    return { eur: Math.round(extra * Math.max(0, average - alvShare)), basis: 'grenzen' }
  }
  if (input.german !== null) {
    const { healthCeiling, pensionCeiling, pensionAndUnemploymentShare } = input.german
    const full = overlap(input.grossEur, extra, 0, healthCeiling) * average
    const pensionOnly = overlap(input.grossEur, extra, healthCeiling, pensionCeiling) * pensionAndUnemploymentShare
    return { eur: Math.round(full + pensionOnly), basis: 'grenzen' }
  }
  return { eur: Math.round(extra * average), basis: 'durchschnitt' }
}

/**
 * More gross wage at the Bescheid's taxable income: income tax and Solidaritätszuschlag from the tariff
 * (§ 32a EStG, SolZG § 3/§ 4), church tax at its rate, social contributions as marginalSocial worked them out. Null for
 * a year without a tariff.
 */
export function extraThousand(input: ExtraThousandInput): ExtraThousand | null {
  if (!isSupportedIncomeTaxYear(input.year)) return null
  const tariff = tariffFor(input.filingType, input.year)
  const limits = soliExemptionLimits(input.year)
  const limit = input.filingType === 'zusammen' ? limits.joint : limits.single
  const base = Math.max(0, input.taxableIncome)
  const before = tariff(base)
  const extra = Math.max(0, input.extraEur)
  const after = tariff(base + extra)
  const incomeTaxEur = Math.round(after - before)
  const soliEur = Math.round(solidaritaetszuschlag(after, limit) - solidaritaetszuschlag(before, limit))
  const churchTaxEur = Math.round(incomeTaxEur * input.churchTaxFactor)
  const socialEur = Math.max(0, input.social.eur)
  return { incomeTaxEur, soliEur, churchTaxEur, socialEur, socialBasis: input.social.basis, extraEur: extra, netEur: extra - incomeTaxEur - soliEur - churchTaxEur - socialEur }
}

/** @pure-helper the tax part of an ExtraThousand as a fraction of the extra gross, no rule of its own */
export function marginalTaxShare(extra: ExtraThousand): number {
  return extra.extraEur <= 0 ? 0 : (extra.incomeTaxEur + extra.soliEur + extra.churchTaxEur) / extra.extraEur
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
  const tariffTax = tariffFor(input.filingType, input.year)(Math.max(0, input.taxableIncome))
  const expected = tariffTax + (input.childAllowance?.childBenefitEur ?? 0) - (input.reduction35a?.amount ?? 0)
  return Math.abs(Math.max(0, expected) - input.assessedTax) <= TARIFF_TOLERANCE_EUR
}

/**
 * Each deduction's effect on the tariff tax, taken off in the order of the law from the income before
 * deductions down to the Bescheid's taxable income (ADR-0126 §2). The waterfall ends at the assessed tax; its
 * start is that tax plus every step, so the steps add up exactly. Null for a year without a tariff.
 */
export function reductionWaterfall(input: ReductionInput): ReductionWaterfall | null {
  if (!isSupportedIncomeTaxYear(input.year)) return null
  const tariff = tariffFor(input.filingType, input.year)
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
    let saving = Math.round(tariff(income) - tariff(next))
    if (d.key === 'kinderfreibetrag') saving -= Math.round(input.childAllowance!.childBenefitEur)
    if (saving > 0) steps.push({ key: d.key, amountEur: saving, source: d.source })
    income = next
  }
  if (input.splittingSaving !== null && input.splittingSaving > 0) steps.push({ key: 'splitting', amountEur: Math.round(input.splittingSaving), source: 'bescheid' })
  if (input.reduction35a !== null && input.reduction35a.amount > 0) steps.push({ key: 'steuerermaessigung', amountEur: Math.round(input.reduction35a.amount), source: input.reduction35a.source })
  const total = steps.reduce((s, x) => s + x.amountEur, 0)
  return {
    withoutReductionsEur: Math.round(input.assessedTax) + total,
    steps,
    assessedTaxEur: Math.round(input.assessedTax),
    enteredSavingEur: steps.filter((x) => ENTERED_STEPS.includes(x.key)).reduce((s, x) => s + x.amountEur, 0),
  }
}

// ---------------------------------------------------------------------------------------------
// Exchange-rate effect
// ---------------------------------------------------------------------------------------------

export interface ExchangeRateEffectInput {
  readonly grossChf: number
  readonly socialChf: number
  /** EUR per CHF this year and the year before. */
  readonly rate: number
  readonly previousRate: number
  /** Income tax, Soli and church tax on one more euro of gross, as a fraction (see marginalTaxShare). */
  readonly marginalTaxShare: number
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
 * What the year's rate did against last year's rate (ADR-0126 §4): the Swiss wage and its contributions in euro
 * at the two rates, the German tax on the difference at the marginal rate. The Quellensteuer is credited in euro
 * at the same rate, so it does not change the net effect.
 * @pure-helper a currency conversion with the marginal rate, no rule of its own
 */
export function exchangeRateEffect(input: ExchangeRateEffectInput): ExchangeRateEffect {
  const delta = input.rate - input.previousRate
  const grossEur = Math.round(input.grossChf * delta)
  const socialEur = Math.round(input.socialChf * delta)
  const taxEur = Math.round(grossEur * input.marginalTaxShare)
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
  return Math.round(savingEur / (activeMinutes / 60))
}

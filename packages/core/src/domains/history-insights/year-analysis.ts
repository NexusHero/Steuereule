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
  /** Social contributions ÷ gross wage of the person, as a fraction (0.13 for 13 %). */
  readonly socialShare: number
  /** The extra gross wage looked at: the Verlauf shows 1,000 € (a presentation choice, not a tax amount). */
  readonly extraEur: number
}

export interface ExtraThousand {
  readonly incomeTaxEur: number
  readonly soliEur: number
  readonly churchTaxEur: number
  readonly socialEur: number
  readonly extraEur: number
  /** What is left of the extra gross. */
  readonly netEur: number
}

/**
 * More gross wage at the Bescheid's taxable income: income tax and Solidaritätszuschlag from the tariff
 * (§ 32a EStG, SolZG § 3/§ 4), church tax at its rate, social contributions at the person's average rate. Null for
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
  const socialEur = Math.round(extra * Math.max(0, input.socialShare))
  return { incomeTaxEur, soliEur, churchTaxEur, socialEur, extraEur: extra, netEur: extra - incomeTaxEur - soliEur - churchTaxEur - socialEur }
}

/** @pure-helper the tax part of an ExtraThousand as a fraction of the extra gross, no rule of its own */
export function marginalTaxShare(extra: ExtraThousand): number {
  return extra.extraEur <= 0 ? 0 : (extra.incomeTaxEur + extra.soliEur + extra.churchTaxEur) / extra.extraEur
}

// ---------------------------------------------------------------------------------------------
// What lowered the tax
// ---------------------------------------------------------------------------------------------

/** The steps in the order of the law: § 9a/§ 9, § 10, § 33, § 31/§ 32 Abs. 6, § 26b/§ 32a Abs. 5, § 35a EStG. */
export const REDUCTION_STEPS = ['pauschbetrag', 'werbungskosten', 'vorsorge', 'aussergewoehnlich', 'kinderfreibetrag', 'splitting', 'steuerermaessigung'] as const
export type ReductionStepKey = (typeof REDUCTION_STEPS)[number]

/** Steps that exist only because something was entered; the others apply on their own. */
const ENTERED_STEPS: readonly ReductionStepKey[] = ['werbungskosten', 'vorsorge', 'aussergewoehnlich', 'steuerermaessigung']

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
  /** Vorsorgeaufwendungen and other Sonderausgaben that counted. */
  readonly provision: { readonly amount: number; readonly source: StepSource } | null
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
  /** What the entered items saved (Werbungskosten above the lump sum, Vorsorge, § 33, § 35a). */
  readonly enteredSavingEur: number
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

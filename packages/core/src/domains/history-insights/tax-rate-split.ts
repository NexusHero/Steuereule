import { fromBasisPoints as hundredths, toBasisPoints } from '../../common/percent'
import { incomeTax, isSupportedIncomeTaxYear, splittingTariff } from '../../math/tarif'

/** One Bescheid year as the split needs it: whole euros, the tax as the Bescheid fixed it. */
export interface TaxRateYear {
  readonly year: number
  readonly filingType: 'einzel' | 'zusammen'
  /** The gross income the average rate is measured on (the history's Steuerquote: tax ÷ gross). */
  readonly income: number
  /** Zu versteuerndes Einkommen of the Bescheid. */
  readonly taxableIncome: number
  /** Festgesetzte Einkommensteuer. */
  readonly tax: number
}

export type TaxRateStepName = 'start' | 'tariff' | 'income' | 'deductions'

export type TaxRateSplit =
  | {
      readonly kind: 'split'
      readonly fromYear: number
      readonly toYear: number
      readonly filingType: 'einzel' | 'zusammen'
      /** The average rates of the Bescheide in %, two decimals. */
      readonly rateFrom: number
      readonly rateTo: number
      /** rateTo − rateFrom in percentage points; the four parts add up to it. */
      readonly change: number
      readonly parts: { readonly tariff: number; readonly income: number; readonly deductions: number; readonly other: number }
      /** The tariff-based rate after each step, in the fixed order, so the derivation can be followed by hand. */
      readonly steps: readonly { readonly step: TaxRateStepName; readonly rate: number }[]
    }
  | { readonly kind: 'none'; readonly reason: 'kein-vorjahr' | 'veranlagungsart-gewechselt' | 'jahre-nicht-aufeinanderfolgend' | 'kein-einkommen' | 'kein-tarif' }

/**
 * Why the average tax rate moved between two consecutive Bescheid years (ADR-0120). The tariff of § 32a EStG
 * (the splitting tariff of § 32a Abs. 5 for a joint return) is applied step by step in a fixed order: the new
 * year's tariff on the old taxable income, then the new income with the old deductions, then the new
 * deductions. Each step's rate is rounded to hundredths of a percent before the differences are taken, so the
 * parts add up to the change exactly. What the tariff cannot explain (a Bescheid tax that differs from the
 * tariff on its taxable income) is `other` and stays visible instead of being hidden in a part.
 */
export function taxRateSplit(previous: TaxRateYear | null, current: TaxRateYear): TaxRateSplit {
  if (previous === null) return { kind: 'none', reason: 'kein-vorjahr' }
  if (previous.filingType !== current.filingType) return { kind: 'none', reason: 'veranlagungsart-gewechselt' }
  if (current.year !== previous.year + 1) return { kind: 'none', reason: 'jahre-nicht-aufeinanderfolgend' }
  if (!isSupportedIncomeTaxYear(previous.year) || !isSupportedIncomeTaxYear(current.year)) return { kind: 'none', reason: 'kein-tarif' }
  if (previous.income <= 0 || current.income <= 0) return { kind: 'none', reason: 'kein-einkommen' }

  const tariff = (taxableIncome: number, year: number) => (current.filingType === 'zusammen' ? splittingTariff(taxableIncome, 0, year) : incomeTax(taxableIncome, year))
  const deductionsBefore = previous.income - previous.taxableIncome
  const start = toBasisPoints(tariff(previous.taxableIncome, previous.year) / previous.income)
  const afterTariff = toBasisPoints(tariff(previous.taxableIncome, current.year) / previous.income)
  const afterIncome = toBasisPoints(tariff(Math.max(0, current.income - deductionsBefore), current.year) / current.income)
  const afterDeductions = toBasisPoints(tariff(current.taxableIncome, current.year) / current.income)
  const rateFrom = toBasisPoints(previous.tax / previous.income)
  const rateTo = toBasisPoints(current.tax / current.income)
  const change = rateTo - rateFrom

  return {
    kind: 'split',
    fromYear: previous.year,
    toYear: current.year,
    filingType: current.filingType,
    rateFrom: hundredths(rateFrom),
    rateTo: hundredths(rateTo),
    change: hundredths(change),
    parts: {
      tariff: hundredths(afterTariff - start),
      income: hundredths(afterIncome - afterTariff),
      deductions: hundredths(afterDeductions - afterIncome),
      other: hundredths(change - (afterDeductions - start)),
    },
    steps: [
      { step: 'start', rate: hundredths(start) },
      { step: 'tariff', rate: hundredths(afterTariff) },
      { step: 'income', rate: hundredths(afterIncome) },
      { step: 'deductions', rate: hundredths(afterDeductions) },
    ],
  }
}

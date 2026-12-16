import { sumEuroAmounts, asCents, centsFromEuro, euroFromCents, scaleCents, type Cents } from '../common/cents'
import { appliesFrom } from '../math/tax-parameters'
import { TRADE_TAX_CREDIT_FACTOR, tradeTaxReturn } from './business/trade-tax'
/**
 * Two overview checks for the self-employed: the small business rule of the VAT act (§ 19 UStG)
 * and a rough trade tax with its credit against income tax (GewStG, § 35 EStG). Both are
 * overviews for advice, not the return: additions and deductions under §§ 8, 9 GewStG and the cap of
 * the § 35 credit at the income tax on the trade income are left to the owl to ask about.
 */

export interface SmallBusinessInput<M extends number = number> {
  readonly year: number
  /** Turnover of the year before, gross as § 19 Abs. 1 UStG counts it. */
  readonly priorYearTurnoverEur: M
  /** Up to 2024 the expected turnover of the year, from 2025 the actual one so far. */
  readonly currentYearTurnoverEur: M
  /**
   * The business started in this year: there is no year before, and the running year has the lower
   * limit. `monthsActive` counts begun months (Abschn. 19.1 Abs. 4 UStAE: until 2024 the turnover is
   * annualised over them).
   */
  readonly founding?: { readonly monthsActive: number } | undefined
  /**
   * The business started during the year before: until 2024 its turnover is annualised over the begun
   * months (§ 19 Abs. 3 Satz 3, 4 UStG a. F.); from 2025 the actual turnover counts (§ 19 n. F.).
   */
  readonly priorYearMonthsActive?: number | undefined
}

export interface SmallBusinessResult<M extends number = number> {
  readonly eligible: boolean
  readonly priorYearLimitEur: M
  readonly currentYearLimitEur: M
  /** Which limit is crossed, when one is. */
  readonly crossed: 'prior_year' | 'current_year' | null
}

/**
 * § 19 Abs. 1 UStG: from 2025 the turnover of the year before at most 25.000 € and of the running
 * year at most 100.000 € (crossing it ends the rule with that very turnover); up to 2024 22.000 €
 * and an expected 50.000 €.
 */
export function checkSmallBusiness(input: SmallBusinessInput): SmallBusinessResult {
  const result = checkSmallBusinessCents({
    ...input, priorYearTurnoverEur: centsFromEuro(input.priorYearTurnoverEur), currentYearTurnoverEur: centsFromEuro(input.currentYearTurnoverEur),
  })
  return { ...result, priorYearLimitEur: euroFromCents(result.priorYearLimitEur), currentYearLimitEur: euroFromCents(result.currentYearLimitEur) }
}

/** Compare turnover with the thresholds of § 19 UStG in the applicable year. */
export function checkSmallBusinessCents(input: SmallBusinessInput<Cents>): SmallBusinessResult<Cents> {
  const fromNewRule = appliesFrom('smallBusinessReform', input.year)
  const priorYearLimitEur = centsFromEuro(fromNewRule ? 25_000 : 22_000)
  if (input.founding) {
    // Founding year: only the running year counts, against the prior-year limit (§ 19 Abs. 2 UStG from
    // 2025, actual turnover; until 2024 the expected turnover, annualised, Abschn. 19.1 Abs. 4 UStAE).
    const months = Math.min(12, Math.max(1, Math.ceil(input.founding.monthsActive)))
    const turnover = fromNewRule ? input.currentYearTurnoverEur : scaleCents(input.currentYearTurnoverEur, 12, months)
    const crossed = turnover > priorYearLimitEur ? 'current_year' : null
    return { eligible: crossed === null, priorYearLimitEur, currentYearLimitEur: priorYearLimitEur, crossed }
  }
  const currentYearLimitEur = centsFromEuro(fromNewRule ? 100_000 : 50_000)
  const priorMonths = Math.min(12, Math.max(1, Math.ceil(input.priorYearMonthsActive ?? 12)))
  const prior = fromNewRule ? input.priorYearTurnoverEur : scaleCents(input.priorYearTurnoverEur, 12, priorMonths)
  const crossed = prior > priorYearLimitEur ? 'prior_year' : input.currentYearTurnoverEur > currentYearLimitEur ? 'current_year' : null
  return { eligible: crossed === null, priorYearLimitEur, currentYearLimitEur, crossed }
}

/**
 * From 2025 the rule ends with the very turnover that passes the running year's limit (§ 19 Abs. 1 Satz 1 UStG:
 * „im laufenden Kalenderjahr 100 000 Euro nicht überschreitet“; in the founding year 25.000 €): the supplies before
 * it stay tax-free, that one and all after it are taxed (Abschn. 19.1 UStAE, BMF 18.03.2025). Returns the date of
 * the first taxed supply, or null. Up to 2024 the limit was a forecast at the start of the year: no cut.
 */
export function smallBusinessCutoff(input: { readonly year: number; readonly founding: boolean; readonly supplies: readonly { readonly date: string; readonly netEur: number }[] }): string | null {
  return smallBusinessCutoffCents({ ...input, supplies: input.supplies.map(s => ({ ...s, netEur: centsFromEuro(s.netEur) })) })
}

/** Date of the supply triggering the change of treatment (§ 19 Abs. 1 UStG). */
export function smallBusinessCutoffCents(input: { readonly year: number; readonly founding: boolean; readonly supplies: readonly { readonly date: string; readonly netEur: Cents }[] }): string | null {
  if (!appliesFrom('smallBusinessReform', input.year)) return null
  const limit = centsFromEuro(input.founding ? 25_000 : 100_000)
  let sum = 0
  for (const s of [...input.supplies].sort((a, b) => a.date.localeCompare(b.date))) {
    sum = asCents(sum + s.netEur)
    if (sum > limit) return s.date
  }
  return null
}


export interface TradeTaxInput {
  readonly profitEur: number
  /** Additions (§ 8 GewStG) and deductions (§ 9) when known; 0 otherwise. */
  readonly additionsEur?: number | undefined
  readonly deductionsEur?: number | undefined
  /** The municipality's multiplier in percent (at least 200 %, 280 % from 2027). */
  readonly multiplierPercent: number
  /** The Erhebungszeitraum: it decides the minimum Hebesatz (§ 16 Abs. 4 GewStG). */
  readonly year: number
  /** Sole traders and partnerships get the 24.500 € allowance, corporations not. */
  readonly personalCompany: boolean
  /** § 35 EStG maximum from the income tax attributable to business income. */
  readonly attributableIncomeTaxEur?: number | undefined
}

export interface TradeTaxResult {
  readonly tradeIncomeEur: number
  readonly baseAmountEur: number
  readonly tradeTaxEur: number
  /** § 35 EStG: 4,0 × base amount, at most the trade tax; for sole traders and partnerships only. */
  readonly maximumCreditEur: number
  readonly incomeTaxCreditEur: number | null
  readonly netBurdenEur: number | null
}

/**
 * The Gewerbesteuer of `tradeTaxReturn` on profit, additions and deductions (§§ 7–11, 16 GewStG), without a
 * Gewerbeverlust; for a corporation without the allowance. One computation: this only adds the § 35 credit.
 */
export function estimateTradeTax(input: TradeTaxInput): TradeTaxResult {
  const full = tradeTaxReturn({
    year: input.year,
    profitEur: input.profitEur,
    otherAdditionsEur: input.additionsEur,
    otherDeductionsEur: input.deductionsEur,
    multiplierPercent: input.multiplierPercent,
    corporation: !input.personalCompany,
  })
  const maximumCreditEur = input.personalCompany ? Math.min(TRADE_TAX_CREDIT_FACTOR * full.baseAmountEur, full.tradeTaxEur) : 0
  const limit = input.attributableIncomeTaxEur
  if (limit !== undefined && (!Number.isFinite(limit) || limit < 0)) throw new RangeError('Invalid attributable income tax')
  const incomeTaxCreditEur = limit !== undefined ? Math.min(maximumCreditEur, limit) : maximumCreditEur === 0 ? 0 : null
  return {
    maximumCreditEur,
    tradeIncomeEur: full.roundedTradeIncomeEur,
    baseAmountEur: full.baseAmountEur,
    tradeTaxEur: full.tradeTaxEur,
    incomeTaxCreditEur,
    netBurdenEur: incomeTaxCreditEur === null ? null : sumEuroAmounts(full.tradeTaxEur, -incomeTaxCreditEur),
  }
}

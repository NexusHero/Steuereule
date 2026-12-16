import { asCents, centsFromEuro, decimalRatio, euroFromCents, floorToUnit, roundCentsRatio, WHOLE_EURO, shareHalfUp, type Cents } from '../../common/cents'
import { RETAINED_PROFIT_RATE_STEPS, appliesFrom, valueForYear } from '../../math/tax-parameters'
import { SOLI_RATE, progressionClause } from '../../math/tarif'
/**
 * Special tariffs of Gewinneinkünfte (ADR-0101 §22): the gain on selling or giving up the business
 * (§ 16 EStG) with the Fünftelregelung or the reduced rate (§ 34 Abs. 1, 3 EStG), and the retained
 * profit of a Bilanzierer (Thesaurierung, § 34a EStG). Sources: docs/research/self-employed-extension.html §6, §7.
 */

/** § 16 Abs. 4 EStG: 45.000 € once in a life from age 55 or permanently unable to work, less what the gain exceeds 136.000 €. */
export const DISPOSAL_ALLOWANCE_EUR = 45_000
export const DISPOSAL_ALLOWANCE_THRESHOLD_EUR = 136_000

export interface DisposalInput<M extends number = number> {
  /** Veräußerungspreis, or for an Aufgabe the gemeiner Wert of the assets and the proceeds of their sale. */
  readonly priceEur: M
  readonly costsEur: M
  /** Wert des Betriebsvermögens (capital account) at the date. */
  readonly capitalAccountEur: M
  /** The allowance is applied for and its conditions are met (age 55 or disability, never used before). */
  readonly allowance: boolean
}

/** Veräußerungs- or Aufgabegewinn (§ 16 Abs. 2 and 3 EStG) and the Freibetrag of § 16 Abs. 4 EStG. */
export function disposalGain(input: DisposalInput): { readonly gainEur: number; readonly allowanceEur: number; readonly taxableGainEur: number } {
  const gain = disposalGainCents({ priceEur: centsFromEuro(input.priceEur), costsEur: centsFromEuro(input.costsEur), capitalAccountEur: centsFromEuro(input.capitalAccountEur), allowance: input.allowance })
  return { gainEur: euroFromCents(gain.gainEur), allowanceEur: euroFromCents(gain.allowanceEur), taxableGainEur: euroFromCents(gain.taxableGainEur) }
}

/** § 16 Abs. 2–4 EStG: keep the gain and the reduction of the allowance in cents. */
export function disposalGainCents(input: DisposalInput<Cents>) {
  const gainEur = asCents(input.priceEur - input.costsEur - input.capitalAccountEur)
  const reduced = Math.max(0, centsFromEuro(DISPOSAL_ALLOWANCE_EUR) - Math.max(0, gainEur - centsFromEuro(DISPOSAL_ALLOWANCE_THRESHOLD_EUR)))
  const allowanceEur = asCents(input.allowance && gainEur > 0 ? Math.min(gainEur, reduced) : 0)
  return { gainEur, allowanceEur, taxableGainEur: asCents(Math.max(0, gainEur - allowanceEur)) }
}

/** § 34 Abs. 3 EStG: 56 % of the average rate, at least 14 %, on up to 5 Mio. €. */
const REDUCED_SHARE = 0.56
const REDUCED_FLOOR = 0.14
const REDUCED_CAP_EUR = 5_000_000

export interface RetainedProfitInput<M extends number = number> {
  readonly year: number
  /** Gewinn nach § 4 Abs. 1 / § 5 EStG of the business. */
  readonly profitEur: M
  readonly withdrawalsEur: M
  readonly depositsEur: M
  /** The Gewerbesteuer is added back to the nicht entnommene Gewinn from VZ 2024 (Abs. 2 Satz 1 n. F.; before, it stayed off, BMF 11.08.2008 Rz. 16). */
  readonly tradeTaxEur: M
  /**
   * From VZ 2024 withdrawals to pay the § 34a tax and its Soli stay out (Abs. 2 Satz 2), and withdrawals count
   * first as paying them (Satz 3): the app takes this year's § 34a tax itself. This field adds what was withdrawn
   * this year for the § 34a tax of earlier years.
   */
  readonly withdrawalsForRetainedTaxEur?: M | undefined
  /** The business is sold or given up this year (§ 16 Abs. 1, 3, § 18 Abs. 3): the whole carried amount is recaptured (Abs. 6 Nr. 1). */
  readonly disposal?: boolean | undefined
  /** The amount applied for; at most the nicht entnommene Gewinn. */
  readonly requestedEur: M
  /** Nachversteuerungspflichtiger Betrag of the last Feststellung (Abs. 3). */
  readonly carriedForwardEur: M
}

export interface RetainedProfit<M extends number = number> {
  readonly nonWithdrawnEur: M
  /** Begünstigungsbetrag (Abs. 3 Satz 1). */
  readonly favouredEur: M
  readonly rate: number
  /** The income tax on the favoured amount. */
  readonly taxEur: M
  readonly recaptureBaseEur: M
  /** Nachsteuer at 25 % (Abs. 4). */
  readonly recaptureEur: M
  /** To be declared at year end (Abs. 3): favoured − its tax and Soli + carried − recaptured. */
  readonly nextCarriedForwardEur: M
}

/** Abs. 1 Satz 1: 28,25 % until 2027, 27 % 2028–2029, 26 % 2030–2031, 25 % from 2032. */
export function retainedProfitRate(year: number): number {
  return valueForYear(RETAINED_PROFIT_RATE_STEPS, year)
}

const RECAPTURE_RATE = 0.25

/** Thesaurierungsbegünstigung and Nachversteuerung (§ 34a Abs. 1 to 4 and 6 EStG). */
export function retainedProfitTax(input: RetainedProfitInput): RetainedProfit {
  const result = retainedProfitTaxCents({
    year: input.year, disposal: input.disposal,
    profitEur: centsFromEuro(input.profitEur), withdrawalsEur: centsFromEuro(input.withdrawalsEur),
    depositsEur: centsFromEuro(input.depositsEur), tradeTaxEur: centsFromEuro(input.tradeTaxEur),
    requestedEur: centsFromEuro(input.requestedEur), carriedForwardEur: centsFromEuro(input.carriedForwardEur),
    withdrawalsForRetainedTaxEur: centsFromEuro(input.withdrawalsForRetainedTaxEur ?? 0),
  })
  return {
    rate: result.rate, nonWithdrawnEur: euroFromCents(result.nonWithdrawnEur), favouredEur: euroFromCents(result.favouredEur),
    taxEur: euroFromCents(result.taxEur), recaptureBaseEur: euroFromCents(result.recaptureBaseEur),
    recaptureEur: euroFromCents(result.recaptureEur), nextCarriedForwardEur: euroFromCents(result.nextCarriedForwardEur),
  }
}

const positive = (v: bigint) => v > 0n ? v : 0n
const lesser = (a: bigint, b: bigint) => a < b ? a : b

/** § 34a EStG: solve the circular withdrawal exclusion exactly and round only the declared amounts. */
export function retainedProfitTaxCents(input: RetainedProfitInput<Cents>): RetainedProfit<Cents> {
  const rate = retainedProfitRate(input.year)
  const reformed = appliesFrom('retainedProfitReform', input.year)
  const withdrawals = positive(BigInt(input.withdrawalsEur))
  const deposits = BigInt(input.depositsEur)
  const profit = BigInt(input.profitEur)
  const earlier = reformed ? positive(BigInt(input.withdrawalsForRetainedTaxEur ?? 0)) : 0n
  const adjusted = profit + (reformed ? positive(BigInt(input.tradeTaxEur)) : 0n)
  const [n, d] = decimalRatio(rate)
  const [soli, base] = decimalRatio(SOLI_RATE)
  // Abs. 2 Satz 3: below the caps, F = available + F × tax incl. Soli. Solve for F
  // as a fraction of a cent. The cap for exhausted withdrawals also covers negative deposits.
  const weight = reformed ? n * (base + soli) : 0n
  const unit = d * base
  const denominator = unit - weight
  const available = positive(adjusted - withdrawals + earlier + deposits)
  const cap = positive(lesser(lesser(profit, BigInt(input.requestedEur)), adjusted - positive(-deposits)))
  const favoured = lesser(cap * denominator, available * unit)
  const divisor = denominator * unit
  const excluded = lesser(withdrawals * divisor, earlier * divisor + favoured * weight)
  const balance = (withdrawals - deposits) * divisor - excluded
  const nonWithdrawnEur = roundCentsRatio(positive(adjusted * divisor - positive(balance)), divisor)
  const favouredEur = roundCentsRatio(favoured, denominator)
  const taxEur = shareHalfUp(favouredEur, rate)
  // Abs. 4 and 6: a disposal recaptures the entire amount, otherwise only the surplus.
  const surplus = positive(balance - positive(profit) * divisor)
  const carried = positive(BigInt(input.carriedForwardEur))
  const recaptureBaseEur = roundCentsRatio(input.disposal ? carried * divisor : lesser(surplus, carried * divisor), divisor)
  const recaptureEur = shareHalfUp(recaptureBaseEur, RECAPTURE_RATE)
  const remaining = carried + BigInt(favouredEur) - BigInt(taxEur) - BigInt(recaptureBaseEur)
  const nextCarriedForwardEur = roundCentsRatio(remaining * base - BigInt(taxEur) * soli, base)
  return { nonWithdrawnEur, favouredEur, rate, taxEur, recaptureBaseEur, recaptureEur, nextCarriedForwardEur }
}

export interface SpecialTariffFacts<M extends number = number> {
  /** A § 16 gain after the allowance, inside the zvE, taxed by § 34 Abs. 1 or 3. */
  readonly extraordinary?:
    | {
        readonly gainEur: M
        readonly method: 'fuenftel' | 'ermaessigt'
        /**
         * Further § 16 gains beside the one taxed at the reduced rate: § 34 Abs. 3 Satz 5 allows it for one
         * gain only, the others take the Fünftelregelung (Abs. 1).
         */
        readonly fifthGainEur?: M | undefined
      }
    | undefined
  /** A § 34a retained profit (and recapture) of a Bilanzierer. */
  readonly retained?: Pick<RetainedProfit<M>, 'favouredEur' | 'taxEur' | 'recaptureEur'> | undefined
}

/**
 * The tariff with the special parts taken out of it: `tariff(z)` is the plain tariff (Grund- or Splittingtarif) and
 * `progressionEur` the amount under § 32b EStG (0 = none); the result is the tax on the whole zvE `z`.
 * § 34 Abs. 1 and 3 EStG (with H 34.2 EStH, Berechnungsbeispiele) and § 34a Abs. 1 EStG. The progression clause
 * is composed here, not by the caller, because § 34 Abs. 1 Satz 3 changes the amount it counts: with a negative
 * verbleibendes zvE the benefits count only as far as they exceed it (H 34.2 Beispiel 4, BFH 11.12.2012, IX R 23/11).
 */
export function withSpecialTariffs(tariff: (z: number) => number, facts: SpecialTariffFacts | undefined, progressionEur = 0): (z: number) => number {
  const gain = facts?.extraordinary
  const retained = facts?.retained
  const compute = withSpecialTariffsCents(tariff, {
    extraordinary: gain && { method: gain.method, gainEur: centsFromEuro(gain.gainEur), fifthGainEur: centsFromEuro(gain.fifthGainEur ?? 0) },
    retained: retained && { favouredEur: centsFromEuro(retained.favouredEur), taxEur: centsFromEuro(retained.taxEur), recaptureEur: centsFromEuro(retained.recaptureEur) },
  }, centsFromEuro(progressionEur))
  return z => euroFromCents(compute(centsFromEuro(z)))
}

const floorEuro = (amount: number) => floorToUnit(asCents(amount), WHOLE_EURO)
const tariffBase = (amount: number) => floorEuro(amount) / WHOLE_EURO

// § 34 Abs. 3: take the larger of the two exact fractions. Do not truncate before
// adding the § 34a tax. All operands are integer cents or dimensionless fractions.
function reducedTax(gain: number, tax: number, income: number, extra: number): Cents {
  const [min, unit] = decimalRatio(REDUCED_FLOOR)
  const [n, d] = decimalRatio(REDUCED_SHARE)
  const numerator = n * BigInt(tax)
  const denominator = d * BigInt(income)
  const [p, q] = income > 0 && numerator * unit > min * denominator ? [numerator, denominator] : [min, unit]
  return floorEuro(asCents(extra + Number(BigInt(gain) * p / q)))
}

/** § 32a, § 32b, § 34 and § 34a EStG. Only the statutory tariff callback uses whole euros. */
export function withSpecialTariffsCents(tariff: (wholeEuros: number) => number, facts: SpecialTariffFacts<Cents> | undefined, progression = asCents(0)): (z: Cents) => Cents {
  const ordinaryTax = (z: number, benefits: number = progression) =>
    centsFromEuro(progressionClause(tariff, tariffBase(z), tariffBase(benefits)))
  if (!facts?.extraordinary && !facts?.retained) return ordinaryTax
  return z => {
    const favoured = Math.min(Math.max(0, facts.retained?.favouredEur ?? 0), Math.max(0, z))
    const rest = z - favoured
    const special = (facts.retained?.taxEur ?? 0) + (facts.retained?.recaptureEur ?? 0)
    const gain = Math.min(Math.max(0, facts.extraordinary?.gainEur ?? 0), Math.max(0, rest))
    if (gain <= 0 || !facts.extraordinary) return floorEuro(ordinaryTax(rest) + special)
    const ordinary = rest - gain
    if (facts.extraordinary.method === 'fuenftel') {
      // § 34 Abs. 1 Satz 3, BFH IX R 23/11. Only positive benefits absorb the negative remainder.
      const remaining = rest - Math.max(0, facts.extraordinary.gainEur)
      if (remaining < 0) {
        const benefits = progression > 0 ? Math.max(0, progression + remaining) : progression
        return floorEuro(5 * ordinaryTax(Math.floor(rest / 5), benefits) + special)
      }
      const baseline = ordinaryTax(ordinary)
      return floorEuro(baseline + 5 * (ordinaryTax(ordinary + Math.floor(gain / 5)) - baseline) + special)
    }
    const capped = Math.min(gain, centsFromEuro(REDUCED_CAP_EUR))
    const others = rest - capped
    const fifth = Math.min(Math.max(0, facts.extraordinary.fifthGainEur ?? 0), Math.max(0, others))
    if (fifth > 0) {
      // H 34.2 Beispiel 5: apply the reduced rate within the fifths calculation first.
      const withAbs3 = (base: number) => ordinaryTax(base - capped) + reducedTax(capped, ordinaryTax(base), base, 0)
      const withoutFifth = rest - fifth
      const fifthTax = 5 * (withAbs3(withoutFifth + Math.floor(fifth / 5)) - withAbs3(withoutFifth))
      return floorEuro(ordinaryTax(others - fifth) + fifthTax + reducedTax(capped, ordinaryTax(withoutFifth) + fifthTax, rest, 0) + special)
    }
    return reducedTax(capped, ordinaryTax(rest), rest, ordinaryTax(others) + special)
  }
}

import { roundToCents } from '../../common/cents'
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

export interface DisposalInput {
  /** Veräußerungspreis, or for an Aufgabe the gemeiner Wert of the assets and the proceeds of their sale. */
  readonly priceEur: number
  readonly costsEur: number
  /** Wert des Betriebsvermögens (capital account) at the date. */
  readonly capitalAccountEur: number
  /** The allowance is applied for and its conditions are met (age 55 or disability, never used before). */
  readonly allowance: boolean
}

/** Veräußerungs- or Aufgabegewinn (§ 16 Abs. 2 and 3 EStG) and the Freibetrag of § 16 Abs. 4 EStG. */
export function disposalGain(input: DisposalInput): { readonly gainEur: number; readonly allowanceEur: number; readonly taxableGainEur: number } {
  const gainEur = Math.round((input.priceEur - input.costsEur - input.capitalAccountEur) * 100) / 100
  const reduced = Math.max(0, DISPOSAL_ALLOWANCE_EUR - Math.max(0, gainEur - DISPOSAL_ALLOWANCE_THRESHOLD_EUR))
  const allowanceEur = input.allowance && gainEur > 0 ? Math.min(gainEur, reduced) : 0
  return { gainEur, allowanceEur, taxableGainEur: Math.max(0, gainEur - allowanceEur) }
}

/** § 34 Abs. 3 EStG: 56 % of the average rate, at least 14 %, on up to 5 Mio. €. */
const REDUCED_SHARE = 0.56
const REDUCED_FLOOR = 0.14
const REDUCED_CAP_EUR = 5_000_000

export interface RetainedProfitInput {
  readonly year: number
  /** Gewinn nach § 4 Abs. 1 / § 5 EStG of the business. */
  readonly profitEur: number
  readonly withdrawalsEur: number
  readonly depositsEur: number
  /** The Gewerbesteuer is added back to the nicht entnommene Gewinn from VZ 2024 (Abs. 2 Satz 1 n. F.; before, it stayed off, BMF 11.08.2008 Rz. 16). */
  readonly tradeTaxEur: number
  /**
   * From VZ 2024 withdrawals to pay the § 34a tax and its Soli stay out (Abs. 2 Satz 2), and withdrawals count
   * first as paying them (Satz 3): the app takes this year's § 34a tax itself. This field adds what was withdrawn
   * this year for the § 34a tax of earlier years.
   */
  readonly withdrawalsForRetainedTaxEur?: number | undefined
  /** The business is sold or given up this year (§ 16 Abs. 1, 3, § 18 Abs. 3): the whole carried amount is recaptured (Abs. 6 Nr. 1). */
  readonly disposal?: boolean | undefined
  /** The amount applied for; at most the nicht entnommene Gewinn. */
  readonly requestedEur: number
  /** Nachversteuerungspflichtiger Betrag of the last Feststellung (Abs. 3). */
  readonly carriedForwardEur: number
}

export interface RetainedProfit {
  readonly nonWithdrawnEur: number
  /** Begünstigungsbetrag (Abs. 3 Satz 1). */
  readonly favouredEur: number
  readonly rate: number
  /** The income tax on the favoured amount. */
  readonly taxEur: number
  readonly recaptureBaseEur: number
  /** Nachsteuer at 25 % (Abs. 4). */
  readonly recaptureEur: number
  /** To be declared at year end (Abs. 3): favoured − its tax and Soli + carried − recaptured. */
  readonly nextCarriedForwardEur: number
}

/** Abs. 1 Satz 1: 28,25 % until 2027, 27 % 2028–2029, 26 % 2030–2031, 25 % from 2032. */
export function retainedProfitRate(year: number): number {
  return valueForYear(RETAINED_PROFIT_RATE_STEPS, year)
}

const RECAPTURE_RATE = 0.25

/** Thesaurierungsbegünstigung and Nachversteuerung (§ 34a Abs. 1 to 4 and 6 EStG). */
export function retainedProfitTax(input: RetainedProfitInput): RetainedProfit {
  const rate = retainedProfitRate(input.year)
  const withdrawals = Math.max(0, input.withdrawalsEur)
  const reformed = appliesFrom('retainedProfitReform', input.year)
  const earlier = reformed ? Math.max(0, input.withdrawalsForRetainedTaxEur ?? 0) : 0
  const tradeTaxBack = reformed ? Math.max(0, input.tradeTaxEur) : 0
  const favouredFor = (excluded: number) => {
    const balance = withdrawals - excluded - input.depositsEur
    const nonWithdrawn = Math.max(0, input.profitEur - Math.max(0, balance) + tradeTaxBack)
    return { balance, nonWithdrawn, favoured: Math.min(Math.max(0, input.requestedEur), nonWithdrawn, Math.max(0, input.profitEur)) }
  }
  // Abs. 2 Satz 3 (from VZ 2024): withdrawals count first as paying this year's § 34a tax and its Soli. The tax
  // depends on the amount it frees, so the excluded part is the fixed point; each step moves by under a third.
  let excluded = Math.min(withdrawals, earlier)
  if (reformed) {
    for (let i = 0; i < 100; i++) {
      const next = Math.min(withdrawals, earlier + favouredFor(excluded).favoured * rate * (1 + SOLI_RATE))
      if (Math.abs(next - excluded) < 0.001) {
        excluded = next
        break
      }
      excluded = next
    }
  }
  const { balance, nonWithdrawn, favoured } = favouredFor(excluded)
  const nonWithdrawnEur = roundToCents(nonWithdrawn)
  const favouredEur = roundToCents(favoured)
  const taxEur = roundToCents(favouredEur * rate)
  // Abs. 4: a withdrawal surplus above the profit recaptures the carried amount, 25 %; a sale or Aufgabe of the
  // business recaptures all of it (Abs. 6 Nr. 1).
  const surplus = Math.max(0, balance - Math.max(0, input.profitEur))
  const carried = Math.max(0, input.carriedForwardEur)
  const recaptureBaseEur = roundToCents(input.disposal ? carried : Math.min(surplus, carried))
  const recaptureEur = roundToCents(recaptureBaseEur * RECAPTURE_RATE)
  const nextCarriedForwardEur = roundToCents(favouredEur - taxEur - taxEur * SOLI_RATE + Math.max(0, input.carriedForwardEur) - recaptureBaseEur)
  return { nonWithdrawnEur, favouredEur, rate, taxEur, recaptureBaseEur, recaptureEur, nextCarriedForwardEur }
}

export interface SpecialTariffFacts {
  /** A § 16 gain after the allowance, inside the zvE, taxed by § 34 Abs. 1 or 3. */
  readonly extraordinary?:
    | {
        readonly gainEur: number
        readonly method: 'fuenftel' | 'ermaessigt'
        /**
         * Further § 16 gains beside the one taxed at the reduced rate: § 34 Abs. 3 Satz 5 allows it for one
         * gain only, the others take the Fünftelregelung (Abs. 1).
         */
        readonly fifthGainEur?: number | undefined
      }
    | undefined
  /** A § 34a retained profit (and recapture) of a Bilanzierer. */
  readonly retained?: Pick<RetainedProfit, 'favouredEur' | 'taxEur' | 'recaptureEur'> | undefined
}

/**
 * The tariff with the special parts taken out of it: `tariff(z)` is the plain tariff (Grund- or Splittingtarif) and
 * `progressionEur` the amount under § 32b EStG (0 = none); the result is the tax on the whole zvE `z`.
 * § 34 Abs. 1 and 3 EStG (with H 34.2 EStH, Berechnungsbeispiele) and § 34a Abs. 1 EStG. The progression clause
 * is composed here, not by the caller, because § 34 Abs. 1 Satz 3 changes the amount it counts: with a negative
 * verbleibendes zvE the benefits count only as far as they exceed it (H 34.2 Beispiel 4, BFH 11.12.2012, IX R 23/11).
 */
export function withSpecialTariffs(tariff: (z: number) => number, facts: SpecialTariffFacts | undefined, progressionEur = 0): (z: number) => number {
  const ordinaryTax = (z: number) => progressionClause(tariff, z, progressionEur)
  if (!facts?.extraordinary && !facts?.retained) return ordinaryTax
  return (z: number) => {
    // § 34a comes first: the favoured amount leaves the tariff (Abs. 1 Satz 1), its own tax comes on top.
    const favoured = Math.min(Math.max(0, facts.retained?.favouredEur ?? 0), Math.max(0, z))
    const rest = z - favoured
    const special = (facts.retained?.taxEur ?? 0) + (facts.retained?.recaptureEur ?? 0)
    const gain = Math.min(Math.max(0, facts.extraordinary?.gainEur ?? 0), Math.max(0, rest))
    if (gain <= 0 || !facts.extraordinary) return Math.floor(ordinaryTax(rest) + special)
    const ordinary = rest - gain
    if (facts.extraordinary.method === 'fuenftel') {
      // § 34 Abs. 1 Satz 2; with a negative verbleibendes zvE (the gain above the zvE), Satz 3: five times the tax
      // on a fifth of the zvE. The § 32b benefits then count for the rate only as far as they exceed the negative
      // verbleibendes zvE (H 34.2 Beispiel 4).
      const remaining = rest - Math.max(0, facts.extraordinary.gainEur)
      if (remaining < 0) {
        // A repayment (negative amount) is not offset against the negative verbleibendes zvE: BFH IX R 23/11 limits
        // only benefits received, so a negative amount keeps lowering the rate in full.
        const countedBenefits = progressionEur > 0 ? Math.max(0, progressionEur + remaining) : progressionEur
        return Math.floor(5 * progressionClause(tariff, rest / 5, countedBenefits) + special)
      }
      return Math.floor(ordinaryTax(ordinary) + 5 * (ordinaryTax(ordinary + gain / 5) - ordinaryTax(ordinary)) + special)
    }
    const capped = Math.min(gain, REDUCED_CAP_EUR)
    // The rest of the income; a further gain in it (at most the rest) goes by the Fünftelregelung.
    const others = rest - capped
    const fifth = Math.min(Math.max(0, facts.extraordinary.fifthGainEur ?? 0), Math.max(0, others))
    if (fifth > 0) {
      // § 34 Abs. 1 and Abs. 3 together, as H 34.2 Beispiel 5 EStH computes it: the Fünftelregelung is the
      // difference of the tax with the reduced-rate gain inside it (Nr. 1), and the average rate for Abs. 3 is
      // the tax on the whole zvE with the Fünftelregelung applied (Nr. 2). Each tax is rounded down (§ 32a Abs. 1 Satz 6).
      const reducedAt = (zvE: number) => Math.floor(capped * Math.max(REDUCED_FLOOR, REDUCED_SHARE * (zvE > 0 ? ordinaryTax(zvE) / zvE : 0)))
      const withAbs3 = (zvE: number) => ordinaryTax(zvE - capped) + reducedAt(zvE)
      const withoutFifth = rest - fifth
      const fifthTax = 5 * (withAbs3(withoutFifth + fifth / 5) - withAbs3(withoutFifth))
      const averageRate = (ordinaryTax(withoutFifth) + fifthTax) / rest
      return Math.floor(ordinaryTax(others - fifth) + fifthTax + Math.floor(capped * Math.max(REDUCED_FLOOR, REDUCED_SHARE * averageRate)) + special)
    }
    const average = rest > 0 ? ordinaryTax(rest) / rest : 0
    const rate = Math.max(REDUCED_FLOOR, REDUCED_SHARE * average)
    return Math.floor(ordinaryTax(others) + capped * rate + special)
  }
}

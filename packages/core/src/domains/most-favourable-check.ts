import { asCents, centsFromEuro, type Cents, floorToUnit, WHOLE_EURO, euroFromCents, sumEuroAmounts } from '../common/cents'
import { flatRateTaxWithChurchTax } from './church-tax'
import {
  capitalFlatTax,
  incomeTax,
  isSupportedIncomeTaxYear,
  kirchensteuer,
  progressionClauseTax,
  solidaritaetszuschlagInCents,
  soliExemptionLimits,
  soliOnFlatTax,
  splittingTariff,
  type IncomeTaxYear,
  type ChurchTaxFactor,
} from '../math/tarif'
import type { Range } from '../common/range'
import { getTaxYearParameters } from '../math/tax-parameters'
import { taxAfterTradeTaxCreditCents, type TradeTaxCreditBasis } from './business/trade-tax'
import {
  progressionClauseLimit,
  type ProgressionClauseInput,
  type TariffComponent,
  type Uncertainty,
} from './filing-type-comparison'

export interface MostFavourableCheckInput {
  readonly kapitalertraege: number
  readonly remainingZvE: number
  readonly year: number
  readonly assessmentType: 'einzel' | 'zusammen'
  readonly progressionClause: ProgressionClauseInput
  readonly churchTaxFactor?: ChurchTaxFactor
}

/** Herkunfts-Metadaten an beiden Zahlen: beide tragen dieselben Eingaben und Bestandteile — die Unschärfe steckt im `unschaerfe`-Feld. */
export interface MostFavourableCheckSource<Amount extends number = number> {
  readonly kapitalertraege: Amount
  readonly remainingZvE: Amount
  readonly saversAllowance: Amount
  readonly assessmentType: 'einzel' | 'zusammen'
  readonly components: readonly TariffComponent[]
  /** On the estimate's figures: the lower end of its taxable income (`remainingZvE` is the upper end). */
  readonly remainingZvEFrom?: Amount
}

export type MostFavourableCheck<Amount extends number = number> =
  | {
      readonly statement: 'eindeutig'
      readonly recommendation: 'abgeltung' | 'persoenlich'
      readonly flatRateTax: Amount
      readonly personal: Amount
      readonly delta: Amount
      readonly uncertainty: Uncertainty<Amount>
      readonly provenance: MostFavourableCheckSource<Amount>
    }
  | {
      readonly statement: 'zu-knapp'
      readonly flatRateTax: Amount
      readonly personal: Amount
      readonly delta: Amount
      readonly uncertainty: Uncertainty<Amount>
      readonly provenance: MostFavourableCheckSource<Amount>
    }
  | {
      readonly statement: 'unbestimmt'
      readonly flatRateTax: Amount
      readonly personal: Amount
      readonly delta: Amount
      readonly uncertainty: Uncertainty<Amount>
      readonly provenance: MostFavourableCheckSource<Amount>
    }

function validate(input: MostFavourableCheckInput): void {
  if (!Number.isFinite(input.kapitalertraege) || !Number.isFinite(input.remainingZvE)) {
    throw new RangeError('kapitalertraege and uebrigesZvE must be finite numbers')
  }
  if (input.kapitalertraege < 0 || input.remainingZvE < 0) {
    throw new RangeError('kapitalertraege and uebrigesZvE must not be negative')
  }
  if (!Number.isInteger(input.kapitalertraege) || !Number.isInteger(input.remainingZvE)) {
    throw new RangeError('kapitalertraege and uebrigesZvE must be whole euros (integers)')
  }
}

function tariffOnBasis(basis: number, assessmentType: 'einzel' | 'zusammen', year: IncomeTaxYear): number {
  if (assessmentType === 'einzel') return incomeTax(basis, year)
  return splittingTariff(basis, 0, year)
}

/**
 * The tax the capital income costs at the personal rate. Under the check the saver's allowance is
 * deducted just as under the flat rate (§ 20 Abs. 9 EStG applies to all capital income): only the
 * rest is added to the taxable income.
 */
function personalTax(input: MostFavourableCheckInput, assessmentBase: number, year: IncomeTaxYear, factor: ChurchTaxFactor): number {
  const { remainingZvE, assessmentType } = input
  const soliLimits = getTaxYearParameters(year).soliLimits
  const exemptionLimit = assessmentType === 'einzel' ? soliLimits.single : soliLimits.joint

  const incomeTaxWith = tariffOnBasis(remainingZvE + assessmentBase, assessmentType, year)
  const incomeTaxWithout = tariffOnBasis(remainingZvE, assessmentType, year)
  const incomeTaxDifference = incomeTaxWith - incomeTaxWithout

  const soliDifference = (solidaritaetszuschlagInCents(incomeTaxWith, exemptionLimit) - solidaritaetszuschlagInCents(incomeTaxWithout, exemptionLimit)) / 100
  const kist = kirchensteuer(incomeTaxDifference, factor)

  return sumEuroAmounts(incomeTaxDifference, soliDifference, kist)
}

export function mostFavourableCheck(input: MostFavourableCheckInput): MostFavourableCheck {
  validate(input)
  const { kapitalertraege, remainingZvE, assessmentType, progressionClause } = input
  if (!isSupportedIncomeTaxYear(input.year)) {
    throw new RangeError(`Unsupported tax year for §32a EStG: ${input.year}`)
  }
  const year: IncomeTaxYear = input.year
  const factor = input.churchTaxFactor ?? 0
  const params = getTaxYearParameters(year)

  const saversAllowance = assessmentType === 'einzel' ? params.lumpSums.saverSingle : params.lumpSums.saverJoint
  const assessmentBase = Math.max(0, kapitalertraege - saversAllowance)
  // § 32d Abs. 1 Satz 4 EStG: ESt = e / (4 + k) — the church tax (k) is deducted inside the formula,
  // which is the same as lowering the 25 % by churchTaxReductionShare (25 %) of the church tax.
  const flatRate = flatRateTaxWithChurchTax(assessmentBase, factor)
  const flatRateTaxAmount = factor === 0 ? Math.floor(params.capital.flatRateTaxRate * assessmentBase) : flatRate.incomeTax

  // § 3 Abs. 3 Satz 2 SolZG: the tax under § 32d Abs. 1 is left out of the exemption limit, so its Soli is
  // 5,5 % from the first euro (as the estimate charges it); the limit applies on the tariff side only.
  const flatRateTax = sumEuroAmounts(flatRateTaxAmount, flatRate.churchTax, soliOnFlatTax(flatRateTaxAmount) / 100)

  const personal = personalTax(input, assessmentBase, year, factor)

  const delta = sumEuroAmounts(personal, -flatRateTax)

  const components: TariffComponent[] =
    factor === 0 ? ['einkommensteuer', 'solidaritaetszuschlag'] : ['einkommensteuer', 'solidaritaetszuschlag', 'kirchensteuer']
  const provenance: MostFavourableCheckSource = {
    kapitalertraege,
    remainingZvE,
    saversAllowance,
    assessmentType,
    components,
  }

  const uncertainty = progressionClauseLimit(progressionClause)

  if (uncertainty.kind === 'unbestimmt') {
    return { statement: 'unbestimmt', flatRateTax, personal, delta, uncertainty, provenance }
  }
  if (Math.abs(delta) > uncertainty.upperLimit) {
    return {
      statement: 'eindeutig',
      recommendation: delta < 0 ? 'persoenlich' : 'abgeltung',
      flatRateTax,
      personal,
      delta,
      uncertainty,
      provenance,
    }
  }
  return { statement: 'zu-knapp', flatRateTax, personal, delta, uncertainty, provenance }
}

export interface EstimateCapitalCheckInput {
  readonly kapitalertraege: number
  readonly year: number
  /** The estimate's assessment: `zusammen` for a joint return (splitting tariff, 2.000 € allowance). */
  readonly assessmentType: 'einzel' | 'zusammen'
  /** The estimate's taxable income without the capital income (after the child allowance where it wins). */
  readonly taxableIncome: Range
  /** What the estimate put under the progression clause (§ 32b EStG); 0 = the plain tariff, negative = benefits repaid. */
  readonly progressionIncomeEur: number
  readonly churchTaxFactor?: ChurchTaxFactor
  /** The estimate's § 35 EStG credit (`business.tradeTaxCreditBasis`): it comes off the tariff tax on both sides. */
  readonly tradeTaxCredit?: TradeTaxCreditBasis | undefined
}

/**
 * § 32d Abs. 6 EStG on the figures of the Cockpit estimate: the tariff tax the capital income adds to
 * the estimate's taxable income (with it minus without it, on the estimate's tariff and § 32b income)
 * against the flat tax as the estimate charges it — 25 % plus 5,5 % Soli from the first euro (§ 3
 * Abs. 3 SolZG leaves the tax under § 32d out of the exemption limit). The Soli on the tariff side keeps its
 * cents (§ 4 SolZG), for a couple and a single person alike. Where
 * the estimate is a range, the figures are those of its upper end and the spread is the margin. With a trade
 * the § 35 credit comes off both tariff taxes, its ceiling widened by the capital income on the one side.
 */
export function capitalCheckInCents(input: Omit<EstimateCapitalCheckInput, 'kapitalertraege' | 'taxableIncome' | 'progressionIncomeEur' | 'tradeTaxCredit'> & {
  tradeTaxCredit?: TradeTaxCreditBasis<Cents> | undefined
  kapitalertraege: Cents
  taxableIncome: { from: Cents; to: Cents }
  progressionIncomeEur: Cents
}): MostFavourableCheck<Cents> {
  const { kapitalertraege, assessmentType, taxableIncome } = input
  if (!Number.isSafeInteger(kapitalertraege) || kapitalertraege % WHOLE_EURO !== 0 || kapitalertraege < 0) throw new RangeError('kapitalertraege must be a non-negative whole euro amount')
  if (!isSupportedIncomeTaxYear(input.year)) throw new RangeError(`Unsupported tax year for §32a EStG: ${input.year}`)
  const year: IncomeTaxYear = input.year
  const factor = input.churchTaxFactor ?? 0
  const params = getTaxYearParameters(year)
  const joint = assessmentType === 'zusammen'
  const saversAllowance = centsFromEuro(joint ? params.lumpSums.saverJoint : params.lumpSums.saverSingle)
  // The tariff package only accepts whole euros. Keep cents until this boundary.
  const tariffAmount = (amount: Cents) => euroFromCents(floorToUnit(amount, WHOLE_EURO))
  const base = tariffAmount(asCents(Math.max(0, kapitalertraege - saversAllowance)))

  const flat = factor === 0 ? { incomeTax: capitalFlatTax(base, year), churchTax: 0 } : flatRateTaxWithChurchTax(base, factor)
  const flatRateTax = asCents(centsFromEuro(flat.incomeTax) + centsFromEuro(flat.churchTax) + soliOnFlatTax(flat.incomeTax))

  const progression = tariffAmount(input.progressionIncomeEur)
  const tariff = (z: number) =>
    progression !== 0 ? progressionClauseTax(z, progression, year, joint) : joint ? splittingTariff(z, 0, year) : incomeTax(z, year)
  const limits = soliExemptionLimits(year)
  const soliInCents = (tax: number) => solidaritaetszuschlagInCents(tax, joint ? limits.joint : limits.single)
  const personalAt = (z: Cents) => {
    const zvE = Math.max(0, tariffAmount(z))
    const tariffWithCapital = tariff(zvE + base)
    const tariffWithout = tariff(zvE)
    // § 35: the capital income joins the positive income of the ceiling; the Soli follows the tax after the credit
    // (§ 3 Abs. 2 SolZG), the church tax the tax before it (§ 51a Abs. 2 Satz 3 EStG).
    const credit = input.tradeTaxCredit
    const withCapital = credit ? taxAfterTradeTaxCreditCents(credit, centsFromEuro(tariffWithCapital), centsFromEuro(base)) : centsFromEuro(tariffWithCapital)
    const without = credit ? taxAfterTradeTaxCreditCents(credit, centsFromEuro(tariffWithout)) : centsFromEuro(tariffWithout)
    return asCents(withCapital - without + soliInCents(tariffAmount(withCapital)) - soliInCents(tariffAmount(without)) +
      centsFromEuro(kirchensteuer(tariffWithCapital - tariffWithout, factor)))
  }
  const personal = personalAt(taxableIncome.to)
  const delta = asCents(personal - flatRateTax)
  const spread = Math.abs(personal - personalAt(taxableIncome.from))
  const uncertainty: Uncertainty<Cents> = { kind: 'bestimmt', upperLimit: asCents(-floorToUnit(asCents(-spread), WHOLE_EURO)) }
  const provenance: MostFavourableCheckSource<Cents> = {
    kapitalertraege,
    remainingZvE: taxableIncome.to,
    remainingZvEFrom: taxableIncome.from,
    saversAllowance,
    assessmentType,
    components: factor === 0 ? ['einkommensteuer', 'solidaritaetszuschlag'] : ['einkommensteuer', 'solidaritaetszuschlag', 'kirchensteuer'],
  }
  if (Math.abs(delta) > uncertainty.upperLimit) {
    return { statement: 'eindeutig', recommendation: delta < 0 ? 'persoenlich' : 'abgeltung', flatRateTax, personal, delta, uncertainty, provenance }
  }
  return { statement: 'zu-knapp', flatRateTax, personal, delta, uncertainty, provenance }
}

/** @pure-helper Project a legacy estimate to cents and render the result for euro consumers. */
export function mostFavourableCheckOnEstimate(input: EstimateCapitalCheckInput): MostFavourableCheck {
  const credit = input.tradeTaxCredit
  const result = capitalCheckInCents({
    ...input,
    tradeTaxCredit: credit && { tradeIncomeEur: centsFromEuro(credit.tradeIncomeEur), totalIncomeEur: centsFromEuro(credit.totalIncomeEur), volumeEur: centsFromEuro(credit.volumeEur) },
    kapitalertraege: centsFromEuro(input.kapitalertraege), progressionIncomeEur: centsFromEuro(input.progressionIncomeEur),
    taxableIncome: { from: centsFromEuro(input.taxableIncome.from), to: centsFromEuro(input.taxableIncome.to) },
  })
  const { provenance: source, uncertainty } = result
  return {
    ...result,
    flatRateTax: euroFromCents(result.flatRateTax), personal: euroFromCents(result.personal), delta: euroFromCents(result.delta),
    uncertainty: uncertainty.kind === 'bestimmt' ? { kind: 'bestimmt', upperLimit: euroFromCents(uncertainty.upperLimit) } : uncertainty,
    provenance: {
      assessmentType: source.assessmentType, components: source.components, kapitalertraege: euroFromCents(source.kapitalertraege),
      remainingZvE: euroFromCents(source.remainingZvE), saversAllowance: euroFromCents(source.saversAllowance),
      ...(source.remainingZvEFrom === undefined ? {} : { remainingZvEFrom: euroFromCents(source.remainingZvEFrom) }),
    },
  }
}

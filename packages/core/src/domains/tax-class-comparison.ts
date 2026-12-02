import {
  calculateFactor,
  calculateWageTax,
  isWageTaxYear,
  kirchensteuer,
  soliExemptionLimits,
  solidaritaetszuschlagInCents,
  type CareInsurance,
  type ChurchTaxFactor,
  type TaxClass,
  type WageTaxYear,
} from '../math/tarif'
import { centsFromEuro, euroFromCents, floorShare, WHOLE_EURO, type Cents } from '../common/cents'
import { AVERAGE_HEALTH_ADDITIONAL_RATE } from '../math/tax-parameters'
import { employeeContributions } from './social-contributions'

/**
 * The tax class calculator for spouses and registered partners (#651): what each partner keeps a month in III/V, V/III,
 * IV/IV and IV/IV with factor (§ 38b Abs. 1, § 39f EStG), what is withheld over the year, and the refund or back
 * payment against the income tax of the joint assessment.
 *
 * The choice does not change the annual tax: it is the same Y in every variant, the voraussichtliche Einkommensteuer of
 * both by the Splittingverfahren that § 39f Abs. 1 Satz 3 EStG defines for the factor, from the zu versteuernde
 * Jahresbeträge the Programmablaufplan derives from each wage. Only the withholding moves, so the difference between
 * the variants is timing, not a saving. The real assessment can differ from Y (Werbungskosten above the Pauschbetrag,
 * actual Vorsorgeaufwendungen, other income); the comparison says so instead of pretending otherwise.
 *
 * Not computed: wage replacement benefits (Elterngeld, Krankengeld, ALG I follow the net of the tax class: the caller
 * names that as a hint), child allowances in the Soli and church tax base, a Freibetrag, private health insurance.
 */
export const TAX_CLASS_COMBINATIONS = ['III/V', 'V/III', 'IV/IV', 'IV/IV-Faktor'] as const
export type TaxClassCombination = (typeof TAX_CLASS_COMBINATIONS)[number]

export interface TaxClassPartnerInput {
  /** Voraussichtlicher Jahresarbeitslohn in euros. */
  readonly annualGross: number
  /** Default 0. */
  readonly churchTaxRate?: ChurchTaxFactor
  /** Zusatzbeitragssatz in percent; default the average of the year (§ 242a SGB V). */
  readonly healthAdditionalRate?: number
  readonly care?: CareInsurance
}

export interface TaxClassComparisonInput {
  readonly year: WageTaxYear
  /** Person A: in III/V the partner in class III. */
  readonly partnerA: TaxClassPartnerInput
  readonly partnerB: TaxClassPartnerInput
  /** The combination the couple has now, to mark it. */
  readonly current?: TaxClassCombination
}

export interface PartnerMonth {
  readonly taxClass: TaxClass
  /** The § 39f factor in IV/IV with factor, else null. */
  readonly factor: number | null
  readonly gross: number
  readonly wageTax: number
  readonly solidaritySurcharge: number
  readonly churchTax: number
  /** The employee's social contributions; null in the Übergangsbereich, where they are not modelled. */
  readonly socialContributions: number | null
  /** Gross minus taxes minus contributions; null where the contributions are. */
  readonly net: number | null
}

export interface TaxClassVariant {
  readonly combination: TaxClassCombination
  /** False only for the factor variant when the factor would not be below 1 (§ 39f Abs. 1 Satz 1 EStG). */
  readonly available: boolean
  readonly partnerA: PartnerMonth
  readonly partnerB: PartnerMonth
  /** Lohnsteuer, Soli and church tax of both over twelve months. */
  readonly withheldPerYear: number
  /** Annual tax minus withheld: above 0 a back payment, below 0 a refund. */
  readonly settlement: number
  /** § 46 Abs. 2 Nr. 3a EStG: both earn wages and one is in class V, or the factor is entered. */
  readonly filingMandatory: boolean
}

export interface AnnualTax {
  /** Y of § 39f Abs. 1 Satz 3 EStG, whole euros. */
  readonly incomeTax: number
  readonly solidaritySurcharge: number
  readonly churchTax: number
  readonly total: number
}

export interface TaxClassComparison {
  readonly year: WageTaxYear
  readonly annualTax: AnnualTax
  /** The factor of the Finanzamt, or null when it would not be below 1. */
  readonly factor: number | null
  readonly variants: readonly TaxClassVariant[]
  readonly current: TaxClassCombination | null
}

const CLASSES: Readonly<Record<TaxClassCombination, readonly [TaxClass, TaxClass]>> = {
  'III/V': [3, 5],
  'V/III': [5, 3],
  'IV/IV': [4, 4],
  'IV/IV-Faktor': [4, 4],
}

const MONTHS = 12
const CENT = 1

/** Cents dropped: the employer pays the monthly wage, the annual figure is twelve of them. */
function monthly(annualGross: number): number {
  return euroFromCents(floorShare(centsFromEuro(annualGross), 1, MONTHS, CENT))
}

const cents = centsFromEuro
const euros = (c: number): number => euroFromCents(c as Cents)

/**
 * Compares the Steuerklassenkombinationen of § 38b Abs. 1 Satz 2 Nr. 3 to 5 EStG and the Faktorverfahren of § 39f EStG
 * for one couple; `filingMandatory` follows § 46 Abs. 2 Nr. 3a EStG.
 *
 * @throws RangeError for a year without a wage tax PAP or a negative or non-finite wage.
 */
export function compareTaxClasses(input: TaxClassComparisonInput): TaxClassComparison {
  const { year, partnerA, partnerB } = input
  if (!isWageTaxYear(year)) throw new RangeError(`No tax class comparison for ${String(year)}`)
  for (const p of [partnerA, partnerB]) {
    if (!Number.isFinite(p.annualGross) || p.annualGross < 0) throw new RangeError('annualGross must be a finite amount ≥ 0')
  }
  const rate = (p: TaxClassPartnerInput) => p.healthAdditionalRate ?? AVERAGE_HEALTH_ADDITIONAL_RATE[year]
  const care = (p: TaxClassPartnerInput) => (p.care ? { care: p.care } : {})

  const factorResult = calculateFactor({
    year,
    partnerA: { annualGross: partnerA.annualGross, healthAdditionalRate: rate(partnerA), ...care(partnerA) },
    partnerB: { annualGross: partnerB.annualGross, healthAdditionalRate: rate(partnerB), ...care(partnerB) },
  })
  const annualTax = jointAnnualTax(year, factorResult.expectedIncomeTax, partnerA, partnerB, rate)

  const month = (p: TaxClassPartnerInput, taxClass: TaxClass, factor: number | null): PartnerMonth => {
    const gross = monthly(p.annualGross)
    const tax = calculateWageTax({
      year,
      taxClass,
      ...(factor === null ? {} : { factor }),
      gross,
      healthAdditionalRate: rate(p),
      churchTaxRate: p.churchTaxRate ?? 0,
      ...care(p),
    })
    const contributions = employeeContributions({ year, monthlyGross: gross, healthAdditionalRate: rate(p), ...care(p) })
    const socialContributions = contributions?.total ?? null
    const net = socialContributions === null ? null : euros(cents(gross) - cents(tax.wageTax) - cents(tax.solidaritySurcharge) - cents(tax.churchTax) - cents(socialContributions))
    return { taxClass, factor, gross, wageTax: tax.wageTax, solidaritySurcharge: tax.solidaritySurcharge, churchTax: tax.churchTax, socialContributions, net }
  }

  const bothEarn = partnerA.annualGross > 0 && partnerB.annualGross > 0
  const variants = TAX_CLASS_COMBINATIONS.map((combination): TaxClassVariant => {
    const [classA, classB] = CLASSES[combination]
    const withFactor = combination === 'IV/IV-Faktor'
    const factor = withFactor ? factorResult.factor : null
    const a = month(partnerA, classA, factor)
    const b = month(partnerB, classB, factor)
    const withheldCents = MONTHS * [a, b].reduce((sum, p) => sum + cents(p.wageTax) + cents(p.solidaritySurcharge) + cents(p.churchTax), 0)
    return {
      combination,
      available: !withFactor || factorResult.factor !== null,
      partnerA: a,
      partnerB: b,
      withheldPerYear: euros(withheldCents),
      settlement: euros(cents(annualTax.total) - withheldCents),
      filingMandatory: bothEarn && (classA === 5 || classB === 5 || factor !== null),
    }
  })

  return { year, annualTax, factor: factorResult.factor, variants, current: input.current ?? null }
}

/**
 * Soli and church tax on Y for the joint assessment. Church tax: Y split between the spouses in proportion to the
 * income tax each would owe on their own share (the Grundtarif on the own zu versteuernde Jahresbetrag, which is the
 * class IV Lohnsteuer of the year), and the rate of each applied to their part; a couple of one church pays on all.
 */
function jointAnnualTax(
  year: WageTaxYear,
  incomeTax: number,
  a: TaxClassPartnerInput,
  b: TaxClassPartnerInput,
  rate: (p: TaxClassPartnerInput) => number,
): AnnualTax {
  const soliCents = solidaritaetszuschlagInCents(incomeTax, soliExemptionLimits(year).joint)
  const churchA = a.churchTaxRate ?? 0
  const churchB = b.churchTaxRate ?? 0
  let church: number
  if (churchA === churchB) church = kirchensteuer(incomeTax, churchA)
  else {
    const own = (p: TaxClassPartnerInput) =>
      calculateWageTax({ year, taxClass: 4, gross: p.annualGross, period: 'year', healthAdditionalRate: rate(p), ...(p.care ? { care: p.care } : {}) }).wageTax
    const ownA = own(a)
    const ownB = own(b)
    const shareA = ownA + ownB === 0 ? 0 : euros(floorShare(cents(incomeTax), cents(ownA), cents(ownA) + cents(ownB), WHOLE_EURO))
    church = kirchensteuer(shareA, churchA) + kirchensteuer(incomeTax - shareA, churchB)
  }
  return { incomeTax, solidaritySurcharge: euros(soliCents), churchTax: church, total: euros(cents(incomeTax) + soliCents + cents(church)) }
}

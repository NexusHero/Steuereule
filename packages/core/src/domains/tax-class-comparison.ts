import {
  calculateFactorFromCents,
  calculateWageTaxInCents,
  isWageTaxYear,
  isChurchTaxFactor,
  soliExemptionLimits,
  solidaritaetszuschlagInCents,
  type CareInsurance,
  type ChurchTaxFactor,
  type TaxClass,
  type WageTaxYear,
} from '../math/tarif'
import { asCents, minorAmount, euroFromCents, floorShare, FULL_PERCENT, WHOLE_EURO, type Cents } from '../common/cents'
import { AVERAGE_HEALTH_ADDITIONAL_RATE } from '../math/tax-parameters'
import { employeeContributionsInCents } from './social-contributions'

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

export interface TaxClassPartnerInput<Amount extends number = number> {
  /** Voraussichtlicher Jahresarbeitslohn in the input unit. */
  readonly annualGross: Amount
  /** Default 0. */
  readonly churchTaxRate?: ChurchTaxFactor
  /** Zusatzbeitragssatz in percent; default the average of the year (§ 242a SGB V). */
  readonly healthAdditionalRate?: number
  readonly care?: CareInsurance
}

export interface TaxClassComparisonInput<Amount extends number = number> {
  readonly year: WageTaxYear
  /** Person A: in III/V the partner in class III. */
  readonly partnerA: TaxClassPartnerInput<Amount>
  readonly partnerB: TaxClassPartnerInput<Amount>
  /** The combination the couple has now, to mark it. */
  readonly current?: TaxClassCombination
}

export interface PartnerMonth<Amount extends number = number> {
  readonly taxClass: TaxClass
  /** The § 39f factor in IV/IV with factor, else null. */
  readonly factor: number | null
  readonly gross: Amount
  readonly wageTax: Amount
  readonly solidaritySurcharge: Amount
  readonly churchTax: Amount
  /** The employee's social contributions; null in the Übergangsbereich, where they are not modelled. */
  readonly socialContributions: Amount | null
  /** Gross minus taxes minus contributions; null where the contributions are. */
  readonly net: Amount | null
}

export interface TaxClassVariant<Amount extends number = number> {
  readonly combination: TaxClassCombination
  /** False only for the factor variant when the factor would not be below 1 (§ 39f Abs. 1 Satz 1 EStG). */
  readonly available: boolean
  readonly partnerA: PartnerMonth<Amount>
  readonly partnerB: PartnerMonth<Amount>
  /** Lohnsteuer, Soli and church tax of both over twelve months. */
  readonly withheldPerYear: Amount
  /** Annual tax minus withheld: above 0 a back payment, below 0 a refund. */
  readonly settlement: Amount
  /** § 46 Abs. 2 Nr. 3a EStG: both earn wages and one is in class V, or the factor is entered. */
  readonly filingMandatory: boolean
}

export interface AnnualTax<Amount extends number = number> {
  /** Y of § 39f Abs. 1 Satz 3 EStG, whole euros. */
  readonly incomeTax: Amount
  readonly solidaritySurcharge: Amount
  readonly churchTax: Amount
  readonly total: Amount
}

export interface TaxClassComparison<Amount extends number = number> {
  readonly year: WageTaxYear
  readonly annualTax: AnnualTax<Amount>
  /** The factor of the Finanzamt, or null when it would not be below 1. */
  readonly factor: number | null
  readonly variants: readonly TaxClassVariant<Amount>[]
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
function monthly(annualGross: Cents): Cents {
  return floorShare(annualGross, 1, MONTHS, CENT)
}

/**
 * Compares the Steuerklassenkombinationen of § 38b Abs. 1 Satz 2 Nr. 3 to 5 EStG and the Faktorverfahren of § 39f EStG
 * for one couple; `filingMandatory` follows § 46 Abs. 2 Nr. 3a EStG.
 *
 * @throws RangeError for a year without a wage tax PAP or a negative or non-finite wage.
 */
export function compareTaxClasses(input: TaxClassComparisonInput): TaxClassComparison {
  const partner = (p: TaxClassPartnerInput): TaxClassPartnerInput<Cents> => ({ ...p, annualGross: asCents(minorAmount(p.annualGross)) })
  const r = compareTaxClassesInCents({ ...input, partnerA: partner(input.partnerA), partnerB: partner(input.partnerB) })
  const month = (m: PartnerMonth<Cents>): PartnerMonth => ({
    ...m, gross: euroFromCents(m.gross), wageTax: euroFromCents(m.wageTax),
    solidaritySurcharge: euroFromCents(m.solidaritySurcharge), churchTax: euroFromCents(m.churchTax),
    socialContributions: m.socialContributions === null ? null : euroFromCents(m.socialContributions),
    net: m.net === null ? null : euroFromCents(m.net),
  })
  return {
    ...r,
    annualTax: {
      incomeTax: euroFromCents(r.annualTax.incomeTax), solidaritySurcharge: euroFromCents(r.annualTax.solidaritySurcharge),
      churchTax: euroFromCents(r.annualTax.churchTax), total: euroFromCents(r.annualTax.total),
    },
    variants: r.variants.map((v) => ({
      ...v, partnerA: month(v.partnerA), partnerB: month(v.partnerB),
      withheldPerYear: euroFromCents(v.withheldPerYear), settlement: euroFromCents(v.settlement),
    })),
  }
}

/** Integer payroll for the class combinations and the factor under § 39f EStG. */
export function compareTaxClassesInCents(input: TaxClassComparisonInput<Cents>): TaxClassComparison<Cents> {
  const { year, partnerA, partnerB } = input
  if (!isWageTaxYear(year)) throw new RangeError(`No tax class comparison for ${String(year)}`)
  for (const p of [partnerA, partnerB]) {
    if (!Number.isSafeInteger(p.annualGross) || p.annualGross < 0) throw new RangeError('annualGross must be a finite amount ≥ 0')
  }
  const rate = (p: TaxClassPartnerInput<Cents>) => p.healthAdditionalRate ?? AVERAGE_HEALTH_ADDITIONAL_RATE[year]
  const care = (p: TaxClassPartnerInput<Cents>) => (p.care ? { care: p.care } : {})

  const factorResult = calculateFactorFromCents({
    year,
    partnerA: { annualGrossCent: partnerA.annualGross, healthAdditionalRate: rate(partnerA), ...care(partnerA) },
    partnerB: { annualGrossCent: partnerB.annualGross, healthAdditionalRate: rate(partnerB), ...care(partnerB) },
  })
  const annualTax = jointAnnualTax(year, factorResult.expectedIncomeTax, partnerA, partnerB, rate)

  const month = (p: TaxClassPartnerInput<Cents>, taxClass: TaxClass, factor: number | null): PartnerMonth<Cents> => {
    const gross = monthly(p.annualGross)
    const tax = calculateWageTaxInCents({
      year,
      taxClass,
      ...(factor === null ? {} : { factor }),
      grossCent: gross,
      healthAdditionalRate: rate(p),
      churchTaxRate: p.churchTaxRate ?? 0,
      ...care(p),
    })
    const contributions = employeeContributionsInCents({ year, monthlyGross: gross, healthAdditionalRate: rate(p), ...care(p) })
    const socialContributions = contributions?.total ?? null
    const wageTax = asCents(tax.wageTaxCent)
    const solidaritySurcharge = asCents(tax.solidaritySurchargeCent)
    const churchTax = asCents(tax.churchTaxCent)
    const net = socialContributions === null ? null : asCents(gross - wageTax - solidaritySurcharge - churchTax - socialContributions)
    return { taxClass, factor, gross, wageTax, solidaritySurcharge, churchTax, socialContributions, net }
  }

  const bothEarn = partnerA.annualGross > 0 && partnerB.annualGross > 0
  const variants = TAX_CLASS_COMBINATIONS.map((combination): TaxClassVariant<Cents> => {
    const [classA, classB] = CLASSES[combination]
    const withFactor = combination === 'IV/IV-Faktor'
    const factor = withFactor ? factorResult.factor : null
    const a = month(partnerA, classA, factor)
    const b = month(partnerB, classB, factor)
    const withheldCents = MONTHS * [a, b].reduce((sum, p) => sum + p.wageTax + p.solidaritySurcharge + p.churchTax, 0)
    return {
      combination,
      available: !withFactor || factorResult.factor !== null,
      partnerA: a,
      partnerB: b,
      withheldPerYear: asCents(withheldCents),
      settlement: asCents(annualTax.total - withheldCents),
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
  a: TaxClassPartnerInput<Cents>,
  b: TaxClassPartnerInput<Cents>,
  rate: (p: TaxClassPartnerInput<Cents>) => number,
): AnnualTax<Cents> {
  const soliCents = solidaritaetszuschlagInCents(incomeTax, soliExemptionLimits(year).joint)
  const churchA = a.churchTaxRate ?? 0
  const churchB = b.churchTaxRate ?? 0
  const income = asCents(incomeTax * WHOLE_EURO)
  const churchOn = (base: Cents, fraction: ChurchTaxFactor) => {
    if (!isChurchTaxFactor(fraction)) throw new RangeError('Unsupported church tax rate')
    return floorShare(base, Math.round(fraction * FULL_PERCENT), FULL_PERCENT, WHOLE_EURO)
  }
  let church: Cents
  if (churchA === churchB) church = churchOn(income, churchA)
  else {
    const own = (p: TaxClassPartnerInput<Cents>) =>
      calculateWageTaxInCents({ year, taxClass: 4, grossCent: p.annualGross, period: 'year', healthAdditionalRate: rate(p), ...(p.care ? { care: p.care } : {}) }).wageTaxCent
    const ownA = own(a)
    const ownB = own(b)
    const shareA = ownA + ownB === 0 ? asCents(0) : floorShare(income, ownA, ownA + ownB, WHOLE_EURO)
    church = asCents(churchOn(shareA, churchA) + churchOn(asCents(income - shareA), churchB))
  }
  return { incomeTax: income, solidaritySurcharge: asCents(soliCents), churchTax: church, total: asCents(income + soliCents + church) }
}

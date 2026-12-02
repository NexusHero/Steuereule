import { compareTaxClasses, isWageTaxYear, WAGE_TAX_YEARS, type ChurchTaxFactor, type TaxClassCombination } from '@steuereule/core'

export interface TaxClassesInput {
  readonly year: number
  readonly annualGrossA: number
  readonly annualGrossB: number
  readonly churchTaxRateA: ChurchTaxFactor
  readonly churchTaxRateB: ChurchTaxFactor
}

export interface TaxClassVariantFigures {
  readonly combination: TaxClassCombination
  readonly available: boolean
  readonly factor: number | null
  readonly wageTaxPerMonthAEur: number
  readonly wageTaxPerMonthBEur: number
  /** null in the Übergangsbereich (≤ 2.000 € a month), where the contributions are not modelled. */
  readonly netPerMonthAEur: number | null
  readonly netPerMonthBEur: number | null
  readonly withheldPerYearEur: number
  /** Above 0 a back payment, below 0 a refund. */
  readonly settlementEur: number
  readonly filingMandatory: boolean
}

export type TaxClassesResult =
  | { readonly ok: false; readonly error: string }
  | {
      readonly ok: true
      readonly year: number
      readonly annualTaxEur: number
      readonly factor: number | null
      readonly variants: readonly TaxClassVariantFigures[]
      readonly notes: readonly string[]
    }

/**
 * The owl's tax class comparison (#651): the same core as the app's calculator, compareTaxClasses, in the figures a
 * tool answer carries. What the owl must say comes with it, so it cannot present the timing as a saving.
 */
export function compareTaxClassesForAdvisor(input: TaxClassesInput): TaxClassesResult {
  if (!isWageTaxYear(input.year)) {
    return { ok: false, error: `Für ${input.year} gibt es keinen amtlichen Programmablaufplan des BMF im Klartext; der Steuerklassen-Vergleich rechnet nur ${WAGE_TAX_YEARS.join(' und ')}.` }
  }
  const r = compareTaxClasses({
    year: input.year,
    partnerA: { annualGross: input.annualGrossA, churchTaxRate: input.churchTaxRateA },
    partnerB: { annualGross: input.annualGrossB, churchTaxRate: input.churchTaxRateB },
  })
  return {
    ok: true,
    year: r.year,
    annualTaxEur: r.annualTax.total,
    factor: r.factor,
    variants: r.variants.map((v) => ({
      combination: v.combination,
      available: v.available,
      factor: v.partnerA.factor,
      wageTaxPerMonthAEur: v.partnerA.wageTax,
      wageTaxPerMonthBEur: v.partnerB.wageTax,
      netPerMonthAEur: v.partnerA.net,
      netPerMonthBEur: v.partnerB.net,
      withheldPerYearEur: v.withheldPerYear,
      settlementEur: v.settlement,
      filingMandatory: v.filingMandatory,
    })),
    notes: [
      'Die Steuer fürs Jahr (annualTaxEur) ist in jeder Variante gleich; die Steuerklasse verschiebt nur, wann sie gezahlt wird. Keine Ersparnis.',
      'III/V, V/III und IV/IV mit Faktor machen die Steuererklärung zur Pflicht (§ 46 Abs. 2 Nr. 3a EStG).',
      'Elterngeld, Krankengeld und Arbeitslosengeld I richten sich nach dem Netto; die Steuerklasse kann sie ändern. Nicht gerechnet: als Hinweis nennen.',
      'Angenommen: gesetzlich versichert, durchschnittlicher Zusatzbeitrag, ohne Kinder und Freibeträge.',
    ],
  }
}

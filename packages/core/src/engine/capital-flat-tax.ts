import { centsFromEuro, type Cents } from '../common/cents'
import { tariffEuros } from './estimate-money'
import type { Range } from '../common/range'
import type { GermanState } from '../common/postal-codes'
import { churchTaxRate, flatRateTaxWithChurchTax, type ChurchMembership } from '../domains/church-tax'
import { capitalFlatTax, type IncomeTaxYear } from '../math/tarif'

/** One person's capital income above the Sparer-Pauschbetrag and that person's church membership. */
export interface CapitalPart {
  readonly amountEur: number
  readonly membership: ChurchMembership | undefined
}

/**
 * § 32d Abs. 1 EStG on capital income the return taxes: 25 % for a person without a church; for a member the
 * rate falls by the church tax it carries (Satz 3–5: e / (4 + k)) and that church tax is due on it. Each part
 * follows its owner's membership. `settled` is false while a membership that matters is unknown: the plain
 * 25 % then stand for every part. The higher church rate gives the lower income tax and the higher church tax.
 */
export function flatTaxOnCapital(
  year: IncomeTaxYear,
  parts: readonly CapitalPart[],
  residence: { readonly state: GermanState | null; readonly postalCode: string | null } | undefined,
  settled: boolean,
): { readonly incomeTax: Range<Cents>; readonly churchTax: Range<Cents> } {
  let plain = 0
  const incomeTax = { from: 0, to: 0 }
  const churchTax = { from: 0, to: 0 }
  for (const { amountEur, membership } of parts) {
    if (!settled || residence === undefined || membership?.kind !== 'member') {
      plain += amountEur
      continue
    }
    const rate = churchTaxRate(residence.state, membership.church, residence.postalCode)
    // The flat rate is measured on whole euros of capital income, as the plain 25 % are.
    const wholeEur = tariffEuros(amountEur)
    const low = flatRateTaxWithChurchTax(wholeEur, rate.from)
    const high = flatRateTaxWithChurchTax(wholeEur, rate.to)
    incomeTax.from += high.incomeTax
    incomeTax.to += low.incomeTax
    churchTax.from += low.churchTax
    churchTax.to += high.churchTax
  }
  const plainTax = capitalFlatTax(tariffEuros(plain), year)
  return {
    incomeTax: { from: centsFromEuro(incomeTax.from + plainTax), to: centsFromEuro(incomeTax.to + plainTax) },
    churchTax: { from: centsFromEuro(churchTax.from), to: centsFromEuro(churchTax.to) },
  }
}

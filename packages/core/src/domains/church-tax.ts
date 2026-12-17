import { asCents, type Cents, floorRateCents, floorToUnit, centsFromEuro, euroFromCents, floorShare, WHOLE_EURO } from '../common/cents'
import { appliesFrom } from '../math/tax-parameters'
// Kirchensteuer (#450 Teil 6F, ADR-0063): rate by Bundesland, Kappung, besonderes Kirchgeld in
// glaubensverschiedener Ehe and the church tax on capital income. All amounts as ranges (ADR-015).
import type { GermanState } from '../common/postal-codes'
import type { Range } from '../common/range'
import {
  CHURCH_RULES,
  KIRCHGELD_TABLE_FROM_2025,
  KIRCHGELD_TABLE_UNTIL_2024,
  NINE_PERCENT_POSTAL_CODES_RK,
  type ChurchKind,
  type ChurchRules,
} from './church-tax.data'

export interface ChurchTaxRange {
  readonly from: number
  readonly to: number
}

export type ChurchMembership =
  | { readonly kind: 'none' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'member'; readonly church: ChurchKind | 'other' }

/**
 * ELStAM religion key → membership. `VD` = no church levying Kirchensteuer. Without a key, the plain
 * yes/no „kirchensteuerpflichtig“ decides (ADR-0052 amendment 3): it says that church tax is due, not
 * to which church, so the rate stays open. An entered key always wins.
 * @pure-helper — maps the ELStAM religion key (or the yes/no answer) to a membership; the rate comes from churchTaxRate.
 */
export function churchMembership(religion: string | null | undefined, liable?: boolean | null): ChurchMembership {
  if (religion === undefined || religion === null || religion.trim() === '') {
    if (liable === true) return { kind: 'member', church: 'other' }
    return liable === false ? { kind: 'none' } : { kind: 'unknown' }
  }
  if (religion === 'VD') return { kind: 'none' }
  if (religion === 'EV' || religion === 'RK') return { kind: 'member', church: religion }
  return { kind: 'member', church: 'other' }
}

export type ChurchTaxAmount<M extends number = number> =
  | { readonly kind: 'none' }
  | { readonly kind: 'offen'; readonly reason: 'konfession-fehlt' | 'kappung-unbekannt' | 'kirchgeld-unbekannt' }
  | {
      readonly kind: 'spanne'
      readonly due: Range<M>
      /** The church would cap the tax on application (Kappung auf Antrag), and the cap could bite. */
      readonly capOnApplication: boolean
    }

/** The lowest Kappung rate of any Land (2,75 %): below it no cap can change the amount. */
const LOWEST_CAP_SHARE = 0.0275

/**
 * 8 % in Bayern and Baden-Württemberg, 9 % elsewhere; the range 8–9 % while the Land is unknown.
 * The rate is set by the Kirchensteuergesetze of the Länder (§ 51a Abs. 6 EStG).
 */
export function churchTaxRate(state: GermanState | null, church: ChurchKind | 'other', postalCode: string | null): ChurchTaxRange {
  if (state === null) return { from: 0.08, to: 0.09 }
  if (state === 'BW' && church === 'RK' && postalCode !== null && NINE_PERCENT_POSTAL_CODES_RK.has(postalCode)) {
    return { from: 0.09, to: 0.09 }
  }
  const rate = state === 'BY' || state === 'BW' ? 0.08 : 0.09
  return { from: rate, to: rate }
}

function rulesFor(state: GermanState | null, church: ChurchKind | 'other'): ChurchRules | null {
  if (state === null || church === 'other') return null
  return CHURCH_RULES[state][church]
}

export interface ChurchTaxOnIncomeInput<M extends number = number> {
  readonly year: number
  readonly membership: ChurchMembership
  readonly state: GermanState | null
  readonly postalCode: string | null
  /** Einkommensteuer as the § 51a Abs. 2 EStG basis (after the child allowances). */
  readonly basis: Range<M>
  /** zu versteuerndes Einkommen the Kappung refers to. */
  readonly zvE: Range<M>
}

function centsRange(value: ChurchTaxRange) {
  return { from: centsFromEuro(value.from), to: centsFromEuro(value.to) }
}

function churchEuro(amount: ChurchTaxAmount<Cents>): ChurchTaxAmount {
  return amount.kind === 'spanne' ? { ...amount, due: { from: euroFromCents(amount.due.from), to: euroFromCents(amount.due.to) } } : amount
}

/** § 51a Abs. 2 EStG: income tax after child allowances. State caps and sources in church-tax.data.ts. */
export function churchTaxOnIncome(input: ChurchTaxOnIncomeInput): ChurchTaxAmount {
  return churchEuro(churchTaxOnIncomeCents({ ...input, basis: centsRange(input.basis), zvE: centsRange(input.zvE) }))
}

const annualShare = (base: Cents, rate: number) => floorToUnit(floorRateCents(asCents(Math.max(0, base)), rate), WHOLE_EURO)

/** § 51a EStG: compute tax and the cap from cents, each rounded down to whole euros. */
export function churchTaxOnIncomeCents(input: ChurchTaxOnIncomeInput<Cents>): ChurchTaxAmount<Cents> {
  if (input.membership.kind === 'none') return { kind: 'none' }
  if (input.membership.kind === 'unknown') return { kind: 'offen', reason: 'konfession-fehlt' }
  const church = input.membership.church
  const rate = churchTaxRate(input.state, church, input.postalCode)
  const uncapped = {
    from: annualShare(input.basis.from, rate.from),
    to: annualShare(input.basis.to, rate.to),
  }
  const capCouldBite = uncapped.to > annualShare(input.zvE.to, LOWEST_CAP_SHARE) || uncapped.from > annualShare(input.zvE.from, LOWEST_CAP_SHARE)
  const cap = rulesFor(input.state, church)?.cap ?? { kind: 'unknown' as const }
  switch (cap.kind) {
    case 'automatic':
      return {
        kind: 'spanne',
        due: {
          from: asCents(Math.min(uncapped.from, annualShare(input.zvE.from, cap.share.from))),
          to: asCents(Math.min(uncapped.to, annualShare(input.zvE.to, cap.share.to))),
        },
        capOnApplication: false,
      }
    case 'on-application':
      return { kind: 'spanne', due: uncapped, capOnApplication: capCouldBite }
    case 'none':
      return { kind: 'spanne', due: uncapped, capOnApplication: false }
    case 'unknown':
      return capCouldBite ? { kind: 'offen', reason: 'kappung-unbekannt' } : { kind: 'spanne', due: uncapped, capOnApplication: false }
  }
}

/**
 * Besonderes Kirchgeld from the official step table of the year (0 below the first step).
 * Levied under the Kirchensteuergesetze of the Länder (§ 51a Abs. 6 EStG); the table sources are in church-tax.data.ts.
 */
export function kirchgeldFor(year: number, jointZvE: number): number {
  const table = appliesFrom('kirchgeldTable2025', year) ? KIRCHGELD_TABLE_FROM_2025 : KIRCHGELD_TABLE_UNTIL_2024
  let amount = 0
  for (const step of table) if (jointZvE >= step.fromZvE) amount = step.annualEur
  return amount
}

type KirchgeldStatus = 'levied' | 'not-levied' | 'unknown'

function kirchgeldStatus(year: number, state: GermanState | null, church: ChurchKind | 'other'): KirchgeldStatus {
  const rules = rulesFor(state, church)
  if (rules === null) return 'unknown'
  if (rules.kirchgeld.some((rule) => rule.kind === 'not-levied')) return 'not-levied'
  return rules.kirchgeld.some((rule) => rule.kind === 'levied' && year >= rule.fromYear && year <= rule.toYear) ? 'levied' : 'unknown'
}

export interface MixedMarriageInput<M extends number = number> extends ChurchTaxOnIncomeInput<M> {
  /** The member's share of the joint income tax (ratio of the spouses' tax on their own income). */
  readonly memberShare: ChurchTaxRange
  /** Gemeinsam zu versteuerndes Einkommen after § 51a Abs. 2 EStG — the Kirchgeld basis. */
  readonly kirchgeldBase: Range<M>
}

/**
 * Glaubensverschiedene Ehe: church tax on the member's share of the joint tax (capped on the
 * member's share of the zvE), compared with the besonderes Kirchgeld — the higher amount is due.
 * Basis as § 51a Abs. 2 EStG; the besonderes Kirchgeld by the Kirchensteuergesetze of the Länder (§ 51a Abs. 6 EStG).
 */
export function churchTaxMixedMarriage(input: MixedMarriageInput): ChurchTaxAmount {
  return churchEuro(churchTaxMixedMarriageCents({
    ...input, basis: centsRange(input.basis), zvE: centsRange(input.zvE), kirchgeldBase: centsRange(input.kirchgeldBase),
  }))
}

/** § 51a EStG: the member's share and the Kirchgeld table use separate bases. */
export function churchTaxMixedMarriageCents(input: MixedMarriageInput<Cents>): ChurchTaxAmount<Cents> {
  const onShare = churchTaxOnIncomeCents({
    ...input,
    basis: { from: floorRateCents(input.basis.from, input.memberShare.from), to: floorRateCents(input.basis.to, input.memberShare.to) },
    zvE: { from: floorRateCents(input.zvE.from, input.memberShare.from), to: floorRateCents(input.zvE.to, input.memberShare.to) },
  })
  if (onShare.kind !== 'spanne' || input.membership.kind !== 'member') return onShare
  const kirchgeld = { from: centsFromEuro(kirchgeldFor(input.year, floorToUnit(input.kirchgeldBase.from, WHOLE_EURO) / WHOLE_EURO)), to: centsFromEuro(kirchgeldFor(input.year, floorToUnit(input.kirchgeldBase.to, WHOLE_EURO) / WHOLE_EURO)) }
  if (kirchgeld.to === 0) return onShare
  const status = kirchgeldStatus(input.year, input.state, input.membership.church)
  if (status === 'not-levied') return onShare
  if (status === 'unknown') return { kind: 'offen', reason: 'kirchgeld-unbekannt' }
  return {
    kind: 'spanne',
    due: { from: asCents(Math.max(onShare.due.from, kirchgeld.from)), to: asCents(Math.max(onShare.due.to, kirchgeld.to)) },
    capOnApplication: onShare.capOnApplication,
  }
}

/**
 * Abgeltungsteuer with church tax (§ 32d Abs. 1 Satz 4 EStG): ESt = (e − 4q) / (4 + k), the church
 * tax is k × ESt. The church tax is deductible this way, which lowers the 25 %.
 */
export function flatRateTaxWithChurchTax(
  capitalIncome: number,
  churchRate: number,
  creditableForeignTax = 0,
): { readonly incomeTax: number; readonly churchTax: number } {
  if (!Number.isFinite(capitalIncome) || capitalIncome <= 0) return { incomeTax: 0, churchTax: 0 }
  // In cents with the church rate in basis points: (1.029,04 − 4 × 3,28) / 4,08 is 248,99999999999997 as euro floats, 249 exactly.
  const rate = Math.round(churchRate * 10_000)
  const numerator = centsFromEuro(Math.max(0, capitalIncome - 4 * creditableForeignTax))
  const incomeTax = euroFromCents(floorShare(numerator, 10_000, 40_000 + rate, WHOLE_EURO))
  return { incomeTax, churchTax: Math.floor(incomeTax * churchRate) }
}

/** Kirchensteuer in the estimate (#450 Teil 6F, ADR-0063). */
export type EstimateChurchTax<Amount extends number = number> =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'offen'
      readonly reason: 'konfession-fehlt' | 'kappung-unbekannt' | 'kirchgeld-unbekannt' | 'einbehalt-fehlt'
    }
  | {
      readonly kind: 'spanne'
      readonly due: Range<Amount>
      /** Church tax already withheld (LStB Zeilen 6 und 7) — credited like the wage tax. */
      readonly withheld: Amount
      readonly capOnApplication: boolean
    }

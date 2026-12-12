// Facts the masks of the self-employed would otherwise ask again although the book already holds them
// (ADR-0101 §22): the car's costs for the Fahrtenbuch and the financing items of the Gewerbesteuer.
// Amounts in cents, like the book; the API turns them into euros.
import { findAccount, type AccountConceptId, type LedgerAccount } from './accounts'
import { euerYearOf, yearOf, type JournalEntry, type Ledger } from './journal'
import type { AssetRegisterRow } from './assets'

/** The entries of the year as the closing counts them: by Zufluss/Abfluss in an EÜR, by date in a Bilanz. */
function entriesOfYear(ledger: Ledger, year: number): readonly JournalEntry[] {
  return ledger.entries.filter((e) => (ledger.mode === 'euer' ? euerYearOf(e) : yearOf(e.date)) === year)
}

/** Net expense (debit less credit) of the base lines on the accounts the filter picks. */
function netExpense(ledger: Ledger, entries: readonly JournalEntry[], pick: (account: LedgerAccount, taxKey: string) => boolean): number {
  let total = 0
  for (const entry of entries) {
    for (const line of entry.lines) {
      if (line.taxPart === 'tax') continue
      const account = findAccount(ledger.chart, line.account)
      if (account === null || !pick(account, line.taxKey)) continue
      total += line.side === 'debit' ? line.amount : -line.amount
    }
  }
  return total
}

/** The accounts of a business car's own costs: the EÜR line „Kfz-Kosten“ less the private car used for business trips. */
const isCarCost = (a: LedgerAccount): boolean => a.euer === 'ausgaben_kfz' && a.concept !== 'vehicle_private_owned'

export interface CompanyCarBookFacts {
  /** All costs of the car in the year with its depreciation, as the Fahrtenbuchmethode needs them (§ 6 Abs. 1 Nr. 4 Satz 3 EStG). */
  readonly totalCostsCents: number
  /** The year's depreciation of the car; null without exactly one Personenwagen in the register. */
  readonly depreciationCents: number | null
  readonly leasingCents: number
  /** The costs with input VAT, the base of the VAT on the private use (§ 3 Abs. 9a Nr. 1 UStG). */
  readonly costsWithInputVatCents: number
  /** The acquisition date of the one Personenwagen in the register, or null. */
  readonly acquired: string | null
}

/**
 * The company car's figures from the book and the asset register (R 8.1 Abs. 9 Nr. 2 LStR: the total
 * costs are the car's own costs with its AfA). Null when the register holds more than one Personenwagen:
 * the Kfz accounts then mix the cars, and the user splits them. Entries the car page itself booked
 * (`ownEntryNumbers`, the commute moved off the costs) are left out, or the next computation would see them.
 */
export function companyCarBookFacts(input: {
  readonly ledger: Ledger
  readonly year: number
  readonly register: readonly AssetRegisterRow[]
  readonly ownEntryNumbers?: ReadonlySet<number>
}): CompanyCarBookFacts | null {
  const { ledger, year } = input
  const cars = input.register.filter((row) => findAccount(ledger.chart, row.account)?.concept === 'vehicles')
  if (cars.length > 1) return null
  const own = input.ownEntryNumbers ?? new Set<number>()
  const entries = entriesOfYear(ledger, year).filter((e) => !own.has(e.number))
  const car = cars[0] ?? null
  const running = netExpense(ledger, entries, isCarCost)
  const depreciation = car === null ? null : car.depreciation
  return {
    totalCostsCents: running + (depreciation ?? 0),
    depreciationCents: depreciation,
    leasingCents: netExpense(ledger, entries, (a) => a.concept === 'vehicle_leasing'),
    costsWithInputVatCents: netExpense(ledger, entries, (a, taxKey) => isCarCost(a) && taxKey.startsWith('vst')),
    acquired: car?.acquisitionDate ?? null,
  }
}

/** Business premises and a rented garage or parking space. */
const RENT_IMMOVABLE: readonly AccountConceptId[] = ['rent', 'garage']

export interface TradeTaxBookFacts {
  /**
   * Entgelte für Schulden (§ 8 Nr. 1 Buchst. a GewStG): the interest that reduced the profit. The part
   * § 4 Abs. 4a EStG adds back has its own account and did not reduce it, so it stays out.
   */
  readonly debtChargesCents: number
  /** Miete und Leasing beweglicher Wirtschaftsgüter (§ 8 Nr. 1 Buchst. d GewStG), the car leasing included. */
  readonly rentMovableCents: number
  /** Miete unbeweglicher Wirtschaftsgüter (§ 8 Nr. 1 Buchst. e GewStG): the rent of the business premises. */
  readonly rentImmovableCents: number
}

/**
 * The financing items of the Gewerbesteuer-Hinzurechnung (§ 8 Nr. 1 GewStG) as the book holds them on
 * their own accounts. Licences stay with the user: a software subscription on the same account is no
 * Rechteüberlassung under Buchst. f.
 */
export function tradeTaxBookFacts(ledger: Ledger, year: number): TradeTaxBookFacts {
  const entries = entriesOfYear(ledger, year)
  return {
    debtChargesCents: netExpense(ledger, entries, (a) => a.euer === 'ausgaben_schuldzinsen'),
    rentMovableCents: netExpense(ledger, entries, (a) => a.euer === 'ausgaben_miete_leasing_beweglich' || a.concept === 'vehicle_leasing'),
    rentImmovableCents: netExpense(ledger, entries, (a) => RENT_IMMOVABLE.includes(a.concept)),
  }
}

/**
 * The input VAT of an asset's purchase as the book holds it (§ 15a UStG starts from the VAT deducted on
 * the acquisition): the tax lines of the one entry that debits the asset's account with its net cost on
 * its acquisition date. Null when no entry or more than one fits: the user then types it from the invoice.
 */
export function acquisitionInputVatCents(ledger: Ledger, asset: { readonly account: string; readonly acquisitionDate: string; readonly acquisitionCost: number }): number | null {
  const vatOf = (entry: JournalEntry): number | null => {
    const at = entry.lines.findIndex((l) => l.account === asset.account && l.side === 'debit' && l.taxPart !== 'tax' && l.amount === asset.acquisitionCost && l.taxKey.startsWith('vst'))
    if (at < 0) return null
    let vat = 0
    for (const line of entry.lines.slice(at + 1)) {
      if (line.taxPart !== 'tax') break
      vat += line.side === 'debit' ? line.amount : -line.amount
    }
    return vat
  }
  const found = ledger.entries.filter((e) => e.date === asset.acquisitionDate).map(vatOf).filter((v): v is number => v !== null)
  return found.length === 1 ? found[0]! : null
}

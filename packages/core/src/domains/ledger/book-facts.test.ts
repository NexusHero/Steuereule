import { describe, expect, it } from 'vitest'
import { accountFor, type AccountConceptId, type BookingTaxKey, type ChartOfAccounts } from './accounts'
import type { AssetRegisterRow } from './assets'
import { acquisitionInputVatCents, companyCarBookFacts, tradeTaxBookFacts } from './book-facts'
import { createLedger, postEntry, type Ledger, type Side } from './journal'

type Line = readonly [AccountConceptId, Side, number, BookingTaxKey?]

function book(ledger: Ledger, date: string, doc: string, lines: readonly Line[]): Ledger {
  return postEntry(ledger, {
    date,
    documentNumber: doc,
    text: doc,
    lines: lines.map(([concept, side, amount, taxKey]) => ({ account: accountFor(ledger.chart, concept).number, side, amount, ...(taxKey === undefined ? {} : { taxKey }) })),
  }).ledger
}

function carRow(chart: ChartOfAccounts, over: Partial<AssetRegisterRow> = {}): AssetRegisterRow {
  return {
    id: 'car', label: 'Pkw', account: accountFor(chart, 'vehicles').number, acquisitionDate: '2024-03-15', acquisitionCost: 4_200_000,
    openingBookValue: 3_500_000, additions: 0, depreciation: 700_000, disposals: 0, closingBookValue: 2_800_000, ...over,
  }
}

function carYear(chart: ChartOfAccounts): Ledger {
  let l = createLedger(chart, 'euer')
  l = book(l, '2025-01-10', 'K-1', [['vehicle_tax', 'debit', 24_000], ['bank', 'credit', 24_000]])
  l = book(l, '2025-02-01', 'K-2', [['vehicle_insurance', 'debit', 90_000], ['bank', 'credit', 90_000]])
  l = book(l, '2025-03-05', 'K-3', [['vehicle_running', 'debit', 119_000, 'vst19'], ['bank', 'credit', 119_000]])
  l = book(l, '2025-04-01', 'K-4', [['vehicle_leasing', 'debit', 59_500, 'vst19'], ['bank', 'credit', 59_500]])
  l = book(l, '2025-05-01', 'K-5', [['vehicle_private_owned', 'debit', 30_000], ['bank', 'credit', 30_000]])
  l = book(l, '2025-06-01', 'Z-1', [['interest_long', 'debit', 45_000], ['bank', 'credit', 45_000]])
  l = book(l, '2025-06-02', 'Z-2', [['interest_nondeductible_4_4a', 'debit', 5_000], ['bank', 'credit', 5_000]])
  l = book(l, '2025-07-01', 'M-1', [['rent', 'debit', 119_000, 'vst19'], ['bank', 'credit', 119_000]])
  l = book(l, '2025-07-02', 'M-2', [['equipment_rental', 'debit', 23_800, 'vst19'], ['bank', 'credit', 23_800]])
  l = book(l, '2025-07-03', 'M-3', [['garage', 'debit', 6_000], ['bank', 'credit', 6_000]])
  return l
}

describe.each(['SKR03', 'SKR04'] as const)('the book facts in %s', (chart) => {
  it('sums the car’s own costs with its AfA, leaving out the private car and the VAT', () => {
    expect(companyCarBookFacts({ ledger: carYear(chart), year: 2025, register: [carRow(chart)] })).toEqual({
      // 240 tax + 900 insurance + 1.000 fuel net + 500 leasing net + 60 garage + 7.000 AfA.
      totalCostsCents: 24_000 + 90_000 + 100_000 + 50_000 + 6_000 + 700_000,
      depreciationCents: 700_000,
      leasingCents: 50_000,
      costsWithInputVatCents: 150_000,
      acquired: '2024-03-15',
    })
  })

  it('leaves out the entries the car page booked itself', () => {
    let l = carYear(chart)
    l = book(l, '2025-12-31', 'Kfz-Wege-2025', [['commute_nondeductible', 'debit', 20_000], ['vehicle_other', 'credit', 20_000]])
    const own = new Set([l.entries.at(-1)!.number])
    expect(companyCarBookFacts({ ledger: l, year: 2025, register: [carRow(chart)], ownEntryNumbers: own })!.totalCostsCents).toBe(970_000)
    expect(companyCarBookFacts({ ledger: l, year: 2025, register: [carRow(chart)] })!.totalCostsCents).toBe(950_000)
  })

  it('gives no figures when two Personenwagen share the Kfz accounts, and no AfA for a leased car', () => {
    expect(companyCarBookFacts({ ledger: carYear(chart), year: 2025, register: [carRow(chart), carRow(chart, { id: 'car2' })] })).toBeNull()
    const leased = companyCarBookFacts({ ledger: carYear(chart), year: 2025, register: [] })!
    expect(leased).toMatchObject({ depreciationCents: null, acquired: null, totalCostsCents: 270_000 })
  })

  it('takes interest, movable and immovable rents for the Hinzurechnung', () => {
    expect(tradeTaxBookFacts(carYear(chart), 2025)).toEqual({
      debtChargesCents: 45_000,
      rentMovableCents: 20_000 + 50_000,
      rentImmovableCents: 100_000 + 6_000,
    })
  })

  it('counts only the year asked for', () => {
    expect(tradeTaxBookFacts(carYear(chart), 2024)).toEqual({ debtChargesCents: 0, rentMovableCents: 0, rentImmovableCents: 0 })
  })
})

describe('the input VAT of an asset’s purchase', () => {
  const asset = (chart: ChartOfAccounts) => ({ account: accountFor(chart, 'vehicles').number, acquisitionDate: '2025-03-15', acquisitionCost: 4_000_000 })

  it.each(['SKR03', 'SKR04'] as const)('is read off the one entry that bought it (%s)', (chart) => {
    const l = book(createLedger(chart, 'euer'), '2025-03-15', 'ER-Pkw', [['vehicles', 'debit', 4_760_000, 'vst19'], ['bank', 'credit', 4_760_000]])
    expect(acquisitionInputVatCents(l, asset(chart))).toBe(760_000)
  })

  it('is null without a fitting entry or with two', () => {
    const chart = 'SKR03'
    const none = book(createLedger(chart, 'euer'), '2025-03-16', 'ER-Pkw', [['vehicles', 'debit', 4_760_000, 'vst19'], ['bank', 'credit', 4_760_000]])
    expect(acquisitionInputVatCents(none, asset(chart))).toBeNull()
    let two = book(createLedger(chart, 'euer'), '2025-03-15', 'ER-1', [['vehicles', 'debit', 4_760_000, 'vst19'], ['bank', 'credit', 4_760_000]])
    two = book(two, '2025-03-15', 'ER-2', [['vehicles', 'debit', 4_760_000, 'vst19'], ['bank', 'credit', 4_760_000]])
    expect(acquisitionInputVatCents(two, asset(chart))).toBeNull()
  })
})

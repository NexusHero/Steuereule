import { centsFromEuro } from '@steuereule/core'
// The profit the taxes start from, for a Bilanz book (§ 4 Abs. 5, 5b EStG): the GuV holds the expenses
// the tax does not accept, so they are added back, by the rules the EÜR applies to the same accounts.
import { createLedger, postEntry, type BookkeepingMode, type EntryDraft, type Ledger } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { balanceSheetProfitOf, profitInCents } from '../src/business/business-helpers.js'

const BANK = '1800'

function book(mode: BookkeepingMode, drafts: readonly EntryDraft[]): Ledger {
  return drafts.reduce((ledger, draft) => postEntry(ledger, draft).ledger, createLedger('SKR04', mode))
}

const income = (cents: number): EntryDraft => ({ date: '2025-03-01', documentNumber: 'AR-1', text: 'Erlös', lines: [{ account: BANK, side: 'debit', amount: cents }, { account: '4100', side: 'credit', amount: cents }] })
const expense = (account: string, cents: number, documentNumber: string): EntryDraft => ({ date: '2025-06-01', documentNumber, text: 'Aufwand', lines: [{ account, side: 'debit', amount: cents }, { account: BANK, side: 'credit', amount: cents }] })

// Revenue 100.000 €; rent 12.000 € (deductible); Gewerbesteuer 5.000 €; a late-filing penalty 300 €;
// a gift above the limit 200 €; Bewirtung 1.000 €, of which 70 % count.
const drafts = [
  income(10_000_000),
  expense('6310', 1_200_000, 'ER-1'),
  expense('7610', 500_000, 'ER-2'),
  expense('6437', 30_000, 'ER-3'),
  expense('6620', 20_000, 'ER-4'),
  expense('6640', 100_000, 'ER-5'),
]

describe('taxable profit of a Bilanz book', () => {
  it('adds back Gewerbesteuer, penalties, gifts above the limit and 30 % of the Bewirtung', () => {
    const ledger = book('bilanz', drafts)
    // GuV: 100.000 − 12.000 − 5.000 − 300 − 200 − 1.000 = 81.500 €.
    expect(balanceSheetProfitOf(ledger, 2025)).toBe(centsFromEuro(81_500))
    // Tax: 81.500 + 5.000 + 300 + 200 + 30 % × 1.000 = 87.300 €.
    expect(profitInCents(ledger, 2025)).toBe(centsFromEuro(87_300))
  })

  it('agrees with the EÜR of the same bookings', () => {
    expect(profitInCents(book('euer', drafts), 2025)).toBe(profitInCents(book('bilanz', drafts), 2025))
  })

  it('leaves a book without such expenses at its GuV profit', () => {
    const ledger = book('bilanz', drafts.slice(0, 2))
    expect(profitInCents(ledger, 2025)).toBe(centsFromEuro(88_000))
    expect(profitInCents(ledger, 2025)).toBe(balanceSheetProfitOf(ledger, 2025))
  })
})

// Property-based tests (fast-check) for the journal (ADR-0101 §11): rules that must hold for every booking, where
// journal.test.ts pins single values. Double entry (debit = credit), Storno nets to zero, posting order does not
// change a balance, an entry counts in exactly one reporting year, and the VAT split gross = net + tax at the rates
// of § 12 UStG. Expected values are computed in this file with plain integer arithmetic, never by calling the code
// under test. A fixed seed keeps a CI run reproducible; a failure prints the shrunk counterexample.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { accountFor, type AccountConceptId, type ChartOfAccounts } from './accounts'
import { checkNumbering, lockPeriod } from './gobd'
import {
  accountTotals,
  createLedger,
  euerYearOf,
  isBalanced,
  isBookingDate,
  LedgerError,
  postEntry,
  reportingYearOf,
  reverseEntry,
  validateDraft,
  yearOf,
  type BookkeepingMode,
  type EntryDraft,
  type JournalEntry,
  type Ledger,
} from './journal'

const SETTINGS = { seed: 20261201, numRuns: 500 } as const

const n = (chart: ChartOfAccounts, concept: AccountConceptId): string => accountFor(chart, concept).number

// ---------------------------------------------------------------------------------------------------
// Independent reference arithmetic

/**
 * The integer nearest to `num / den` for non-negative `num` and positive `den`, a tie rounded up (commercial rounding
 * to the cent; the UStG itself prescribes no rounding rule, the journal documents half away from zero).
 */
function roundDiv(num: number, den: number): number {
  const q = Math.floor(num / den)
  const r = num - q * den
  return 2 * r >= den ? q + 1 : q
}

/** § 10 Abs. 1 S. 2 UStG: the Entgelt is the gross minus the VAT in it, so tax = gross · rate / (100 + rate). */
const expectedTaxFromGross = (gross: number, rate: number): number => roundDiv(gross * rate, 100 + rate)
const expectedTaxOnNet = (net: number, rate: number): number => roundDiv(net * rate, 100)

// ---------------------------------------------------------------------------------------------------
// Generators

const chart = fc.constantFrom<ChartOfAccounts>('SKR03', 'SKR04')
const mode = fc.constantFrom<BookkeepingMode>('euer', 'bilanz')
/** Up to 10 Mio. € in cents; the product with a rate of 19 stays far below 2^53. */
const cents = fc.integer({ min: 1, max: 1_000_000_000 })
const isoDate = fc
  .date({ min: new Date(Date.UTC(2018, 0, 1)), max: new Date(Date.UTC(2030, 11, 31)), noInvalidDate: true })
  .map((d) => d.toISOString().slice(0, 10))

type Kind = 'plain' | 'sale19' | 'sale7' | 'sale19net' | 'purchase19' | 'purchase7' | 'rc13b19' | 'igErwerb7'
const kind = fc.constantFrom<Kind>('plain', 'sale19', 'sale7', 'sale19net', 'purchase19', 'purchase7', 'rc13b19', 'igErwerb7')

/** A draft that balances by construction: the counter line carries what the tax key turns the amount into. */
function buildDraft(c: ChartOfAccounts, k: Kind, amount: number, date: string, doc: string): EntryDraft {
  const bank = n(c, 'bank')
  const expense = n(c, 'other_operating_expenses')
  const base = { date, documentNumber: doc, text: `Synthetic ${k}` }
  switch (k) {
    case 'plain':
      return { ...base, lines: [{ account: expense, side: 'debit', amount }, { account: bank, side: 'credit', amount }] }
    case 'sale19':
      return { ...base, lines: [{ account: bank, side: 'debit', amount }, { account: n(c, 'revenue_19'), side: 'credit', amount, taxKey: 'ust19' }] }
    case 'sale7':
      return { ...base, lines: [{ account: bank, side: 'debit', amount }, { account: n(c, 'revenue_7'), side: 'credit', amount, taxKey: 'ust7' }] }
    case 'sale19net':
      return {
        ...base,
        lines: [
          { account: bank, side: 'debit', amount: amount + expectedTaxOnNet(amount, 19) },
          { account: n(c, 'revenue_19'), side: 'credit', amount, taxKey: 'ust19', amountIs: 'net' },
        ],
      }
    case 'purchase19':
      return { ...base, lines: [{ account: expense, side: 'debit', amount, taxKey: 'vst19' }, { account: bank, side: 'credit', amount }] }
    case 'purchase7':
      return { ...base, lines: [{ account: expense, side: 'debit', amount, taxKey: 'vst7' }, { account: bank, side: 'credit', amount }] }
    case 'rc13b19':
      return { ...base, lines: [{ account: n(c, 'services_eu_13b_19'), side: 'debit', amount, taxKey: 'rc13b19' }, { account: bank, side: 'credit', amount }] }
    case 'igErwerb7':
      return { ...base, lines: [{ account: n(c, 'goods_ig_7'), side: 'debit', amount, taxKey: 'igErwerb7' }, { account: bank, side: 'credit', amount }] }
  }
}

const booking = fc.record({ kind, amount: cents, date: isoDate })
const bookings = fc.array(booking, { minLength: 1, maxLength: 25 })

function postAll(c: ChartOfAccounts, m: BookkeepingMode, items: readonly { kind: Kind; amount: number; date: string }[]): Ledger {
  let ledger = createLedger(c, m)
  items.forEach((b, i) => {
    ledger = postEntry(ledger, buildDraft(c, b.kind, b.amount, b.date, `B-${i}`)).ledger
  })
  return ledger
}

/** Debit minus credit per account, accounts with a zero balance left out, as a plain sorted object. */
function balances(entries: readonly JournalEntry[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [account, t] of [...accountTotals(entries).entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (t.debit !== t.credit) out[account] = t.debit - t.credit
  }
  return out
}

const sideSum = (entry: JournalEntry, side: 'debit' | 'credit'): number =>
  entry.lines.filter((l) => l.side === side).reduce((s, l) => s + l.amount, 0)

// ---------------------------------------------------------------------------------------------------

describe('journal — double entry', () => {
  it('every posted entry has debit = credit and only positive whole-cent lines', () => {
    fc.assert(
      fc.property(chart, mode, bookings, (c, m, items) => {
        const ledger = postAll(c, m, items)
        for (const entry of ledger.entries) {
          expect(sideSum(entry, 'debit')).toBe(sideSum(entry, 'credit'))
          expect(isBalanced(entry)).toBe(true)
          for (const line of entry.lines) {
            expect(Number.isSafeInteger(line.amount)).toBe(true)
            expect(line.amount).toBeGreaterThanOrEqual(0)
          }
        }
      }),
      SETTINGS,
    )
  })

  it('a draft whose sides differ by any cent amount is rejected as unbalanced and posts nothing', () => {
    fc.assert(
      fc.property(chart, cents, fc.integer({ min: 1, max: 1_000_000 }), (c, amount, diff) => {
        const ledger = createLedger(c, 'bilanz')
        const draft: EntryDraft = {
          date: '2025-06-30',
          documentNumber: 'U-1',
          text: 'Synthetic',
          lines: [
            { account: n(c, 'other_operating_expenses'), side: 'debit', amount: amount + diff },
            { account: n(c, 'bank'), side: 'credit', amount },
          ],
        }
        expect(validateDraft(ledger, draft).map((e) => e.code)).toEqual(['unbalanced'])
        expect(() => postEntry(ledger, draft)).toThrow(LedgerError)
        expect(ledger.entries).toHaveLength(0)
      }),
      SETTINGS,
    )
  })

  it('numbers run 1, 2, 3 … without a gap after any mix of postings and Stornos (GoBD Rz. 94)', () => {
    fc.assert(
      fc.property(chart, bookings, fc.array(fc.nat(), { maxLength: 10 }), (c, items, picks) => {
        let ledger = postAll(c, 'bilanz', items)
        const originals = ledger.entries.length
        const reversed = new Set<number>()
        for (const p of picks) {
          const target = (p % originals) + 1
          if (reversed.has(target)) continue
          reversed.add(target)
          ledger = reverseEntry(ledger, target, { date: '2031-01-15', documentNumber: `ST-${target}` }).ledger
        }
        expect(ledger.entries.map((e) => e.number)).toEqual(ledger.entries.map((_, i) => i + 1))
        expect(checkNumbering(ledger.entries)).toEqual({ missing: [], duplicates: [] })
      }),
      SETTINGS,
    )
  })
})

describe('journal — Storno (GoBD Rz. 58 ff.)', () => {
  it('an original and its Storno net to zero on every account, and the original stays unchanged', () => {
    fc.assert(
      fc.property(chart, mode, bookings, fc.nat(), (c, m, items, pick) => {
        const ledger = postAll(c, m, items)
        const target = (pick % ledger.entries.length) + 1
        const originalLines = structuredClone(ledger.entries[target - 1]!.lines)
        const { ledger: after, entry: storno } = reverseEntry(ledger, target, { date: '2031-01-15', documentNumber: 'ST-1' })
        expect(storno.reversalOf).toBe(target)
        expect(balances([after.entries[target - 1]!, storno])).toEqual({})
        expect(after.entries[target - 1]!.lines).toEqual(originalLines)
        expect(isBalanced(storno)).toBe(true)
      }),
      SETTINGS,
    )
  })

  it('reversing every entry brings every account back to zero', () => {
    fc.assert(
      fc.property(chart, mode, bookings, (c, m, items) => {
        let ledger = postAll(c, m, items)
        const count = ledger.entries.length
        for (let i = 1; i <= count; i++) ledger = reverseEntry(ledger, i, { date: '2031-01-15', documentNumber: `ST-${i}` }).ledger
        expect(balances(ledger.entries)).toEqual({})
      }),
      SETTINGS,
    )
  })

  it('a Storno never lands inside a festgeschriebenen period, whatever the dates', () => {
    fc.assert(
      fc.property(chart, isoDate, isoDate, (c, lockDate, stornoDate) => {
        let ledger = postEntry(createLedger(c, 'bilanz'), buildDraft(c, 'sale19', 11_900, '2017-06-01', 'RE-1')).ledger
        ledger = lockPeriod(ledger, lockDate)
        const attempt = (): unknown => reverseEntry(ledger, 1, { date: stornoDate, documentNumber: 'ST-1' })
        if (stornoDate <= lockDate) expect(attempt).toThrow(expect.objectContaining({ code: 'period_locked' }))
        else expect(attempt).not.toThrow()
      }),
      SETTINGS,
    )
  })
})

describe('journal — posting order', () => {
  it('the balance of every account does not depend on the order the entries were posted in', () => {
    fc.assert(
      fc.property(
        chart,
        mode,
        bookings.chain((items) => fc.shuffledSubarray(items, { minLength: items.length, maxLength: items.length }).map((shuffled) => [items, shuffled] as const)),
        (c, m, [items, shuffled]) => {
          expect(balances(postAll(c, m, shuffled).entries)).toEqual(balances(postAll(c, m, items).entries))
        },
      ),
      SETTINGS,
    )
  })
})

describe('journal — reporting year', () => {
  const regularPayment = fc.record({ dueDate: isoDate, periodYear: fc.integer({ min: 2017, max: 2031 }) })

  it('in a Bilanz book an entry counts in the year of its date', () => {
    fc.assert(
      fc.property(chart, bookings, (c, items) => {
        const ledger = postAll(c, 'bilanz', items)
        for (const entry of ledger.entries) expect(reportingYearOf(ledger, entry)).toBe(Number(entry.date.slice(0, 4)))
      }),
      SETTINGS,
    )
  })

  it('in an EÜR book the year is the payment year or, only inside the 22.12.–10.1. window, an adjacent year (§ 11 EStG, H 11 EStH)', () => {
    fc.assert(
      fc.property(chart, isoDate, fc.option(regularPayment, { nil: undefined }), (c, date, payment) => {
        const draft = { ...buildDraft(c, 'plain', 1_000, date, 'RP-1'), ...(payment ? { regularPayment: payment } : {}) }
        const ledger = createLedger(c, 'euer')
        const { entry } = postEntry(ledger, draft)
        const year = reportingYearOf(ledger, entry)
        const dateYear = Number(date.slice(0, 4))
        expect(Math.abs(year - dateYear)).toBeLessThanOrEqual(1)
        if (year !== dateYear) {
          const inWindow = (d: string): boolean => (d.slice(5, 7) === '12' && Number(d.slice(8, 10)) >= 22) || (d.slice(5, 7) === '01' && Number(d.slice(8, 10)) <= 10)
          expect(payment).toBeDefined()
          expect(inWindow(date)).toBe(true)
          expect(inWindow(payment!.dueDate)).toBe(true)
          expect(year).toBe(payment!.periodYear)
        }
      }),
      SETTINGS,
    )
  })

  it('splitting the book by reporting year partitions it: every entry in exactly one year, the per-year balances add up to the whole', () => {
    fc.assert(
      fc.property(chart, mode, bookings, fc.array(fc.option(regularPayment, { nil: undefined }), { maxLength: 25 }), (c, m, items, payments) => {
        let ledger = createLedger(c, m)
        items.forEach((b, i) => {
          const p = payments[i]
          ledger = postEntry(ledger, { ...buildDraft(c, b.kind, b.amount, b.date, `B-${i}`), ...(p ? { regularPayment: p } : {}) }).ledger
        })
        const years = new Set(ledger.entries.map((e) => reportingYearOf(ledger, e)))
        for (const entry of ledger.entries) {
          expect([...years].filter((y) => reportingYearOf(ledger, entry) === y)).toHaveLength(1)
        }
        const sumOfYears: Record<string, number> = {}
        for (const y of years) {
          for (const [account, balance] of Object.entries(balances(ledger.entries.filter((e) => reportingYearOf(ledger, e) === y)))) {
            sumOfYears[account] = (sumOfYears[account] ?? 0) + balance
          }
        }
        const nonZero = Object.fromEntries(Object.entries(sumOfYears).filter(([, v]) => v !== 0))
        expect(nonZero).toEqual(balances(ledger.entries))
      }),
      SETTINGS,
    )
  })

  it('isBookingDate accepts exactly the real calendar days', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1900, max: 2100 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 }), (y, mo, d) => {
        const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
        const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]!
        const text = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        expect(isBookingDate(text)).toBe(d <= daysInMonth)
        if (d <= daysInMonth) expect(yearOf(text)).toBe(y)
      }),
      SETTINGS,
    )
  })
})

describe('journal — VAT split at the rates of § 12 UStG', () => {
  const rate = fc.constantFrom(
    { rate: 19, sale: 'sale19', purchase: 'purchase19' } as const, // § 12 Abs. 1 UStG
    { rate: 7, sale: 'sale7', purchase: 'purchase7' } as const, // § 12 Abs. 2 UStG
  )

  it('a gross amount splits into net + tax = gross, the tax the cent nearest to gross · rate / (100 + rate)', () => {
    fc.assert(
      fc.property(chart, rate, cents, fc.boolean(), (c, r, gross, sale) => {
        const { entry } = postEntry(createLedger(c, 'bilanz'), buildDraft(c, sale ? r.sale : r.purchase, gross, '2025-05-05', 'V-1'))
        const base = entry.lines.find((l) => l.taxPart === 'base')!
        const tax = entry.lines.find((l) => l.taxPart === 'tax')!
        expect(base.amount + tax.amount).toBe(gross)
        expect(tax.amount).toBe(expectedTaxFromGross(gross, r.rate))
        // Same side as the base line; the VAT account of the right rate and direction.
        expect(tax.side).toBe(base.side)
        expect(tax.account).toBe(n(c, sale ? (r.rate === 19 ? 'vat_19' : 'vat_7') : r.rate === 19 ? 'input_vat_19' : 'input_vat_7'))
        // The rounding is at most half a cent away from the exact tax.
        expect(Math.abs(tax.amount * (100 + r.rate) - gross * r.rate) * 2).toBeLessThanOrEqual(100 + r.rate)
      }),
      SETTINGS,
    )
  })

  it('a net amount gets tax = the cent nearest to net · 19 / 100 on top', () => {
    fc.assert(
      fc.property(chart, cents, (c, net) => {
        const { entry } = postEntry(createLedger(c, 'bilanz'), buildDraft(c, 'sale19net', net, '2025-05-05', 'V-1'))
        expect(entry.lines.find((l) => l.taxPart === 'base')!.amount).toBe(net)
        expect(entry.lines.find((l) => l.taxPart === 'tax')!.amount).toBe(expectedTaxOnNet(net, 19))
      }),
      SETTINGS,
    )
  })

  it('reverse charge books the same tax as input and output VAT, so the VAT accounts net to zero (§ 13b, § 15 Abs. 1 S. 1 Nr. 4 UStG)', () => {
    fc.assert(
      fc.property(chart, cents, fc.constantFrom('rc13b19', 'igErwerb7') as fc.Arbitrary<'rc13b19' | 'igErwerb7'>, (c, net, k) => {
        const { entry } = postEntry(createLedger(c, 'bilanz'), buildDraft(c, k, net, '2025-05-05', 'V-1'))
        const taxLines = entry.lines.filter((l) => l.taxPart === 'tax')
        const r = k === 'rc13b19' ? 19 : 7
        expect(taxLines.map((l) => [l.side, l.amount])).toEqual([['debit', expectedTaxOnNet(net, r)], ['credit', expectedTaxOnNet(net, r)]])
        expect(entry.lines.find((l) => l.taxPart === 'base')!.amount).toBe(net)
      }),
      SETTINGS,
    )
  })
})

// ---------------------------------------------------------------------------------------------------
// Literal examples. No official worked example with these figures could be read for this file (GoBD BMF-Schreiben
// of 28.11.2019 has no numeric booking examples; the UStAE examples are not about the gross split), so the values
// below are hand calculations, each step with its norm. No official value was used.

describe('journal — hand-calculated examples', () => {
  it('7 % on a gross 1.000,00 €: tax 65,42 €, net 934,58 €', () => {
    // § 12 Abs. 2 UStG: rate 7 %. § 10 Abs. 1 S. 2 UStG: Entgelt = gross minus VAT, so VAT = gross · 7 / 107.
    // 100 000 ct · 7 = 700 000; 700 000 / 107 = 6 542,05… ct → nearest cent 6 542 ct = 65,42 €.
    // Net: 100 000 − 6 542 = 93 458 ct = 934,58 €.
    const { entry } = postEntry(createLedger('SKR03', 'euer'), buildDraft('SKR03', 'sale7', 100_000, '2025-04-01', 'RE-7'))
    expect(entry.lines.map((l) => [l.account, l.side, l.amount])).toEqual([
      ['1200', 'debit', 100_000],
      ['8300', 'credit', 93_458],
      ['1771', 'credit', 6_542],
    ])
  })

  it('19 % on a gross 50,00 € purchase: input VAT 7,98 €, net 42,02 €', () => {
    // § 12 Abs. 1 UStG: rate 19 %. VAT = gross · 19 / 119 (§ 10 Abs. 1 S. 2 UStG).
    // 5 000 ct · 19 = 95 000; 95 000 / 119 = 798,31… ct → 798 ct = 7,98 €. Net: 5 000 − 798 = 4 202 ct = 42,02 €.
    // Deductible as Vorsteuer by § 15 Abs. 1 S. 1 Nr. 1 UStG; SKR04 books it on 1406.
    const { entry } = postEntry(createLedger('SKR04', 'bilanz'), buildDraft('SKR04', 'purchase19', 5_000, '2025-04-01', 'ER-1'))
    expect(entry.lines.map((l) => [l.account, l.side, l.amount])).toEqual([
      ['6300', 'debit', 4_202],
      ['1406', 'debit', 798],
      ['1800', 'credit', 5_000],
    ])
  })

  it('a net 0,50 € at 19 %: the half cent rounds up to 0,10 €', () => {
    // § 12 Abs. 1 UStG: 50 ct · 19 / 100 = 9,5 ct. The UStG sets no rounding rule; the journal rounds half away from
    // zero (commercial rounding), so 9,5 ct → 10 ct. Gross: 50 + 10 = 60 ct.
    const { entry } = postEntry(createLedger('SKR03', 'bilanz'), buildDraft('SKR03', 'sale19net', 50, '2025-04-01', 'RE-2'))
    expect(entry.lines.map((l) => l.amount)).toEqual([60, 50, 10])
  })

  it('a Storno of a 119,00 € sale mirrors all three lines and leaves every account at zero', () => {
    // Sale: bank debit 119,00; revenue credit 100,00 (119 · 100 / 119); output VAT credit 19,00 (119 · 19 / 119).
    // GoBD Rz. 58 ff.: a correction is a new entry; it swaps debit and credit line by line:
    // bank credit 119,00; revenue debit 100,00; VAT debit 19,00. Per account: 119 − 119 = 0, 100 − 100 = 0, 19 − 19 = 0.
    let ledger = postEntry(createLedger('SKR03', 'bilanz'), buildDraft('SKR03', 'sale19', 11_900, '2025-04-01', 'RE-3')).ledger
    const { entry: storno, ledger: after } = reverseEntry(ledger, 1, { date: '2025-04-02', documentNumber: 'ST-3' })
    ledger = after
    expect(storno.lines.map((l) => [l.account, l.side, l.amount])).toEqual([
      ['1200', 'credit', 11_900],
      ['8400', 'debit', 10_000],
      ['1776', 'debit', 1_900],
    ])
    expect(balances(ledger.entries)).toEqual({})
  })

  it('a December VAT prepayment paid 5.1. and due 10.1. counts in the old year of the EÜR', () => {
    // § 11 Abs. 2 S. 2 i. V. m. Abs. 1 S. 2 EStG: a regular payment within "kurze Zeit" (H 11 EStH: 10 days) around
    // the turn of the year counts in the year it belongs to. Paid 05.01.2026 and due 10.01.2026 (both ≤ 10.1.),
    // belonging to 2025 → year 2025. Paid on 11.01.2026 instead: outside the window → year 2026.
    const entry = (date: string): JournalEntry => ({
      number: 1, date, documentNumber: 'UVA-12', receiptRef: null, text: '', lines: [], regularPayment: { dueDate: '2026-01-10', periodYear: 2025 }, reversalOf: null,
    })
    expect(euerYearOf(entry('2026-01-05'))).toBe(2025)
    expect(euerYearOf(entry('2026-01-11'))).toBe(2026)
  })
})

// The integrity check before a change of the book (GoBD), remembered per book: what was verified once is
// compared byte for byte on the next change instead of hashed again. The outcome must be the one of the full
// check in every case: any stored record that differs from its verified copy sends the book through the full
// check, which names the damage.
import { appendLogRecord, createLedger, postEntry, type JournalEntry, type Ledger, type LogRecord } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { bookIntegrity } from '../src/business/business-ledger.js'
import { VerifiedBooks } from '../src/business/verified-books.js'

function bookOf(count: number): { ledger: Ledger; log: readonly LogRecord[] } {
  let ledger = createLedger('SKR04', 'bilanz')
  let log: readonly LogRecord[] = []
  for (let i = 0; i < count; i++) {
    const posted = postEntry(ledger, { date: '2025-03-01', documentNumber: `AR-${i + 1}`, text: `Erlös ${i + 1}`, lines: [{ account: '1800', side: 'debit', amount: 11_900 }, { account: '4400', side: 'credit', amount: 11_900, taxKey: 'ust19' }] })
    ledger = posted.ledger
    log = appendLogRecord(log, 'entry', posted.entry, `2026-01-15T08:00:${String(i % 60).padStart(2, '0')}.000Z`)
  }
  return { ledger, log }
}

/** A fresh copy, as every load from the database gives one. */
const loaded = <T>(value: T): T => structuredClone(value)
const withEntry = (ledger: Ledger, number: number, change: (entry: JournalEntry) => JournalEntry): Ledger => ({ ...ledger, entries: ledger.entries.map((e) => (e.number === number ? change(e) : e)) })

describe('remembered integrity check of a book', () => {
  it('gives the result of the full check, first and every later time', () => {
    const verified = new VerifiedBooks()
    const { ledger, log } = bookOf(5)
    const full = bookIntegrity(ledger, log)
    expect(full.ok).toBe(true)
    expect(verified.check('b1', loaded(ledger), loaded(log))).toEqual(full)
    expect(verified.check('b1', loaded(ledger), loaded(log))).toEqual(full)
  })

  it('hashes only the records that are new since the last check', () => {
    const verified = new VerifiedBooks()
    const five = bookOf(5)
    verified.check('b1', loaded(five.ledger), loaded(five.log))
    expect(verified.lastCheck).toEqual({ kind: 'full', verifiedRecords: 5 })
    const seven = bookOf(7)
    expect(verified.check('b1', loaded(seven.ledger), loaded(seven.log))).toEqual(bookIntegrity(seven.ledger, seven.log))
    expect(verified.lastCheck).toEqual({ kind: 'incremental', verifiedRecords: 2 })
  })

  it('refuses a book whose earlier entry was changed after it was verified', () => {
    const verified = new VerifiedBooks()
    const { ledger, log } = bookOf(6)
    verified.check('b1', loaded(ledger), loaded(log))
    const tampered = withEntry(ledger, 2, (e) => ({ ...e, text: 'nachträglich geändert' }))
    const result = verified.check('b1', loaded(tampered), loaded(log))
    expect(result).toEqual(bookIntegrity(tampered, log))
    expect(result).toMatchObject({ ok: false, entries: [2] })
    expect(verified.lastCheck.kind).toBe('full')
  })

  it('refuses a book whose earlier log record was changed, with its hash left as it was', () => {
    const verified = new VerifiedBooks()
    const { ledger, log } = bookOf(6)
    verified.check('b1', loaded(ledger), loaded(log))
    const tampered = log.map((r) => (r.seq === 3 ? { ...r, payload: { ...(r.payload as JournalEntry), text: 'anders' } } : r))
    const result = verified.check('b1', loaded(ledger), loaded(tampered))
    expect(result).toEqual(bookIntegrity(ledger, tampered))
    expect(result).toMatchObject({ ok: false, firstBadSeq: 3 })
  })

  it('refuses a new record that does not continue the verified chain', () => {
    const verified = new VerifiedBooks()
    const five = bookOf(5)
    verified.check('b1', loaded(five.ledger), loaded(five.log))
    const seven = bookOf(7)
    const broken = seven.log.map((r) => (r.seq === 6 ? { ...r, prevHash: 'f'.repeat(64) } : r))
    const result = verified.check('b1', loaded(seven.ledger), loaded(broken))
    expect(result).toEqual(bookIntegrity(seven.ledger, broken))
    expect(result).toMatchObject({ ok: false, firstBadSeq: 6 })
  })

  it('refuses a new entry that differs from its log record, and a missing or removed entry', () => {
    const verified = new VerifiedBooks()
    const five = bookOf(5)
    verified.check('b1', loaded(five.ledger), loaded(five.log))
    const seven = bookOf(7)
    const changedNew = withEntry(seven.ledger, 7, (e) => ({ ...e, text: 'anders' }))
    expect(verified.check('b1', loaded(changedNew), loaded(seven.log))).toEqual(bookIntegrity(changedNew, seven.log))
    expect(verified.check('b1', loaded(changedNew), loaded(seven.log))).toMatchObject({ ok: false, entries: [7] })
    const removed: Ledger = { ...five.ledger, entries: five.ledger.entries.filter((e) => e.number !== 3) }
    expect(verified.check('b1', loaded(removed), loaded(five.log))).toEqual(bookIntegrity(removed, five.log))
    expect(verified.check('b1', loaded(removed), loaded(five.log)).ok).toBe(false)
  })

  it('remembers nothing of a book that failed, and keeps the books apart', () => {
    const verified = new VerifiedBooks()
    const { ledger, log } = bookOf(4)
    const tampered = withEntry(ledger, 1, (e) => ({ ...e, text: 'anders' }))
    expect(verified.check('b1', loaded(tampered), loaded(log)).ok).toBe(false)
    expect(verified.check('b1', loaded(tampered), loaded(log)).ok).toBe(false)
    expect(verified.lastCheck.kind).toBe('full')
    expect(verified.check('b2', loaded(ledger), loaded(log)).ok).toBe(true)
    expect(verified.lastCheck).toEqual({ kind: 'full', verifiedRecords: 4 })
  })

  it('forgets the book used longest ago beyond its capacity and then checks it in full again', () => {
    const verified = new VerifiedBooks(2)
    const { ledger, log } = bookOf(3)
    for (const id of ['b1', 'b2', 'b3']) verified.check(id, loaded(ledger), loaded(log))
    verified.check('b1', loaded(ledger), loaded(log))
    expect(verified.lastCheck).toEqual({ kind: 'full', verifiedRecords: 3 })
    verified.check('b3', loaded(ledger), loaded(log))
    expect(verified.lastCheck).toEqual({ kind: 'incremental', verifiedRecords: 0 })
  })
})

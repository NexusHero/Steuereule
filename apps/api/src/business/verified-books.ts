import { checkNumbering, entriesDifferingFromLog, verifyLogFrom, type Ledger, type LogRecord } from '@steuereule/core'
import { bookIntegrity, type BookIntegrity } from './business-ledger.js'

/** The stored form of the records of one book as they were when the book last passed the full check. */
interface VerifiedBook {
  /** Each log record, in order. */
  readonly log: readonly string[]
  /** Each journal entry by its number. */
  readonly entries: ReadonlyMap<number, string>
}

/**
 * The integrity check before every change of a book (GoBD, ADR-0101 §11), without hashing the whole chain
 * again for each posting.
 *
 * `bookIntegrity` is a function of the stored records alone. This class keeps, per book, the records that
 * passed it, and on the next check compares every stored record with its kept copy, byte for byte. Records
 * that are identical need no second verification; only the records added since are hashed and linked on.
 * Any difference — a changed, missing, reordered or removed record — sends the book through the full check,
 * which names the damage. So the result is always the one `bookIntegrity` gives; nothing is trusted that was
 * not verified in this process or compared with what was.
 *
 * The copies live in memory only and are bounded by `capacity` books; a book not kept is checked in full.
 */
export class VerifiedBooks {
  private readonly books = new Map<string, VerifiedBook>()
  /** How the last check ran, and how many log records it hashed. */
  lastCheck: { readonly kind: 'full' | 'incremental'; readonly verifiedRecords: number } = { kind: 'full', verifiedRecords: 0 }

  constructor(private readonly capacity = 64) {}

  check(bookId: string, ledger: Ledger, log: readonly LogRecord[]): BookIntegrity {
    const logNow = log.map((record) => JSON.stringify(record))
    const entriesNow = new Map(ledger.entries.map((entry) => [entry.number, JSON.stringify(entry)]))
    const known = this.books.get(bookId)
    const result = known !== undefined && unchanged(known, logNow, entriesNow) ? this.checkAdded(known, ledger, log) : null
    const integrity = result ?? this.checkInFull(ledger, log)
    this.books.delete(bookId)
    if (integrity.ok) {
      this.books.set(bookId, { log: logNow, entries: entriesNow })
      if (this.books.size > this.capacity) this.books.delete(this.books.keys().next().value!)
    }
    return integrity
  }

  private checkInFull(ledger: Ledger, log: readonly LogRecord[]): BookIntegrity {
    this.lastCheck = { kind: 'full', verifiedRecords: log.length }
    return bookIntegrity(ledger, log)
  }

  /** The verified records are all still there and as they were: only what was added needs the check. Null: check in full. */
  private checkAdded(known: VerifiedBook, ledger: Ledger, log: readonly LogRecord[]): BookIntegrity | null {
    const chain = verifyLogFrom(log, known.log.length)
    const addedEntries = ledger.entries.filter((entry) => !known.entries.has(entry.number))
    const numbering = checkNumbering(ledger.entries)
    const intact = chain.ok && entriesDifferingFromLog(addedEntries, log.slice(known.log.length)).length === 0 && numbering.missing.length === 0 && numbering.duplicates.length === 0
    // A problem in what was added is reported by the full check, in its words.
    if (!intact || !chain.ok) return null
    this.lastCheck = { kind: 'incremental', verifiedRecords: log.length - known.log.length }
    return { ok: true, entries: ledger.entries.length, headHash: chain.count === 0 ? null : chain.headHash }
  }
}

/** Every verified log record stands where it stood and every verified entry is stored as it was. */
function unchanged(known: VerifiedBook, logNow: readonly string[], entriesNow: ReadonlyMap<number, string>): boolean {
  if (known.log.length > logNow.length) return false
  for (let i = 0; i < known.log.length; i++) if (known.log[i] !== logNow[i]) return false
  for (const [number, stored] of known.entries) if (entriesNow.get(number) !== stored) return false
  return true
}

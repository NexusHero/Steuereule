import { findAccount, type ChartOfAccounts } from '@steuereule/core'
import type { JournalEntryDto } from '@steuereule/api-client'
import { plainCents, signedCents } from './businessKit'

/** What a booking is to the person reading the book: money in, money out, or a move between accounts. */
export type EntryKind = 'einnahme' | 'ausgabe' | 'umbuchung'

/**
 * Read from the accounts the booking touches: a credit on a revenue account is income, a debit on an expense
 * account is a cost. Everything else (private, bank to bank, a Storno, which books the other way round) is a move.
 */
export function entryKind(chart: ChartOfAccounts, entry: JournalEntryDto): EntryKind {
  const own = entry.lines.filter((line) => line.taxPart !== 'tax')
  const kindOf = (account: string) => findAccount(chart, account.trim())?.kind
  if (own.some((line) => line.side === 'credit' && kindOf(line.account) === 'revenue')) return 'einnahme'
  if (own.some((line) => line.side === 'debit' && kindOf(line.account) === 'expense')) return 'ausgabe'
  return 'umbuchung'
}

/** The booking's amount without its tax lines, as the book always showed it. */
export function entryAmount(entry: JournalEntryDto): number {
  return entry.lines.filter((line) => line.side === 'debit' && line.taxPart !== 'tax').reduce((sum, line) => sum + line.amount, 0)
}

/** Income with a plus, a cost with a minus, a move without a sign. */
export function entryAmountText(kind: EntryKind, cents: number): string {
  if (kind === 'einnahme') return signedCents(cents)
  if (kind === 'ausgabe') return signedCents(-cents)
  return plainCents(cents)
}

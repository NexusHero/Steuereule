import { isIsoDate, addAmounts, formatEur, type AdvisorActionProposal, type AdvisorCountedItem, type ExistingValueSource, type ReceiptMark } from '@steuereule/core'

/** Commute-mask and interview fields that are a year's total of several receipts. */
export const ACCUMULATING_KEYS: ReadonlySet<string> = new Set([
  'commute.workEquipmentEur',
  'commute.otherWorkExpensesEur',
  'commute.professionalBodiesEur',
  'interview.fortbildung-kosten',
  'interview.umzug-kosten',
  'interview.haushalt-handwerker-betrag',
  'interview.haushalt-handwerker-rechnungsbetrag',
  'interview.spenden-betrag',
  'interview.gesundheit-betrag',
])

/** What a document's amount meets in its field. */
export interface ExistingAmount {
  readonly value: string | null
  readonly source: ExistingValueSource
  /** The value came from a document (not typed by hand or told in the chat). */
  readonly fromDocument: boolean
  /** What the waiting draft already counted (a statement, a donation), carried on when adding. */
  readonly counted: readonly AdvisorCountedItem[]
  /** The receipts already in a sum field, to tell the same receipt again from another one. */
  readonly marks: readonly ReceiptMark[]
  /** The companion values of the draft still waiting (a craftsman's invoice total), which add up too. */
  readonly companions?: Readonly<Record<string, string>> | undefined
}

/** A raw amount of a draft as people read it; a value that is no number is shown as it is. */
export function eurText(raw: string): string {
  const amount = Number(raw)
  return raw.trim() !== '' && Number.isFinite(amount) ? formatEur(amount) : `${raw} €`
}

/**
 * The two ways to take a document's amount into a field that already holds one (ADR-0092 §6): on top of
 * it (a second employer, a second insurer) or instead of it (a correction). Alternatives of one group.
 */
export function combinationDrafts(
  draft: (value: string, extra?: Partial<AdvisorActionProposal>) => AdvisorActionProposal,
  label: string,
  existing: ExistingAmount,
  incoming: string,
  counted: readonly AdvisorCountedItem[] | undefined,
): [AdvisorActionProposal, AdvisorActionProposal] {
  const before = existing.value ?? '0'
  const sum = addAmounts(before, incoming)
  const said = existing.fromDocument ? 'aus einem anderen Beleg' : 'von Hand oder im Chat eingetragen'
  const add = draft(sum, {
    label: `${label} – zusätzlich`,
    reason: `Schon eingetragen: ${before} (${said}). Dieser Beleg: ${incoming}. Zusätzlich, etwa für einen zweiten Arbeitgeber oder eine zweite Kasse: zusammen ${sum}.`,
    combination: 'add',
    ...(counted ? { countedItems: [...existing.counted, ...counted] } : {}),
  })
  const replace = draft(incoming, {
    label: `${label} – ersetzen (Korrektur)`,
    reason: `Schon eingetragen: ${before} (${said}). Ersetzen, wenn dieser Beleg den bisherigen Wert korrigiert: dann ${incoming}.`,
    combination: 'replace',
    alternativeGroup: `combine:${add.actionId}`,
  })
  return [{ ...add, alternativeGroup: `combine:${add.actionId}` }, replace]
}

/** „01.01.2025 - 30.06.2025“ as two ISO dates, or null. */
function periodRange(period: string | undefined): readonly [string, string] | null {
  const m = /(\d{2})\.(\d{2})\.(\d{4})\s*-\s*(\d{2})\.(\d{2})\.(\d{4})/.exec(period ?? '')
  if (!m) return null
  const from = `${m[3]}-${m[2]}-${m[1]}`
  const to = `${m[6]}-${m[5]}-${m[4]}`
  if (!isIsoDate(from) || !isIsoDate(to) || from > to || m[3] !== m[6]) return null
  return [from, to]
}

/** Whether a document covers another part of the year than the one already counted: both periods known, none overlapping. */
export function periodsApart(counted: readonly AdvisorCountedItem[], incoming: readonly AdvisorCountedItem[] | undefined, taxYear?: number): boolean {
  const ranges = (items: readonly AdvisorCountedItem[]) => items.map((item) => periodRange(item.period)).filter((range): range is readonly [string, string] => range !== null)
  const before = ranges(counted)
  const now = ranges(incoming ?? [])
  if (before.length === 0 || before.length !== counted.length || now.length === 0 || now.length !== (incoming ?? []).length) return false
  const year = taxYear ?? Number(before[0]![0].slice(0, 4))
  if ([...before, ...now].some(([from]) => Number(from.slice(0, 4)) !== year)) return false
  return !before.some(([from, to]) => now.some(([nowFrom, nowTo]) => nowFrom <= to && from <= nowTo))
}

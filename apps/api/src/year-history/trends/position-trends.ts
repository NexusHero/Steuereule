import {
  employeeLumpSum,
  pensionRoom,
  provisionFromWageTaxCertificate,
  refundWait,
  selfPaidProvisionFromAnswers,
  unusualPositions,
  workExpenseAllowanceHint,
  workExpensesAgainstAverages,
  type GrossWageClassAverages,
  type PensionRoom,
  type PersonWorkExpenses,
  type RefundWait,
  type UnusualPosition,
  type WorkExpenseAllowanceHint,
  type WorkExpenseStatistics,
  type Range,
  type YearHistoryEntry,
} from '@steuereule/core'
import { lstbLineValuesFrom } from '../../lstb/lstb-data.js'
import type { GatheredYear } from '../year-history.service.js'

export interface RefundWaitTrend {
  readonly year: number
  readonly wait: RefundWait
  /** The § 39a hint; null when the Bescheid does not give what it needs. */
  readonly allowanceHint: WorkExpenseAllowanceHint | null
}

export interface UnusualYear {
  readonly year: number
  readonly positions: readonly UnusualPosition[]
}

export interface StatisticsYear extends WorkExpenseStatistics {
  readonly year: number
}

/** The core's room of one filing, with the year's openness and whose filing it is (null: the joint one). */
export type PensionRoomYear = Omit<Extract<PensionRoom, { kind: 'computed' }>, 'kind'> & {
  readonly open: boolean
  readonly person: 'A' | 'B' | null
}

const entryOf = (entries: readonly YearHistoryEntry[], year: number): YearHistoryEntry | undefined => entries.find((e) => e.year === year)

/** An amount that is one number: a Bescheid's value, or a declared one (a range of a single number). */
function singleAmountOf(figure: { readonly tier: string; readonly value?: number; readonly range?: Range }): number | null {
  if (figure.tier === 'bescheid') return figure.value ?? null
  if (figure.tier === 'schaetzung' && figure.range !== undefined && figure.range.from === figure.range.to) return figure.range.from
  return null
}

/** Months the refund waited at the tax office, per Bescheid year with a refund (ADR-0120). */
export function refundWaitTrends(years: readonly GatheredYear[], entries: readonly YearHistoryEntry[]): RefundWaitTrend[] {
  return years.flatMap((g): RefundWaitTrend[] => {
    const entry = entryOf(entries, g.year)
    const assessed = g.filings.length > 0 && g.filings.every((f) => f.facts.assessment !== null)
    if (entry === undefined || !assessed || entry.erstattung.amount.tier !== 'bescheid') return []
    const assessmentDate = g.filings.find((f) => f.assessment?.assessmentDate)?.assessment?.assessmentDate ?? null
    const wait = refundWait({ year: g.year, assessmentDate, refund: entry.erstattung.amount.value })
    if (wait === null) return []
    const taxableIncome = g.filings.length === 1 ? g.filings[0]!.facts.assessment?.zuVersteuerndesEinkommen : undefined
    // The Arbeitnehmer-Pauschbetrag is every employee's own: the excess is taken per person.
    const persons = entry.persons.map((p) => {
      const own = p === 'A' ? entry.werbungskosten.A : entry.werbungskosten.B
      return own !== null && own.total.tier === 'bescheid' && own.pauschbetrag !== null ? { workExpenses: own.total.value, lumpSum: own.pauschbetrag } : null
    })
    const allowanceHint =
      taxableIncome === undefined || persons.some((p) => p === null)
        ? null
        : workExpenseAllowanceHint({ year: g.year, filingType: g.input.filingType, taxableIncome, persons: persons.filter((p) => p !== null), refund: entry.erstattung.amount.value })
    return [{ year: g.year, wait, allowanceHint }]
  })
}

/** The positions of a year as the comparison with the own earlier years reads them. */
function positionsOf(g: GatheredYear, entry: YearHistoryEntry): Record<string, number | null> {
  const parts = entry.werbungskosten.beide.parts
  // A Bescheid's figure, else what the year's estimate counts (one number, not a range); open while any filing lacks it.
  const sumOf = (position: 'sonderausgaben' | 'aussergewoehnlicheBelastungen', counted: 'specialExpensesEur' | 'extraordinaryBurdensEur'): number | null => {
    if (g.filings.length === 0) return null
    const values = g.filings.map((f) => (f.facts.assessment === null ? f.facts.estimate?.[counted] : f.facts.assessment[position]))
    return values.every((v) => v !== undefined) ? values.reduce<number>((total, v) => total + (v ?? 0), 0) : null
  }
  return {
    fahrtweg: parts?.fahrtweg ?? null,
    homeoffice: parts?.homeoffice ?? null,
    arbeitsmittel: parts?.arbeitsmittel ?? null,
    sonstigeWerbungskosten: parts?.sonstiges ?? null,
    werbungskosten: singleAmountOf(entry.werbungskosten.beide.total),
    sonderausgaben: sumOf('sonderausgaben', 'specialExpensesEur'),
    aussergewoehnlicheBelastungen: sumOf('aussergewoehnlicheBelastungen', 'extraordinaryBurdensEur'),
  }
}

/** Positions of the years not yet filed that are unusual against the user's own earlier years (ADR-0120). */
export function unusualYears(years: readonly GatheredYear[], entries: readonly YearHistoryEntry[]): UnusualYear[] {
  const known = years.flatMap((g) => {
    const entry = entryOf(entries, g.year)
    return g.hasData && entry !== undefined ? [{ g, positions: positionsOf(g, entry) }] : []
  })
  return known
    .filter(({ g }) => g.kind === 'offen')
    .flatMap(({ g, positions }) => {
      const found = unusualPositions({ year: g.year, positions, earlierYears: known.filter((k) => k.g.kind !== 'offen').map((k) => ({ year: k.g.year, positions: k.positions })) })
      return found.length === 0 ? [] : [{ year: g.year, positions: found }]
    })
}

/** The work expenses of each employed person against the public average of their gross-wage class (ADR-0120). */
export function statisticsYears(years: readonly GatheredYear[], entries: readonly YearHistoryEntry[], averages: GrossWageClassAverages | null): StatisticsYear[] {
  if (averages === null) return []
  return years.flatMap((g): StatisticsYear[] => {
    const entry = entryOf(entries, g.year)
    if (!g.hasData || entry === undefined) return []
    const persons = entry.persons.flatMap((person): PersonWorkExpenses[] => {
      const net = person === 'A' ? entry.netto.A : entry.netto.B
      const expenses = person === 'A' ? entry.werbungskosten.A : entry.werbungskosten.B
      const gross = net?.brutto
      // The declared parts are facts of the user's own entries even while the year has no estimate (total still open).
      const declared = expenses?.parts == null ? null : expenses.parts.fahrtweg + expenses.parts.homeoffice + expenses.parts.arbeitsmittel + expenses.parts.sonstiges
      const workExpenses = expenses === null || expenses === undefined ? null : (singleAmountOf(expenses.total) ?? declared)
      return gross?.tier === 'bescheid' && workExpenses !== null ? [{ person, grossWage: gross.value, workExpenses }] : []
    })
    const statistics = workExpensesAgainstAverages(persons, averages)
    return statistics === null ? [] : [{ year: g.year, ...statistics }]
  })
}

/** The basic provisions entered for the persons of a filing, or null where the app does not know them (a Swiss wage, an unread certificate). */
function enteredPension(g: GatheredYear, persons: readonly ('A' | 'B')[]): number | null {
  let total = 0
  for (const person of persons) {
    const records = g.persons[person]
    if (records === null) continue
    if (records.ch !== null) return null
    if (records.lstb === null) continue
    const lines = provisionFromWageTaxCertificate(lstbLineValuesFrom(records.lstb))
    if (lines.kind !== 'known') return null
    total += lines.provision.pensionOwnEur + lines.provision.pensionEmployerEur
  }
  // The answers of the year are person A's.
  return Math.round(total + (persons.includes('A') ? selfPaidProvisionFromAnswers(g.answers).pensionOwnEur : 0))
}

/**
 * What is left under the cap of § 10 Abs. 3 EStG per filing, and for the open year what 1.000 € more would bring
 * (ADR-0120). Every joint return has the doubled cap (Satz 2), whether or not the app keeps the partner's figures;
 * two single returns have a cap each.
 */
export function pensionRoomYears(years: readonly GatheredYear[]): PensionRoomYear[] {
  return years.flatMap((g): PensionRoomYear[] => {
    if (!g.hasData || employeeLumpSum(g.year) === null) return []
    const open = g.kind === 'offen'
    return g.filings.flatMap((filing): PensionRoomYear[] => {
      const joint = g.input.filingType === 'zusammen'
      const persons: readonly ('A' | 'B')[] = joint ? ['A', 'B'] : [filing.person ?? 'A']
      const entered = enteredPension(g, persons)
      if (entered === null) return []
      const zvE = filing.facts.assessment?.zuVersteuerndesEinkommen
      const taxableIncome: Range | null = zvE !== undefined ? { from: zvE, to: zvE } : filing.facts.estimate?.taxableIncome ?? null
      const room = pensionRoom({ year: g.year, persons: joint ? 2 : 1, entered, open, taxableIncome, filingType: g.input.filingType })
      if (room.kind !== 'computed') return []
      const { kind: _kind, ...figures } = room
      return [{ ...figures, open, person: filing.person }]
    })
  })
}

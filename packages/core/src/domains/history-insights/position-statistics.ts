import { centsFromEuro } from '../../common/cents'
/** One class of gross wage with the average work expenses of the employed in it. */
export interface GrossWageClassAverage {
  /** Inclusive. */
  readonly lowerBoundEur: number
  /** Exclusive; null for the last, open class. */
  readonly upperBoundEur: number | null
  readonly averageWorkExpensesEur: number
}

/**
 * Public statistics by gross wage (Destatis, Lohn- und Einkommensteuerstatistik, table 73111-08, Lohnsteuerfälle
 * of individuals). The data file satisfies this interface; the pure function takes it as a parameter.
 */
export interface GrossWageClassAverages {
  /** Table code and report, shown with every comparison. */
  readonly source: string
  /** The year of the statistics. */
  readonly dataYear: number
  readonly classes: readonly GrossWageClassAverage[]
}

export interface PersonWorkExpenses {
  readonly person: 'A' | 'B'
  readonly grossWage: number
  readonly workExpenses: number
}

export interface WorkExpenseStatisticsHint {
  readonly person: 'A' | 'B'
  readonly grossWage: number
  readonly workExpenses: number
  readonly average: number
  readonly class: { readonly lowerBoundEur: number; readonly upperBoundEur: number | null }
}

export interface WorkExpenseStatistics {
  readonly source: string
  readonly dataYear: number
  readonly hints: readonly WorkExpenseStatisticsHint[]
}

/**
 * The work expenses (Werbungskosten, § 9 EStG) of each employed person against the average of the class of
 * their gross wage in the public statistics (ADR-0120). Reported only where a person lies below the average, as a
 * hint on items that may be missing; null when nobody does or there is no table. Official aggregates are no data of
 * other users.
 */
export function workExpensesAgainstAverages(persons: readonly PersonWorkExpenses[], averages: GrossWageClassAverages | null): WorkExpenseStatistics | null {
  if (averages === null) return null
  const classes = averages.classes.map(c => ({
    lowerBoundEur: centsFromEuro(c.lowerBoundEur), upperBoundEur: c.upperBoundEur === null ? null : centsFromEuro(c.upperBoundEur),
    averageWorkExpensesEur: centsFromEuro(c.averageWorkExpensesEur),
  }))
  const hints = persons.flatMap((p): WorkExpenseStatisticsHint[] => {
    const own = classes.find((c) => p.grossWage >= c.lowerBoundEur && (c.upperBoundEur === null || p.grossWage < c.upperBoundEur))
    if (own === undefined || p.workExpenses >= own.averageWorkExpensesEur) return []
    return [{ person: p.person, grossWage: p.grossWage, workExpenses: p.workExpenses, average: own.averageWorkExpensesEur, class: { lowerBoundEur: own.lowerBoundEur, upperBoundEur: own.upperBoundEur } }]
  })
  return hints.length === 0 ? null : { source: averages.source, dataYear: averages.dataYear, hints }
}

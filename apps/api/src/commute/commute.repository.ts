import type { Cents, IsoWeekday } from '@steuereule/core'

export type MeansOfTransport = 'pkw' | 'oepnv' | 'andere'
export const MEANS_OF_TRANSPORT: readonly MeansOfTransport[] = ['pkw', 'oepnv', 'andere']

/** Further Werbungskosten of this person (ADR-0076); on save, undefined keeps what is stored. */
export interface WorkExpenses {
  readonly professionalBodiesEur?: Cents | null
  readonly professionalBodiesNote?: string | null
  readonly workEquipmentEur?: Cents | null
  readonly workEquipmentNote?: string | null
  readonly accountFeesEur?: Cents | null
  readonly otherWorkExpensesEur?: Cents | null
  readonly otherWorkExpensesNote?: string | null
}

/**
 * A way to work that did not last the whole year, and the second way after a change of job (ADR-0079).
 * Dates as DD.MM.YYYY; on save, undefined keeps what is stored.
 */
export interface WaysToWork {
  readonly otherWorkplaceAvailable?: boolean | null
  readonly claimHomeOffice?: boolean | null
  readonly vacationDaysKnown?: boolean | null
  readonly sickDaysKnown?: boolean | null
  readonly homeOfficeDaysKnown?: boolean | null
  readonly secondPublicHolidayRegion?: string | null
  readonly periodFrom?: string | null
  readonly periodTo?: string | null
  readonly secondOneWayKm?: number | null
  readonly secondTransport?: MeansOfTransport | null
  readonly secondWorkplace?: string | null
  readonly secondFrom?: string | null
  readonly secondTo?: string | null
  /** Days the first place of work was actually visited on each way; they replace the derived days (ADR-0093). */
  readonly travelDays?: number | null
  readonly secondTravelDays?: number | null
  /** The user confirmed the distance is the shortest road connection (§ 9 Abs. 1 Nr. 4 Satz 4 EStG). */
  readonly shortestRouteConfirmed?: boolean | null
  readonly secondShortestRouteConfirmed?: boolean | null
}

/** The facts of a way stored as they are (numbers, yes/no); on save, undefined keeps what is stored. */
export const WAY_FACT_FIELDS = ['otherWorkplaceAvailable', 'claimHomeOffice', 'vacationDaysKnown', 'sickDaysKnown', 'homeOfficeDaysKnown', 'secondOneWayKm', 'travelDays', 'secondTravelDays', 'shortestRouteConfirmed', 'secondShortestRouteConfirmed'] as const

export const WAY_TEXT_FIELDS = ['secondPublicHolidayRegion', 'periodFrom', 'periodTo', 'secondTransport', 'secondWorkplace', 'secondFrom', 'secondTo'] as const

export const WORK_EXPENSE_AMOUNT_FIELDS = ['professionalBodiesEur', 'workEquipmentEur', 'accountFeesEur', 'otherWorkExpensesEur'] as const
export const WORK_EXPENSE_NOTE_FIELDS = ['professionalBodiesNote', 'workEquipmentNote', 'otherWorkExpensesNote'] as const

export interface CommuteInputs extends WorkExpenses, WaysToWork {
  readonly workdays: readonly (IsoWeekday | IsoWeekday)[]
  readonly vacationDays: number
  readonly sickDays: number
  readonly homeOfficeDays: number
  readonly oneWayKm: number | null
  readonly transport: MeansOfTransport | null
  readonly workplace: string | null
  /** Confirmed public holidays on working days (F4); null = none counted. */
  readonly publicHolidays?: number | null
  /** The state or canton the suggestion came from (public-holidays.ts). */
  readonly publicHolidayRegion?: string | null
}

export const COMMUTE_REPOSITORY = Symbol('COMMUTE_REPOSITORY')

/** The persistence seam for the commute facts behind the Entfernungspauschale. */
export interface CommuteRepository {
  findForUserAndYear(userId: string, taxYear: number): Promise<CommuteInputs | null>
  save(userId: string, taxYear: number, inputs: CommuteInputs): Promise<CommuteInputs>
}

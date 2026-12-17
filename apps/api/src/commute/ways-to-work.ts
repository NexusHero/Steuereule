import { commuteCalendarByWay, validCommutePeriods, commuterAllowance, type WayToWork } from '@steuereule/core'
import { InvalidInputError } from '../common/domain-error.js'
import type { CommuteInputs } from './commute.repository.js'

/**
 * The ways to work of a year (ADR-0079): the first one with its period, and a second one after a change of
 * job when its distance and means of transport are known. A way without distance or transport is no way.
 * Days the user stated for a way (ADR-0093) go with it and replace the derived ones.
 */
export function waysToWork(year: number, inputs: CommuteInputs) {
  const calendar = commuteCalendarByWay(year, inputs)
  if (!calendar) return null
  const ways: (WayToWork & { days: number; daysOff: number })[] = []
  if (inputs.oneWayKm !== null && inputs.transport !== null) {
    ways.push({ oneWayKm: inputs.oneWayKm, withCar: inputs.transport === 'pkw', from: inputs.periodFrom ?? null, to: inputs.periodTo ?? null, days: calendar[0]!.commuteDays, daysOff: calendar[0]!.daysOff })
  }
  if (inputs.secondOneWayKm != null && inputs.secondTransport != null) {
    ways.push({ oneWayKm: inputs.secondOneWayKm, withCar: inputs.secondTransport === 'pkw', from: inputs.secondFrom ?? null, to: inputs.secondTo ?? null, days: calendar[1]!.commuteDays, daysOff: calendar[1]!.daysOff })
  }
  return ways
}

/** The Entfernungspauschale over all ways, or null without any way. */
export function allowanceOverWays(year: number, inputs: CommuteInputs): number | null {
  const ways = waysToWork(year, inputs)
  if (!ways) return null
  return ways.reduce((total, way) => total + commuterAllowance({ ...way, year }), 0)
}

/** The mask, MCP and advisor writes all use the same calendar as the printout. */
export function assertTravelDaysFit(year: number, inputs: CommuteInputs): void {
  if (!validCommutePeriods(year, inputs)) {
    throw new InvalidInputError('FAHRTAGE_WIDERSPRUCH', 'Bitte prüfe die Zeiträume der beiden Arbeitswege im Steuerjahr.')
  }
  if (inputs.workdays.length && !commuteCalendarByWay(year, inputs)) {
    throw new InvalidInputError('FAHRTAGE_WIDERSPRUCH', 'Bitte prüfe die Fahrtage je Arbeitsweg nach Abzug der Feiertage und Abwesenheiten.')
  }
}

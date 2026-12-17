import { Inject, Injectable, Optional } from '@nestjs/common'
import { centsFromEuro, type Cents, calculateWorkdays, validCommutePeriods, commuteIncomplete, effectivePublicHolidays } from '@steuereule/core'
import { InvalidInputError } from '../common/domain-error.js'
import { AuditService } from '../audit/audit.service.js'
import { appendReadAudit } from '../common/read-audit.js'
import { assertWorkplaceFitsFormLine } from './commute-field-values.js'
import { COMMUTE_REPOSITORY, type CommuteInputs, type CommuteRepository } from './commute.repository.js'
import { allowanceOverWays, assertTravelDaysFit, waysToWork } from './ways-to-work.js'

export interface CommuteStatus {
  readonly inputs: CommuteInputs | null
  readonly workdays: { readonly weekdays: number; readonly workdays: number; readonly commuteDays: number } | null
  readonly commuterAllowance: Cents | null
}

/** Stores the commute facts and derives Pendlertage and Entfernungspauschale from the core. */
@Injectable()
export class CommuteService {
  constructor(
    @Inject(COMMUTE_REPOSITORY) private readonly repository: CommuteRepository,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  /** `readBy` is who asked: Person A reading a Person B kept in A's account (ADR-0054) gets the audit row. */
  async getState(userId: string, taxYear: number, readBy: string = userId): Promise<CommuteStatus> {
    const inputs = await this.repository.findForUserAndYear(userId, taxYear)
    if (inputs !== null) await appendReadAudit(this.audit, readBy, 'arbeitsweg', [userId])
    return inputs === null ? { inputs: null, workdays: null, commuterAllowance: null } : status(taxYear, inputs, true)
  }

  async save(userId: string, taxYear: number, inputs: CommuteInputs): Promise<CommuteStatus> {
    // Both ways to work print into one-line boxes; refuse a text they cannot hold before it is stored.
    assertWorkplaceFitsFormLine(inputs.workplace)
    assertWorkplaceFitsFormLine(inputs.secondWorkplace)
    // What a save leaves out stays as stored, so the check and the answer look at the whole record.
    const current = await this.repository.findForUserAndYear(userId, taxYear)
    const sent = Object.fromEntries(Object.entries(inputs).filter(([, value]) => value !== undefined))
    const result = status(taxYear, { ...current, ...sent } as CommuteInputs)
    await this.repository.save(userId, taxYear, inputs)
    return result
  }
}

function status(taxYear: number, inputs: CommuteInputs, reading = false): CommuteStatus {
  // A pre-existing inconsistent period must remain editable without showing a deduction.
  const ways = waysToWork(taxYear, inputs)
  if (reading && !ways) return { inputs, workdays: null, commuterAllowance: null }
  if (!validCommutePeriods(taxYear, inputs)) assertTravelDaysFit(taxYear, inputs)
  const result = calculateWorkdays({ ...inputs, year: taxYear, publicHolidays: effectivePublicHolidays(taxYear, inputs) })
  if (result.kind === 'widerspruch') {
    throw new InvalidInputError('ARBEITSTAGE_WIDERSPRUCH', `The days off exceed the working days (${result.conflict.kind}).`)
  }
  assertTravelDaysFit(taxYear, inputs)
  const open = commuteIncomplete(inputs)
  if (open && [inputs.vacationDaysKnown, inputs.sickDaysKnown, inputs.homeOfficeDaysKnown].includes(false)) return { inputs, workdays: null, commuterAllowance: null }
  const { weekdays, workdays } = result
  const allowance = open || !ways?.length ? null : allowanceOverWays(taxYear, inputs)
  // Stated travel days stand in for the derived ones wherever the days are shown (ADR-0093).
  const commuteDays = ways?.length ? ways.reduce((sum, way) => sum + way.days, 0) : result.commuteDays
  return { inputs, workdays: { weekdays, workdays, commuteDays }, commuterAllowance: allowance === null ? null : centsFromEuro(allowance) }
}

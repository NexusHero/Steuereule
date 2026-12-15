import { Inject, Injectable } from '@nestjs/common'
import type { IsoWeekday } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { MEANS_OF_TRANSPORT, WAY_FACT_FIELDS, WAY_TEXT_FIELDS, WORK_EXPENSE_AMOUNT_FIELDS, WORK_EXPENSE_NOTE_FIELDS, type CommuteInputs, type CommuteRepository, type MeansOfTransport } from './commute.repository.js'

interface CommuteRow {
  otherWorkplaceAvailable?: boolean | null
  claimHomeOffice?: boolean | null
  vacationDaysKnown?: boolean | null
  sickDaysKnown?: boolean | null
  homeOfficeDaysKnown?: boolean | null
  secondPublicHolidayRegion?: string | null
  workdays: string
  vacationDays: number
  sickDays: number
  homeOfficeDays: number
  oneWayKm: number | null
  transport: string | null
  workplace: string | null
  publicHolidays?: number | null
  publicHolidayRegion?: string | null
  professionalBodiesEur?: string | null
  professionalBodiesNote?: string | null
  workEquipmentEur?: string | null
  workEquipmentNote?: string | null
  accountFeesEur?: string | null
  otherWorkExpensesEur?: string | null
  otherWorkExpensesNote?: string | null
  periodFrom?: string | null
  periodTo?: string | null
  secondOneWayKm?: number | null
  secondTransport?: string | null
  secondWorkplace?: string | null
  secondFrom?: string | null
  secondTo?: string | null
  travelDays?: number | null
  secondTravelDays?: number | null
  shortestRouteConfirmed?: boolean | null
  secondShortestRouteConfirmed?: boolean | null
}

const workAmount = (raw: string | null | undefined): number | null => (raw !== null && raw !== undefined && /^\d+(?:\.\d{1,2})?$/.test(raw) ? Number(raw) : null)

function inputsFrom(row: CommuteRow): CommuteInputs {
  return {
    workdays: row.workdays === '' ? [] : row.workdays.split(',').map((tag) => Number(tag) as IsoWeekday),
    ...(row.otherWorkplaceAvailable == null ? {} : { otherWorkplaceAvailable: row.otherWorkplaceAvailable }),
    ...(row.claimHomeOffice == null ? {} : { claimHomeOffice: row.claimHomeOffice }),
    ...(row.vacationDaysKnown == null ? {} : { vacationDaysKnown: row.vacationDaysKnown }),
    ...(row.sickDaysKnown == null ? {} : { sickDaysKnown: row.sickDaysKnown }),
    ...(row.homeOfficeDaysKnown == null ? {} : { homeOfficeDaysKnown: row.homeOfficeDaysKnown }),
    ...(row.secondPublicHolidayRegion == null ? {} : { secondPublicHolidayRegion: row.secondPublicHolidayRegion }),
    vacationDays: row.vacationDays,
    sickDays: row.sickDays,
    homeOfficeDays: row.homeOfficeDays,
    oneWayKm: row.oneWayKm,
    transport: MEANS_OF_TRANSPORT.includes(row.transport as MeansOfTransport) ? (row.transport as MeansOfTransport) : null,
    workplace: row.workplace,
    publicHolidays: row.publicHolidays ?? null,
    publicHolidayRegion: row.publicHolidayRegion ?? null,
    ...Object.fromEntries(WORK_EXPENSE_AMOUNT_FIELDS.map((f) => [f, workAmount(row[f])])),
    ...Object.fromEntries(WORK_EXPENSE_NOTE_FIELDS.map((f) => [f, row[f] ?? null])),
    periodFrom: row.periodFrom ?? null,
    periodTo: row.periodTo ?? null,
    secondOneWayKm: row.secondOneWayKm ?? null,
    secondTransport: MEANS_OF_TRANSPORT.includes(row.secondTransport as MeansOfTransport) ? (row.secondTransport as MeansOfTransport) : null,
    secondWorkplace: row.secondWorkplace ?? null,
    secondFrom: row.secondFrom ?? null,
    secondTo: row.secondTo ?? null,
    travelDays: row.travelDays ?? null,
    secondTravelDays: row.secondTravelDays ?? null,
    shortestRouteConfirmed: row.shortestRouteConfirmed ?? null,
    secondShortestRouteConfirmed: row.secondShortestRouteConfirmed ?? null,
  }
}

@Injectable()
export class PrismaCommuteRepository implements CommuteRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findForUserAndYear(userId: string, taxYear: number): Promise<CommuteInputs | null> {
    const row = await this.prisma.commute.findUnique({ where: { userId_taxYear: { userId, taxYear } } })
    return row === null ? null : inputsFrom(row)
  }

  async save(userId: string, taxYear: number, inputs: CommuteInputs): Promise<CommuteInputs> {
    const data = {
      workdays: inputs.workdays.join(','),
      vacationDays: inputs.vacationDays,
      sickDays: inputs.sickDays,
      homeOfficeDays: inputs.homeOfficeDays,
      oneWayKm: inputs.oneWayKm,
      transport: inputs.transport,
      workplace: inputs.workplace,
      publicHolidays: inputs.publicHolidays ?? null,
      publicHolidayRegion: inputs.publicHolidayRegion ?? null,
      // Further Werbungskosten: a save that does not carry them keeps what is stored.
      ...Object.fromEntries(
        WORK_EXPENSE_AMOUNT_FIELDS.filter((f) => inputs[f] !== undefined).map((f) => [f, inputs[f] === null ? null : String(inputs[f])]),
      ),
      ...Object.fromEntries(WORK_EXPENSE_NOTE_FIELDS.filter((f) => inputs[f] !== undefined).map((f) => [f, inputs[f] ?? null])),
      // The period and the second way: likewise kept when a save does not carry them.
      ...Object.fromEntries(WAY_TEXT_FIELDS.filter((f) => inputs[f] !== undefined).map((f) => [f, inputs[f] ?? null])),
      ...Object.fromEntries(WAY_FACT_FIELDS.filter((f) => inputs[f] !== undefined).map((f) => [f, inputs[f] ?? null])),
    }
    const [row] = await this.prisma.$transaction([
      this.prisma.commute.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, ...data },
        update: data,
      }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'arbeitsweg' } }),
    ])
    return inputsFrom(row)
  }
}

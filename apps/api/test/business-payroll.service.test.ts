import { centsFromEuro } from '@steuereule/core'
// ADR-0101 — payroll paths that business.service.test.ts leaves out, against in-memory repositories: the month
// check, the BAV-Förderbetrag cap across runs, amounts that do not add up, the Minijob charges per month and the
// Lohnsteuer-Anmeldungszeitraum from the year before. All names and amounts are synthetic.
//
// Includes the Minijob-Zentrale's €25 example for the minimum pension contribution.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import type { UnlockService } from '../src/unlock/unlock.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const A1 = { person: 'A', business: 1 } as const

function setup() {
  const repository = new FakeBusinessRepository()
  const interview = new FakeInterviewAnswerRepository()
  for (const year of [2024, 2025, 2026]) interview.seed('u', year, { job: 'Selbstständig' })
  const unlock = { status: async () => 'freigeschaltet' } as unknown as UnlockService
  let tick = 0
  const clock = () => `2026-11-19T10:00:${String(tick++ % 60).padStart(2, '0')}.000Z`
  const service = composeBusinessService(repository, interview, new AuditService(new FakeAuditRepository()), new HebesatzDirectory(), unlock, clock)
  return { repository, service }
}

const regular = { kind: 'regulaer', employee: 'Mitarbeiterin X', grossEur: centsFromEuro(3_000), wageTaxEur: centsFromEuro(300), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), employeeSocialEur: centsFromEuro(600), employerSocialEur: centsFromEuro(620) } as const

describe('PayrollService (ADR-0101 §17)', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  beforeEach(() => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
  })
  afterEach(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  it('refuses a month outside 1 to 12 and books nothing', async () => {
    const { service } = setup()
    for (const month of [0, 13]) {
      await expect(service.addPayrollRun('u', 2025, A1, { ...regular, month })).rejects.toMatchObject({ code: 'PAYROLL_MONTH' })
    }
    // A fractional month passes the range check but makes no booking date; the ledger refuses it.
    await expect(service.addPayrollRun('u', 2025, A1, { ...regular, month: 1.5 })).rejects.toMatchObject({ code: 'BOOKING_INVALID_DATE' })
    expect((await service.getBook('u', 2025, A1)).entries).toEqual([])
    expect((await service.payroll('u', 2025, A1)).runs).toEqual([])
  })

  it('caps the BAV-Förderbetrag at 288 € a year per employee across runs (§ 100 Abs. 2 EStG)', async () => {
    const { service } = setup()
    await service.addPayrollRun('u', 2025, A1, { ...regular, month: 1, bavSupportEur: centsFromEuro(200) })
    // 200 € + 100 € = 300 € > 288 €: refused.
    await expect(service.addPayrollRun('u', 2025, A1, { ...regular, month: 2, bavSupportEur: centsFromEuro(100) })).rejects.toMatchObject({ code: 'PAYROLL_BAV_SUPPORT' })
    // 200 € + 88 € = 288 €: allowed; another employee has a cap of their own.
    await service.addPayrollRun('u', 2025, A1, { ...regular, month: 2, bavSupportEur: centsFromEuro(88) })
    await service.addPayrollRun('u', 2025, A1, { ...regular, employee: 'Mitarbeiter Y', month: 2, bavSupportEur: centsFromEuro(288) })
    expect((await service.payroll('u', 2025, A1)).runs).toHaveLength(3)
  })

  it('refuses deductions above the gross wage', async () => {
    const { service } = setup()
    await expect(service.addPayrollRun('u', 2025, A1, { ...regular, month: 3, grossEur: centsFromEuro(500), wageTaxEur: centsFromEuro(400), employeeSocialEur: centsFromEuro(200) })).rejects.toMatchObject({ code: 'PAYROLL_AMOUNTS' })
  })

  it('books a regular run on the month’s last day and keeps its net wage', async () => {
    const { service } = setup()
    const { entry, run } = await service.addPayrollRun('u', 2024, A1, { ...regular, month: 2 })
    // 2024 is a leap year: 29.02. Net: 3.000 − 300 − 0 − 0 − 600 = 2.100 €.
    expect(entry.date).toBe('2024-02-29')
    expect(entry.documentNumber).toBe('Lohn-2024-02-Mitarbeiterin X')
    expect(run.amounts).toMatchObject({ netEur: centsFromEuro(2_100), bavSupportEur: centsFromEuro(0), church: null })
    expect(entry.lines.find((l) => l.account === '1200')).toMatchObject({ side: 'credit', amount: 210_000 })
  })

  it('books a pension shortfall as a receivable without paying negative wages', async () => {
    const { service } = setup()
    const { entry, run } = await service.addPayrollRun('u', 2025, A1, { month: 2, kind: 'minijob', employee: 'Mini', grossEur: centsFromEuro(25) })
    expect(run.amounts).toMatchObject({ netEur: 0, employeeSocialEur: 2880 })
    expect(entry.lines.find(l => l.account === '1530')).toMatchObject({ side: 'debit', amount: 380 })
    expect(entry.lines.some(l => l.account === '1200')).toBe(false)
    const total = run.amounts.employerSocialEur + 2880
    expect(entry.lines.find(l => l.account === '1742')).toMatchObject({ side: 'credit', amount: total })
    const summary = await service.payroll('u', 2025, A1)
    expect(summary.runs[0]).toMatchObject({ netEur: 0, reimbursementEur: 380 })
    expect(summary.minijobCharges).toEqual([{ month: 2, totalEur: total }])
  })

  it('sums the Minijob charges per month: employer share plus the Minijobber’s own RV', async () => {
    const { service } = setup()
    await service.addPayrollRun('u', 2025, A1, { month: 4, kind: 'minijob', employee: 'Aushilfe Z', grossEur: centsFromEuro(500), statutoryHealthInsured: true })
    // Hand calculation for a gross of 500 € in 2025, statutory health insured, not RV-exempt, U1 applies:
    //   KV 13 % (§ 249b SGB V)                                  65,00 €
    //   RV 15 % (§ 172 Abs. 3 SGB VI)                           75,00 €
    //   Pauschsteuer 2 % (§ 40a Abs. 2 EStG)                    10,00 €
    //   U1 1,1 % and U2 0,22 % (AAG, rates of the Minijob-Zentrale 2025)  5,50 € + 1,10 €
    //   Insolvenzgeldumlage 0,15 % (§ 360 SGB III, 2025)        0,75 €
    //   employer total                                         157,35 €
    //   Minijobber's RV: 18,6 % − 15 % = 3,6 % (§ 168 Abs. 1 Nr. 1b SGB VI)  18,00 €
    //   charges of the month: 157,35 + 18,00 =                 175,35 €
    const p = await service.payroll('u', 2025, A1)
    expect(p.minijobCharges).toEqual([{ month: 4, totalEur: centsFromEuro(175.35) }])
    expect(p.runs[0]).toMatchObject({ kind: 'minijob', grossEur: centsFromEuro(500), netEur: centsFromEuro(482), wageTaxEur: centsFromEuro(0), employerChargesEur: centsFromEuro(157.35) })
  })

  it('takes the Anmeldungszeitraum from last year’s wage tax, a part year annualised (§ 41a Abs. 2 S. 2 und 3 EStG)', async () => {
    const { service } = setup()
    // Only December 2024 with 200 € wage tax: annualised 200 × 12 / 1 = 2.400 € > 1.080 € and ≤ 5.000 € → quarterly.
    await service.addPayrollRun('u', 2024, A1, { ...regular, month: 12, wageTaxEur: centsFromEuro(200) })
    await service.addPayrollRun('u', 2025, A1, { ...regular, month: 2 })
    const p = await service.payroll('u', 2025, A1)
    expect(p.wageTaxPeriod).toBe('quartal')
    expect(p.wageTaxReturns.map((r) => [r.label, r.due])).toEqual([['Q1/2025', '2025-04-10']])
  })

  it('files once a year without any run, and names no return', async () => {
    const { service } = setup()
    expect(await service.payroll('u', 2025, A1)).toEqual({ runs: [], wageTaxPeriod: 'jahr', wageTaxReturns: [], minijobCharges: [], unassignedChurchCodes: [] })
  })
})
